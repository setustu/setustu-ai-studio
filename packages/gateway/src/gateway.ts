// Setüstü AI Gateway: OpenAI Chat Completions biçiminin metin alt kümesini Claude hesabına (Claude Code CLI),
// ChatGPT hesabına (Codex CLI), OpenAI API'ye ve yerel modellere (Ollama, LM Studio) yönlendirir.
// Yalnız 127.0.0.1'de, Gateway anahtarıyla ve Origin taşımayan isteklere çalışır. Aynı anda tek sohbet.
// Komut çalıştırıcı ve HTTP istemcisi dışarıdan verilir (testlerde taklit edilir).
import type { ChildProcess, SpawnOptions } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createInterface } from 'node:readline'

export type Spawn = (command: string, args: string[], options: SpawnOptions) => ChildProcess

export interface GatewayDeps {
  /** Dinlenen kapı; Host başlığı buna göre denetlenir. */
  port: () => number
  /** Gateway anahtarı (64 hex). */
  key: string
  /** Yalnız OpenAI API hedefine giden anahtar; yoksa openai/ modelleri 503 döner. */
  apiKey?: string | undefined
  spawn: Spawn
  fetch: typeof fetch
  /** CLI süreçlerinin taban ortamı; anahtarlar ve Claude değişkenleri burada temizlenir. */
  env: NodeJS.ProcessEnv
  /** CLI süreçlerinin geçici çalışma dizini. */
  cwd: string
  /** Gateway'e özel Claude oturum dizini (ana Claude Code profilinden ayrı). */
  claudeDir: string
  chatTimeoutMs?: number
  discoverTimeoutMs?: number
}

export const CLAUDE_MODELS = { 'claude-opus': 'opus', 'claude-sonnet': 'sonnet', 'claude-haiku': 'haiku' } as const
export const DEFAULT_MODEL = 'claude-sonnet'
export const OPENAI_DEFAULT = 'openai/gpt-4.1-mini'
export const LOCAL = { ollama: 'http://127.0.0.1:11434', lmstudio: 'http://127.0.0.1:1234' } as const
const OPENAI = 'https://api.openai.com'
const MAX_BODY = 200_000
const ROLES = new Set(['system', 'developer', 'user', 'assistant'])
const CLAUDE_SYSTEM = 'Respond to the last user in the JSON conversation. Follow system and developer messages.'
const CODEX_PREFIX = 'Answer the last user in this JSON conversation. Respect system and developer messages. Reply directly without using tools.\n'

type HttpProvider = 'openai' | 'ollama' | 'lmstudio'
type LocalProvider = keyof typeof LOCAL
export type Route =
  | { kind: 'claude'; cli: (typeof CLAUDE_MODELS)[keyof typeof CLAUDE_MODELS] }
  | { kind: 'codex' }
  | { kind: 'http'; provider: HttpProvider; upstream: string }

export interface Message { role: string; content: string }
interface ModelEntry { id: string; object: 'model'; owned_by: string }

export class GatewayError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** İstemcinin model kimliğini yönlendirmeye çevirir; tanınmayan biçimde null. */
export function route(model: string): Route | null {
  if (model in CLAUDE_MODELS) return { kind: 'claude', cli: CLAUDE_MODELS[model as keyof typeof CLAUDE_MODELS] }
  if (model === 'chatgpt') return { kind: 'codex' }
  const m = /^(openai|ollama|lmstudio)\/(\S+)$/.exec(model)
  return m ? { kind: 'http', provider: m[1] as HttpProvider, upstream: m[2]! } : null
}

/** CLI ortamı: API anahtarları hiçbir CLI'a gitmez; Claude için devralınan CLAUDE/ANTHROPIC değişkenleri silinir. */
export function cliEnv(base: NodeJS.ProcessEnv, claudeDir?: string): NodeJS.ProcessEnv {
  const env = { ...base }
  delete env.OPENAI_API_KEY
  delete env.CODEX_API_KEY
  if (claudeDir !== undefined) {
    for (const k of Object.keys(env)) if (/^(CLAUDE|ANTHROPIC)/.test(k)) delete env[k]
    env.CLAUDE_CONFIG_DIR = claudeDir
  }
  return env
}

export function createGateway(d: GatewayDeps) {
  const chatTimeout = d.chatTimeoutMs ?? 180_000
  const discoverTimeout = d.discoverTimeoutMs ?? 1800
  let busy = false
  let active: AbortController | undefined

  async function discover(provider: LocalProvider): Promise<ModelEntry[]> {
    try {
      const ollama = provider === 'ollama'
      const r = await d.fetch(LOCAL[provider] + (ollama ? '/api/tags' : '/v1/models'), {
        redirect: 'error', signal: AbortSignal.timeout(discoverTimeout),
      })
      if (!r.ok) return []
      const data = (await r.json()) as { models?: Array<Record<string, unknown>>; data?: Array<Record<string, unknown>> }
      const ids = ollama
        // Uzak (bulut) Ollama modelleri listelenmez ve çalıştırılmaz.
        ? (data.models ?? []).filter((m) => !m.remote_host && !m.remote_model).map((m) => m.name)
        : (data.data ?? []).map((m) => m.id)
      return ids
        .filter((id): id is string => typeof id === 'string' && id.length > 0 && !/:[^/]*cloud/i.test(id))
        .map((id) => ({ id: `${provider}/${id}`, object: 'model' as const, owned_by: provider }))
    } catch {
      return []
    }
  }

  async function catalog(): Promise<ModelEntry[]> {
    const local = await Promise.all((Object.keys(LOCAL) as LocalProvider[]).map(discover))
    return [
      ...Object.keys(CLAUDE_MODELS).map((id) => ({ id, object: 'model' as const, owned_by: 'anthropic' })),
      { id: 'chatgpt', object: 'model' as const, owned_by: 'openai' },
      ...(d.apiKey ? [{ id: OPENAI_DEFAULT, object: 'model' as const, owned_by: 'openai' }] : []),
      ...local.flat(),
    ]
  }

  function json(res: ServerResponse, status: number, data: unknown) {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(data))
  }
  const fail = (res: ServerResponse, status: number, message: string) => json(res, status, { error: { message, type: 'gateway_error' } })

  async function readBody(req: IncomingMessage): Promise<string> {
    req.setEncoding('utf8')
    let body = ''
    for await (const part of req as AsyncIterable<string>) {
      body += part
      if (body.length > MAX_BODY) throw new GatewayError(413, 'İstek gövdesi çok büyük (en çok 200.000 karakter)')
    }
    return body
  }

  function validate(raw: string): { model: string; messages: Message[]; stream: boolean; route: Route } {
    let body: unknown
    try { body = JSON.parse(raw) } catch { throw new GatewayError(400, 'Geçersiz JSON') }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new GatewayError(400, 'Gövde bir JSON nesnesi olmalı')
    const b = body as Record<string, unknown>
    const extra = Object.keys(b).filter((k) => k !== 'model' && k !== 'messages' && k !== 'stream')
    if (extra.length) throw new GatewayError(400, `Desteklenmeyen alan: ${extra.slice(0, 3).join(', ')}`)
    const model = b.model === undefined ? DEFAULT_MODEL : b.model
    const stream = b.stream === undefined ? false : b.stream
    if (typeof stream !== 'boolean') throw new GatewayError(400, 'stream true ya da false olmalı')
    if (typeof model !== 'string') throw new GatewayError(400, 'model bir metin olmalı')
    const r = route(model)
    if (!r) throw new GatewayError(400, `Bilinmeyen model biçimi: ${model.slice(0, 80)}`)
    const messages = b.messages
    if (!Array.isArray(messages) || !messages.length) throw new GatewayError(400, 'messages boş olmayan bir dizi olmalı')
    for (const m of messages) {
      const x = m as Record<string, unknown> | null
      if (!x || typeof x !== 'object' || typeof x.role !== 'string' || !ROLES.has(x.role) || typeof x.content !== 'string') {
        throw new GatewayError(400, 'Her mesajda role (system, developer, user, assistant) ve metin content olmalı')
      }
    }
    return { model, messages: messages as Message[], stream, route: r }
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.headers.host !== `127.0.0.1:${d.port()}` || req.headers.origin !== undefined) return fail(res, 403, 'Yalnız yerel istemciler')
    if (req.headers.authorization !== `Bearer ${d.key}`) return fail(res, 401, 'Gateway anahtarı eksik ya da yanlış')
    const path = (req.url ?? '').split('?')[0]
    if (path === '/v1/models' && req.method === 'GET') return json(res, 200, { object: 'list', data: await catalog() })
    if (path !== '/v1/chat/completions' || req.method !== 'POST') return fail(res, 404, 'Bilinmeyen adres')

    let input: ReturnType<typeof validate>
    try {
      input = validate(await readBody(req))
    } catch (e) {
      req.resume()
      return e instanceof GatewayError ? fail(res, e.status, e.message) : fail(res, 400, 'İstek okunamadı')
    }
    if (busy) return fail(res, 429, 'One request at a time')
    busy = true
    const controller = new AbortController()
    active = controller
    const timer = setTimeout(() => controller.abort(new GatewayError(504, 'Sağlayıcı süresinde yanıt vermedi')), chatTimeout)
    // İstemci ayrılırsa süreç ya da üst istek iptal edilir.
    res.on('close', () => { if (!res.writableEnded) controller.abort(new GatewayError(499, 'İstemci ayrıldı')) })
    const sse = sseWriter(res, input.model)
    try {
      if (input.route.kind === 'http') await forward(res, input.route, input.model, input.messages, input.stream, controller.signal)
      else {
        const text = input.route.kind === 'claude'
          ? await runClaude(input.route.cli, input.messages, input.stream ? sse : undefined, controller.signal)
          : await runCodex(input.messages, controller.signal)
        if (input.stream) {
          if (!sse.sent) sse.chunk({ content: text })
          sse.chunk({}, 'stop')
          res.end('data: [DONE]\n\n')
        } else {
          json(res, 200, {
            id: sse.id, object: 'chat.completion', created: sse.created, model: input.model,
            choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
          })
        }
      }
    } catch (e) {
      const err = e instanceof GatewayError ? e : controller.signal.reason instanceof GatewayError ? controller.signal.reason : new GatewayError(502, 'Sağlayıcı hatası')
      // Akış başladıktan sonra JSON hata eklenmez; bağlantı kapatılır.
      if (res.headersSent) res.destroy()
      else if (!res.destroyed) fail(res, err.status === 499 ? 502 : err.status, err.message)
    } finally {
      clearTimeout(timer)
      if (active === controller) active = undefined
      busy = false
    }
  }

  function sseWriter(res: ServerResponse, model: string) {
    const w = {
      id: `chatcmpl-${randomUUID()}`,
      created: Math.floor(Date.now() / 1000),
      sent: false,
      chunk(delta: { content?: string }, finish: 'stop' | null = null) {
        if (!res.headersSent) res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
        if (delta.content) w.sent = true
        res.write(`data: ${JSON.stringify({ id: w.id, object: 'chat.completion.chunk', created: w.created, model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`)
      },
    }
    return w
  }

  /** Alt süreci başlatır; iptal sinyalinde öldürür. stdout dışındaki çıktılar biriktirilir (günlüğe yazılmaz). */
  function launch(cmd: string, args: string[], env: NodeJS.ProcessEnv, signal: AbortSignal) {
    const child = d.spawn(cmd, args, { cwd: d.cwd, env, stdio: ['pipe', 'pipe', 'pipe'] })
    const kill = () => { child.kill('SIGTERM') }
    signal.addEventListener('abort', kill, { once: true })
    let stderr = ''
    child.stderr?.setEncoding('utf8')
    child.stderr?.on('data', (s: string) => { if (stderr.length < 8000) stderr += s })
    child.stdin?.on('error', () => {})
    const closed = new Promise<number>((resolve) => {
      child.once('error', () => resolve(-1))
      child.once('close', (code) => resolve(code ?? -1))
    }).finally(() => signal.removeEventListener('abort', kill))
    return { child, closed, stderr: () => stderr }
  }

  async function runClaude(cli: string, messages: Message[], sse: ReturnType<typeof sseWriter> | undefined, signal: AbortSignal): Promise<string> {
    const p = launch('claude', [
      '-p', '--model', cli, '--tools', '', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence',
      '--verbose', '--output-format', 'stream-json', '--include-partial-messages', '--system-prompt', CLAUDE_SYSTEM,
    ], cliEnv(d.env, d.claudeDir), signal)
    p.child.stdin?.end(JSON.stringify(messages))
    let result: { result?: unknown; is_error?: unknown } | undefined
    if (p.child.stdout) {
      for await (const line of createInterface({ input: p.child.stdout, crlfDelay: Infinity })) {
        let event: Record<string, unknown>
        try { event = JSON.parse(line) as Record<string, unknown> } catch { continue }
        if (event.type === 'result') result = event
        const delta = (event.event as { delta?: { type?: unknown; text?: unknown } } | undefined)?.delta
        if (sse && delta?.type === 'text_delta' && typeof delta.text === 'string' && delta.text) sse.chunk({ content: delta.text })
      }
    }
    const code = await p.closed
    if (signal.aborted) throw signal.reason
    const text = typeof result?.result === 'string' ? result.result : ''
    if (code !== 0 || !result || result.is_error || !text) throw claudeError(`${text}\n${p.stderr()}`)
    return text
  }

  async function runCodex(messages: Message[], signal: AbortSignal): Promise<string> {
    const env = cliEnv(d.env)
    // Ortamda API anahtarı olsa bile ChatGPT hesabıyla giriş şartı aranır.
    const status = launch('codex', ['login', 'status'], env, signal)
    let out = ''
    status.child.stdout?.setEncoding('utf8')
    status.child.stdout?.on('data', (s: string) => { out += s })
    const statusCode = await status.closed
    if (signal.aborted) throw signal.reason
    const login = `${out}\n${status.stderr()}`
    if (statusCode !== 0 || !/chatgpt/i.test(login) || /not logged in/i.test(login)) {
      throw new GatewayError(502, 'ChatGPT girişi gerekli: Ayarlar > Setüstü AI Gateway > ChatGPT ile giriş')
    }
    const p = launch('codex', [
      'exec', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '--ephemeral', '--sandbox', 'read-only',
      '-c', 'forced_login_method="chatgpt"', '-c', 'web_search="disabled"',
      ...['shell_tool', 'apps', 'plugins', 'multi_agent'].flatMap((f) => ['--disable', f]), '-',
    ], env, signal)
    p.child.stdin?.end(CODEX_PREFIX + JSON.stringify(messages))
    let answer = ''
    p.child.stdout?.setEncoding('utf8')
    p.child.stdout?.on('data', (s: string) => { answer += s })
    const code = await p.closed
    if (signal.aborted) throw signal.reason
    if (code !== 0 || !answer.trim()) {
      if (/usage limit|rate limit|quota|429/i.test(p.stderr())) throw new GatewayError(429, 'ChatGPT hesabının Codex kullanım sınırı doldu')
      throw new GatewayError(502, 'ChatGPT yanıt vermedi: girişi, Codex CLI kurulumunu ve kullanım sınırını kontrol et')
    }
    return answer.trimEnd()
  }

  async function forward(res: ServerResponse, r: Extract<Route, { kind: 'http' }>, model: string, messages: Message[], stream: boolean, signal: AbortSignal) {
    const cloud = r.provider === 'openai'
    if (cloud && !d.apiKey) throw new GatewayError(503, 'OpenAI API anahtarı girilmedi')
    // Yerel istekten önce model yeniden doğrulanır; yoksa buluta geçilmez, 503 döner.
    if (!cloud && !(await discover(r.provider as LocalProvider)).some((m) => m.id === model)) {
      throw new GatewayError(503, `${r.provider === 'ollama' ? 'Ollama' : 'LM Studio'} modeli kullanılamıyor: sunucu açık mı, model yüklü mü?`)
    }
    if (signal.aborted) throw signal.reason
    const headers: Record<string, string> = { 'content-type': 'application/json' }
    if (cloud) headers.authorization = `Bearer ${d.apiKey}`
    const base = cloud ? OPENAI : LOCAL[r.provider as LocalProvider]
    const up = await d.fetch(`${base}/v1/chat/completions`, {
      method: 'POST', headers, redirect: 'error', signal,
      body: JSON.stringify({ model: r.upstream, messages, stream }),
    })
    if (!up.ok) {
      await up.body?.cancel().catch(() => {})
      throw new GatewayError(up.status, up.status === 429 ? `${r.provider} kota veya hız sınırı (HTTP 429)` : `${r.provider} hata döndürdü (HTTP ${up.status})`)
    }
    if (!stream) {
      const data = (await up.json().catch(() => null)) as { choices?: Array<{ message?: unknown }> } | null
      if (!data?.choices?.[0]?.message) throw new GatewayError(502, `${r.provider} geçersiz yanıt döndürdü`)
      return json(res, 200, { ...data, model })
    }
    if (!up.headers.get('content-type')?.includes('text/event-stream') || !up.body) throw new GatewayError(502, `${r.provider} akış döndürmedi`)
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
    for await (const part of up.body as unknown as AsyncIterable<Uint8Array>) {
      if (!res.write(part)) await new Promise<void>((resolve) => res.once('drain', resolve))
    }
    res.end()
  }

  return {
    handle,
    catalog,
    get busy() { return busy },
    /** Kapanışta etkin sohbeti iptal eder. */
    abort() { active?.abort(new GatewayError(503, 'Gateway kapanıyor')) },
  }
}

function claudeError(text: string): GatewayError {
  if (/usage limit|rate limit|quota|limit reached|hit your limit/i.test(text)) return new GatewayError(429, 'Claude hesabının kullanım sınırı doldu')
  if (/log ?in|logged in|authenticat|credential|\/login/i.test(text)) return new GatewayError(502, 'Claude girişi gerekli: Ayarlar > Setüstü AI Gateway > Claude’a giriş yap')
  return new GatewayError(502, 'Claude yanıt vermedi: girişi, kullanım sınırını ve Claude Code CLI kurulumunu kontrol et')
}
