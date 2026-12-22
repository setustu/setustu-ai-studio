// Setüstü AI Gateway: OpenAI Chat Completions biçiminin metin ve araç çağrısı alt kümesini Claude hesabına (Claude Code CLI),
// ChatGPT hesabına (Codex CLI), OpenAI API'ye ve yerel modellere (Ollama, LM Studio) yönlendirir.
// Yalnız 127.0.0.1'de, Gateway anahtarıyla ve Origin taşımayan isteklere çalışır. Aynı anda tek sohbet.
// Komut çalıştırıcı ve HTTP istemcisi dışarıdan verilir (testlerde taklit edilir).
import type { ChildProcess, SpawnOptions } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createInterface } from 'node:readline'
import { resolveCommand, toJpegCommand } from './command.ts'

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
  /** Varsayılan process.platform; Windows'ta CLI'lar .exe olarak aranır, JPEG PowerShell ile yapılır. */
  platform?: NodeJS.Platform
  chatTimeoutMs?: number
  imageTimeoutMs?: number
  /** Aynı anda çalışan sohbet/görsel isteği (varsayılan 3). Fazlası sıraya girer. */
  concurrency?: number
  /** Sırada bekleyebilecek en çok istek (varsayılan 20); dolunca 429 + Retry-After. */
  maxQueue?: number
  discoverTimeoutMs?: number
}

export const CLAUDE_MODELS = { 'claude-opus': 'opus', 'claude-sonnet': 'sonnet', 'claude-haiku': 'haiku' } as const
export const DEFAULT_MODEL = 'claude-sonnet'
export const OPENAI_DEFAULT = 'openai/gpt-4.1-mini'
export const LOCAL = { ollama: 'http://127.0.0.1:11434', lmstudio: 'http://127.0.0.1:1234' } as const
const OPENAI = 'https://api.openai.com'
/** Görseller base64 geldiği için üst sınır yüksek; metin içeriği yine kısa tutulur. */
const MAX_BODY = 40_000_000
const MAX_IMAGES = 8
const MAX_IMAGE_B64 = 7_000_000
const IMAGE_URL = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/]+={0,2})$/
const ROLES = new Set(['system', 'developer', 'user', 'assistant'])
const CLAUDE_SYSTEM = 'Respond to the last user in the JSON conversation. Follow system and developer messages.'
const IMAGE_PREFIX = 'Generate exactly one image with your image generation tool. Do not run shell commands, do not write or edit files and do not ask questions.\n'
const IMAGE_SIZES = new Set(['auto', '1024x1024', '1536x1024', '1024x1536'])

export interface ImageRequest {
  model: string
  prompt: string
  background: 'opaque' | 'transparent'
  format: 'jpeg' | 'png'
  size: string
}

/** Görsel isteğini denetler. Kural: saydam arka plan PNG, arka planlı görsel varsayılan olarak JPEG. */
export function validateImage(raw: string): ImageRequest {
  let b: unknown
  try { b = JSON.parse(raw) } catch { throw new GatewayError(400, 'Geçersiz JSON') }
  if (!isObj(b)) throw new GatewayError(400, 'Gövde bir JSON nesnesi olmalı')
  const extra = Object.keys(b).filter((k) => !['model', 'prompt', 'background', 'output_format', 'size', 'n'].includes(k))
  if (extra.length) throw new GatewayError(400, `Desteklenmeyen alan: ${extra.slice(0, 3).join(', ')}`)
  const model = b.model ?? 'chatgpt'
  if (typeof model !== 'string' || (model !== 'chatgpt' && !/^openai\/\S+$/.test(model))) throw new GatewayError(400, 'Görsel modeli chatgpt ya da openai/<ad> olmalı')
  if (typeof b.prompt !== 'string' || !b.prompt.trim() || b.prompt.length > 32_000) throw new GatewayError(400, 'prompt 1–32.000 karakterlik bir metin olmalı')
  if (b.n !== undefined && b.n !== 1) throw new GatewayError(400, 'Aynı anda tek görsel üretilir (n: 1)')
  const bg = b.background ?? 'opaque'
  if (bg !== 'opaque' && bg !== 'transparent' && bg !== 'auto') throw new GatewayError(400, 'background opaque, transparent ya da auto olmalı')
  const background = bg === 'transparent' ? 'transparent' : 'opaque'
  const format = b.output_format ?? (background === 'transparent' ? 'png' : 'jpeg')
  if (format !== 'jpeg' && format !== 'png') throw new GatewayError(400, 'output_format jpeg ya da png olmalı')
  if (background === 'transparent' && format === 'jpeg') throw new GatewayError(400, 'Saydam arka plan PNG ister; JPEG saydam olamaz')
  const size = b.size ?? 'auto'
  if (typeof size !== 'string' || !IMAGE_SIZES.has(size)) throw new GatewayError(400, `size şunlardan biri olmalı: ${[...IMAGE_SIZES].join(', ')}`)
  return { model, prompt: b.prompt.trim(), background, format, size }
}

/** PNG'nin saydamlık kanalı var mı (renk türü 4 ya da 6). */
export function pngHasAlpha(png: Uint8Array): boolean {
  return png.length > 25 && png[0] === 0x89 && png[1] === 0x50 && (png[25] === 4 || png[25] === 6)
}

const CODEX_PREFIX = 'Answer the last user in this JSON conversation. Respect system and developer messages. Reply directly without using tools.\n'

type HttpProvider = 'openai' | 'ollama' | 'lmstudio'
type LocalProvider = keyof typeof LOCAL
export type Route =
  | { kind: 'claude'; cli: (typeof CLAUDE_MODELS)[keyof typeof CLAUDE_MODELS] }
  | { kind: 'codex' }
  | { kind: 'http'; provider: HttpProvider; upstream: string }

export interface ToolCall { id: string; type: 'function'; function: { name: string; arguments: string } }
/** Kullanıcı mesajı parçası (OpenAI biçimi); görsel yalnız data: adresiyle. */
export type ContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }

export type Message =
  | { role: 'system' | 'developer'; content: string }
  | { role: 'user'; content: string | ContentPart[] }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string }
export interface ToolDef { type: 'function'; function: { name: string; description?: string; parameters?: Record<string, unknown> } }

const TOOL_NAME = /^[A-Za-z0-9_-]{1,64}$/
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)

/** CLI modelleri araç çağıramadığı için araçlar istemde tarif edilir; yanıt tek bir JSON nesnesi olarak istenir. */
export function toolProtocol(tools: ToolDef[]): string {
  return 'You are the model behind an OpenAI-compatible tool-calling API. Messages with role "tool" are results of your earlier tool calls.\n'
    + `Available tools (parameters are JSON Schema): ${JSON.stringify(tools.map((t) => t.function))}\n`
    + 'Your built-in tools are disabled. Reply with exactly one JSON object and nothing else; never use XML or any other tool-call format.\n'
    + 'To call tools: {"tool_calls":[{"name":"<tool name>","arguments":{...}}]}\n'
    + 'To answer without calling a tool: {"content":"<answer>"}\n'
}

/** Konuşmadan sonra gelen hatırlatma: uzun konuşmada baştaki protokol unutulup başka biçim yazılabiliyor. */
export const TOOL_REMINDER = '\n\nEnd of conversation. Reply now with exactly one JSON object, as described above. The first character of your reply must be { and the last must be }.'

/**
 * Araç protokolündeki yanıtın {"content":"…"} alanını geldikçe çözer ve parça parça verir.
 * Yanıt araç çağrısıysa ya da JSON değilse hiçbir şey vermez (son yanıt ayrıca gönderilir).
 * İlk boşluğa kadar bekletir: tek sözcüklük içerik artık olabilir, kararı parseToolReply verir.
 */
export function jsonContentStream(emit: (text: string) => void): (chunk: string) => void {
  let buf = ''
  let mode: 'wait' | 'str' | 'off' = 'wait'
  let i = 0
  let held: string | null = ''
  const ESC: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' }
  return (chunk) => {
    if (mode === 'off') return
    buf += chunk
    if (mode === 'wait') {
      const lead = /^\s*(?:```(?:json)?\s*)?/i.exec(buf)![0].length
      const rest = buf.slice(lead)
      const m = /^\{\s*"content"\s*:\s*"/.exec(rest)
      if (/^`{1,3}(?:j(?:s(?:on?)?)?)?$/i.test(rest)) return // kod çiti yarım geldi
      if (m) { mode = 'str'; i = lead + m[0].length }
      else if (rest.length && (rest[0] !== '{' || /^\{\s*"(?!c)/.test(rest) || rest.length > 24)) { mode = 'off'; return }
      else return
    }
    let out = ''
    while (i < buf.length) {
      const ch = buf[i]!
      if (ch === '"') { mode = 'off'; break }
      if (ch !== '\\') { out += ch; i++; continue }
      const next = buf[i + 1]
      if (next === undefined) break
      if (next === 'u') {
        const hex = buf.slice(i + 2, i + 6)
        if (hex.length < 4) break
        out += String.fromCharCode(parseInt(hex, 16)); i += 6; continue
      }
      out += ESC[next] ?? next; i += 2
    }
    if (held !== null) {
      held += out
      if (!/\S\s/.test(held)) return
      out = held
      held = null
    }
    if (out) emit(out)
  }
}

const newCallId = () => `call_${randomUUID().replaceAll('-', '').slice(0, 24)}`
const newCall = (name: string, args: string): ToolCall => ({ id: newCallId(), type: 'function', function: { name, arguments: args } })

/** Claude'un kendi araç biçiminin etiketleri; istenen JSON yerine bazen bunları yazar. */
const TAG = String.raw`</?(?:antml:)?(?:tool_calls|function_calls|invoke|parameter)\b[^<>]*>`
const FIRST_TAG = new RegExp(TAG)
/** Yalnız etiketten oluşan baş ve son kısım; metnin ortasındaki (ör. kod örneği) etikete dokunulmaz. */
const EDGE_TAGS = new RegExp(String.raw`^(?:\s*${TAG})+|(?:${TAG}\s*)+$`, 'g')

/** Araç çağrısıyla gelen ara metin: "_end", "_placeholder" gibi tek sözcük artıktır. */
function interim(text: string): string | null {
  const t = text.replace(EDGE_TAGS, '').trim()
  return /\s/.test(t) ? t : null
}

function jsonReply(text: string): { content: string | null; toolCalls: ToolCall[] } | null {
  let obj: unknown
  try { obj = JSON.parse(text) } catch { return null }
  if (!isObj(obj)) return null
  const calls = (Array.isArray(obj.tool_calls) ? obj.tool_calls : []).filter((c): c is Record<string, unknown> => isObj(c) && typeof c.name === 'string')
  if (calls.length) {
    return {
      content: typeof obj.content === 'string' ? interim(obj.content) : null,
      toolCalls: calls.map((c) => newCall(c.name as string, typeof c.arguments === 'string' ? c.arguments : JSON.stringify(c.arguments ?? {}))),
    }
  }
  return typeof obj.content === 'string' ? { content: obj.content, toolCalls: [] } : null
}

/** Model yanıtındaki JSON'u araç çağrısına çevirir; JSON değilse düz metin yanıt sayılır. */
export function parseToolReply(text: string): { content: string | null; toolCalls: ToolCall[] } {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  const whole = jsonReply(t)
  if (whole) return whole
  // Model yanlış biçimle başlayıp sonda JSON ile düzeltebilir: geçerli olan sondaki çağrıdır.
  const last = Math.max(...[...t.matchAll(/\{\s*"tool_calls"\s*:/g)].map((m) => m.index), -1)
  const fixed = last > 0 ? jsonReply(t.slice(last, t.lastIndexOf('}') + 1)) : null
  if (fixed?.toolCalls.length) return fixed
  const xml = parseXmlCalls(text)
  if (xml.toolCalls.length) return xml
  const a = t.indexOf('{'), b = t.lastIndexOf('}')
  const inner = a >= 0 && b > a ? jsonReply(t.slice(a, b + 1)) : null
  return inner ?? { content: text.replace(EDGE_TAGS, '').trim(), toolCalls: [] }
}

/**
 * <invoke name="…"><parameter name="…">…</parameter></invoke> biçimini okur. Çağrıdan önceki metin ara mesajdır;
 * sonrası (kapanış etiketi, "düzeltiyorum" notu) atılır. Yinelenen çağrı bir kez çalışır.
 */
function parseXmlCalls(text: string): { content: string | null; toolCalls: ToolCall[] } {
  const found: { name: string; args: string }[] = []
  for (const m of text.matchAll(/<(?:antml:)?invoke\s+name="([^"]+)"\s*>([\s\S]*?)<\/(?:antml:)?invoke>/g)) {
    const args: Record<string, unknown> = {}
    for (const p of m[2]!.matchAll(/<(?:antml:)?parameter\s+name="([^"]+)"[^>]*>([\s\S]*?)<\/(?:antml:)?parameter>/g)) {
      const raw = p[2]!
      let value: unknown = raw
      if (/^\s*([{[]|-?\d|true\b|false\b|null\b)/.test(raw)) { try { value = JSON.parse(raw) } catch { /* metin kalır */ } }
      args[p[1]!] = value
    }
    found.push({ name: m[1]!, args: JSON.stringify(args) })
  }
  const calls = found.filter((c, i) => !found.some((o, j) => o.name === c.name && (o.args === c.args ? j < i : c.args === '{}')))
  return { content: interim(text.slice(0, FIRST_TAG.exec(text)?.index ?? 0)), toolCalls: calls.map((c) => newCall(c.name, c.args)) }
}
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
  const imageTimeout = d.imageTimeoutMs ?? 300_000
  const discoverTimeout = d.discoverTimeoutMs ?? 1800
  const limit = Math.max(1, d.concurrency ?? 3)
  const maxQueue = Math.max(0, d.maxQueue ?? 20)
  let running = 0
  const waiting: Array<() => void> = []
  const active = new Set<AbortController>()

  /** Çalışma yuvası alır; yuva yoksa sıraya girer. full: sıra dolu, gone: istemci beklerken ayrıldı. */
  function acquire(res: ServerResponse): Promise<'ok' | 'full' | 'gone'> {
    if (running < limit) { running++; return Promise.resolve('ok') }
    if (waiting.length >= maxQueue) return Promise.resolve('full')
    return new Promise((resolve) => {
      const go = () => { res.off('close', gone); running++; resolve('ok') }
      const gone = () => { const i = waiting.indexOf(go); if (i >= 0) waiting.splice(i, 1); resolve('gone') }
      res.once('close', gone)
      waiting.push(go)
    })
  }
  function release(): void {
    running--
    waiting.shift()?.()
  }
  const busyFail = (res: ServerResponse) => {
    res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '3' })
    res.end(JSON.stringify({ error: { message: 'Gateway meşgul: sırada çok istek var, biraz sonra yeniden dene', type: 'gateway_busy' } }))
  }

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
      if (body.length > MAX_BODY) throw new GatewayError(413, 'İstek gövdesi çok büyük (en çok 40 MB)')
    }
    return body
  }

  function validate(raw: string): { model: string; messages: Message[]; stream: boolean; route: Route; tools: ToolDef[]; maxTokens?: number } {
    let body: unknown
    try { body = JSON.parse(raw) } catch { throw new GatewayError(400, 'Geçersiz JSON') }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new GatewayError(400, 'Gövde bir JSON nesnesi olmalı')
    const b = body as Record<string, unknown>
    const extra = Object.keys(b).filter((k) => !['model', 'messages', 'stream', 'stream_options', 'tools', 'tool_choice', 'max_tokens'].includes(k))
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
      if (!isObj(m) || typeof m.role !== 'string') throw new GatewayError(400, 'Her mesajda role olmalı')
      if (m.role === 'tool') {
        if (typeof m.tool_call_id !== 'string' || typeof m.content !== 'string') throw new GatewayError(400, 'tool mesajında tool_call_id ve metin content olmalı')
      } else if (m.role === 'assistant' && m.tool_calls !== undefined) {
        const ok = Array.isArray(m.tool_calls) && m.tool_calls.every((c) => isObj(c) && typeof c.id === 'string' && isObj(c.function)
          && typeof c.function.name === 'string' && typeof c.function.arguments === 'string')
        if (!ok || (m.content !== null && typeof m.content !== 'string')) throw new GatewayError(400, 'assistant tool_calls biçimi geçersiz')
      } else if (m.role === 'user' && Array.isArray(m.content)) {
        let images = 0
        for (const part of m.content) {
          if (isObj(part) && part.type === 'text' && typeof part.text === 'string') continue
          const url = isObj(part) && part.type === 'image_url' && isObj(part.image_url) ? part.image_url.url : undefined
          const hit = typeof url === 'string' ? IMAGE_URL.exec(url) : null
          if (!hit) throw new GatewayError(400, 'Mesaj parçası text ya da data:image/(png|jpeg|gif|webp);base64 adresli image_url olmalı')
          if (hit[2]!.length > MAX_IMAGE_B64) throw new GatewayError(413, 'Görsel çok büyük (en çok yaklaşık 5 MB)')
          images++
        }
        if (images > MAX_IMAGES) throw new GatewayError(400, `Bir mesajda en çok ${MAX_IMAGES} görsel olabilir`)
      } else if (!ROLES.has(m.role) || typeof m.content !== 'string') {
        throw new GatewayError(400, 'Her mesajda role (system, developer, user, assistant, tool) ve metin content olmalı')
      }
    }
    const choice = b.tool_choice
    if (choice !== undefined && choice !== 'auto' && choice !== 'none') throw new GatewayError(400, 'tool_choice yalnız auto ya da none olabilir')
    let tools: ToolDef[] = []
    if (b.tools !== undefined) {
      if (!Array.isArray(b.tools) || b.tools.length > 128) throw new GatewayError(400, 'tools en çok 128 araçlık bir dizi olmalı')
      for (const t of b.tools) {
        const f = isObj(t) ? t.function : undefined
        if (!isObj(t) || t.type !== 'function' || !isObj(f) || typeof f.name !== 'string' || !TOOL_NAME.test(f.name)
          || (f.description !== undefined && typeof f.description !== 'string') || (f.parameters !== undefined && !isObj(f.parameters))) {
          throw new GatewayError(400, 'Her araç {type:"function", function:{name, description?, parameters?}} olmalı')
        }
      }
      tools = choice === 'none' ? [] : b.tools as ToolDef[]
    }
    const maxTokens = b.max_tokens
    if (maxTokens !== undefined && (!Number.isInteger(maxTokens) || (maxTokens as number) < 1)) throw new GatewayError(400, 'max_tokens pozitif bir tam sayı olmalı')
    // max_tokens yalnız HTTP sağlayıcılarına iletilir; CLI modelleri kendi sınırını kullanır.
    return { model, messages: messages as Message[], stream, route: r, tools, ...(maxTokens !== undefined ? { maxTokens: maxTokens as number } : {}) }
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.headers.host !== `127.0.0.1:${d.port()}` || req.headers.origin !== undefined) return fail(res, 403, 'Yalnız yerel istemciler')
    if (req.headers.authorization !== `Bearer ${d.key}`) return fail(res, 401, 'Gateway anahtarı eksik ya da yanlış')
    const path = (req.url ?? '').split('?')[0]
    if (path === '/v1/models' && req.method === 'GET') return json(res, 200, { object: 'list', data: await catalog() })
    if (path === '/v1/images/generations' && req.method === 'POST') return handleImage(req, res)
    if (path !== '/v1/chat/completions' || req.method !== 'POST') return fail(res, 404, 'Bilinmeyen adres')

    let input: ReturnType<typeof validate>
    try {
      input = validate(await readBody(req))
    } catch (e) {
      req.resume()
      return e instanceof GatewayError ? fail(res, e.status, e.message) : fail(res, 400, 'İstek okunamadı')
    }
    const slot = await acquire(res)
    if (slot === 'full') return busyFail(res)
    if (slot === 'gone') return
    const controller = new AbortController()
    active.add(controller)
    // Süre sıradan çıkınca başlar.
    const timer = setTimeout(() => controller.abort(new GatewayError(504, 'Sağlayıcı süresinde yanıt vermedi')), chatTimeout)
    // İstemci ayrılırsa süreç ya da üst istek iptal edilir.
    res.on('close', () => { if (!res.writableEnded) controller.abort(new GatewayError(499, 'İstemci ayrıldı')) })
    const sse = sseWriter(res, input.model)
    try {
      if (input.route.kind === 'http') await forward(res, input.route, input.model, input.messages, input.stream, controller.signal, input.tools, input.maxTokens)
      else if (input.tools.length) {
        const prefix = toolProtocol(input.tools)
        // Akışta yanıt metni (JSON'daki content) geldikçe gönderilir; araç çağrısı sonda tek parça.
        let streamed = ''
        const onText = input.stream ? jsonContentStream((s) => { streamed += s; sse.chunk({ content: s }) }) : undefined
        const { text, usage } = input.route.kind === 'claude'
          ? await runClaude(input.route.cli, input.messages, onText, controller.signal, prefix, TOOL_REMINDER)
          : await runCodex(input.messages, controller.signal, 'Do not run commands or use your own tools.\n' + prefix)
        const { content, toolCalls } = parseToolReply(text)
        const finish = toolCalls.length ? 'tool_calls' : 'stop'
        if (input.stream) {
          const rest = !streamed ? content : content?.startsWith(streamed) ? content.slice(streamed.length) : ''
          sse.chunk(toolCalls.length ? { content: rest || undefined, tool_calls: toolCalls.map((c, index) => ({ index, ...c })) } : { content: rest ?? '' })
          sse.chunk({}, finish)
          sse.usage(usage)
          res.end('data: [DONE]\n\n')
        } else {
          json(res, 200, {
            id: sse.id, object: 'chat.completion', created: sse.created, model: input.model,
            choices: [{ index: 0, message: { role: 'assistant', content, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) }, finish_reason: finish }],
            usage: wireUsage(usage),
          })
        }
      } else {
        const { text, usage } = input.route.kind === 'claude'
          ? await runClaude(input.route.cli, input.messages, input.stream ? (s) => sse.chunk({ content: s }) : undefined, controller.signal)
          : await runCodex(input.messages, controller.signal)
        if (input.stream) {
          if (!sse.sent) sse.chunk({ content: text })
          sse.chunk({}, 'stop')
          sse.usage(usage)
          res.end('data: [DONE]\n\n')
        } else {
          json(res, 200, {
            id: sse.id, object: 'chat.completion', created: sse.created, model: input.model,
            choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
            usage: wireUsage(usage),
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
      active.delete(controller)
      release()
    }
  }

  async function handleImage(req: IncomingMessage, res: ServerResponse): Promise<void> {
    let input: ImageRequest
    try {
      input = validateImage(await readBody(req))
    } catch (e) {
      req.resume()
      return e instanceof GatewayError ? fail(res, e.status, e.message) : fail(res, 400, 'İstek okunamadı')
    }
    const slot = await acquire(res)
    if (slot === 'full') return busyFail(res)
    if (slot === 'gone') return
    const controller = new AbortController()
    active.add(controller)
    const timer = setTimeout(() => controller.abort(new GatewayError(504, 'Görsel süresinde üretilemedi')), imageTimeout)
    res.on('close', () => { if (!res.writableEnded) controller.abort(new GatewayError(499, 'İstemci ayrıldı')) })
    try {
      const out = input.model === 'chatgpt' ? await codexImage(input, controller.signal) : await openaiImage(input, controller.signal)
      const warning = input.background === 'transparent' && !pngHasAlpha(out) ? 'Model saydam arka plan vermedi; görsel düz arka planlı.' : undefined
      json(res, 200, {
        created: Math.floor(Date.now() / 1000), model: input.model, output_format: input.format, background: input.background,
        data: [{ b64_json: Buffer.from(out).toString('base64') }], ...(warning ? { warning } : {}),
      })
    } catch (e) {
      const err = e instanceof GatewayError ? e : controller.signal.reason instanceof GatewayError ? controller.signal.reason : new GatewayError(502, 'Görsel üretilemedi')
      if (!res.destroyed) fail(res, err.status === 499 ? 502 : err.status, err.message)
    } finally {
      clearTimeout(timer)
      active.delete(controller)
      release()
    }
  }

  async function requireChatgpt(env: NodeJS.ProcessEnv, signal: AbortSignal): Promise<void> {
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
  }

  /** ChatGPT hesabıyla (Codex'in görsel aracı) üretir; Codex'in kaydettiği dosyayı okur ve siler. */
  async function codexImage(input: ImageRequest, signal: AbortSignal): Promise<Uint8Array> {
    const env = cliEnv(d.env)
    await requireChatgpt(env, signal)
    const p = launch('codex', [
      'exec', '--json', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '--ephemeral', '--sandbox', 'read-only',
      '-c', 'forced_login_method="chatgpt"', '-c', 'web_search="disabled"',
      ...['shell_tool', 'apps', 'plugins', 'multi_agent'].flatMap((f) => ['--disable', f]), '-',
    ], env, signal)
    const hints = [
      input.background === 'transparent' ? 'Use a fully transparent background (PNG with alpha); isolate the subject, no backdrop, no shadow plane.' : '',
      input.size !== 'auto' ? `Image size: ${input.size}.` : '',
    ].filter(Boolean).join(' ')
    p.child.stdin?.end(`${IMAGE_PREFIX}${hints ? hints + '\n' : ''}Image prompt:\n${input.prompt}`)
    let thread = ''
    let said = ''
    let failure = ''
    if (p.child.stdout) {
      for await (const line of createInterface({ input: p.child.stdout, crlfDelay: Infinity })) {
        let e: Record<string, any>
        try { e = JSON.parse(line) as Record<string, any> } catch { continue }
        if (e.type === 'thread.started' && typeof e.thread_id === 'string') thread = e.thread_id
        if (e.item?.type === 'agent_message' && typeof e.item.text === 'string') said = e.item.text
        if (e.type === 'turn.failed' || e.type === 'error') failure = JSON.stringify(e)
      }
    }
    const code = await p.closed
    if (signal.aborted) throw signal.reason
    if (/usage limit|rate limit|quota|429/i.test(failure + p.stderr())) throw new GatewayError(429, 'ChatGPT hesabının görsel kullanım sınırı doldu')
    const dir = thread && /^[\w-]+$/.test(thread) ? join(d.env.CODEX_HOME || join(d.env.HOME ?? d.env.USERPROFILE ?? '', '.codex'), 'generated_images', thread) : ''
    const files = dir ? await readdir(dir).catch(() => [] as string[]) : []
    const pick = files.filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).sort().at(-1)
    if (code !== 0 || !pick) {
      throw new GatewayError(502, `ChatGPT görsel üretmedi${said ? `: ${said.slice(0, 300)}` : ''}`)
    }
    const raw = await readFile(join(dir, pick))
    await rm(dir, { recursive: true, force: true })
    return input.format === 'jpeg' && !/\.jpe?g$/i.test(pick) ? toJpeg(raw, signal) : raw
  }

  /** JPEG'e çevirir; komut platforma göre seçilir (toJpegCommand). */
  async function toJpeg(img: Uint8Array, signal: AbortSignal): Promise<Uint8Array> {
    const tmp = await mkdtemp(join(d.cwd, 'img-'))
    try {
      await writeFile(join(tmp, 'in.png'), img)
      const { cmd, args } = toJpegCommand(d.platform ?? process.platform, join(tmp, 'in.png'), join(tmp, 'out.jpg'))
      const p = launch(cmd, args, d.env, signal)
      p.child.stdin?.end()
      const code = await p.closed
      if (signal.aborted) throw signal.reason
      if (code !== 0 || !(await stat(join(tmp, 'out.jpg')).catch(() => null))) throw new GatewayError(502, 'Görsel JPEG\'e çevrilemedi')
      return await readFile(join(tmp, 'out.jpg'))
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  }

  async function openaiImage(input: ImageRequest, signal: AbortSignal): Promise<Uint8Array> {
    if (!d.apiKey) throw new GatewayError(503, 'OpenAI API anahtarı girilmedi')
    const up = await d.fetch(`${OPENAI}/v1/images/generations`, {
      method: 'POST', redirect: 'error', signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${d.apiKey}` },
      body: JSON.stringify({ model: input.model.slice(7), prompt: input.prompt, n: 1, size: input.size, background: input.background, output_format: input.format }),
    })
    const data = (await up.json().catch(() => null)) as { data?: Array<{ b64_json?: string }>; error?: { message?: string } } | null
    if (!up.ok) {
      const msg = typeof data?.error?.message === 'string' ? `: ${data.error.message.slice(0, 300)}` : ''
      throw new GatewayError(up.status === 429 ? 429 : up.status === 400 ? 400 : 502, `OpenAI görsel hatası (HTTP ${up.status})${msg}`)
    }
    const b64 = data?.data?.[0]?.b64_json
    if (typeof b64 !== 'string' || !b64) throw new GatewayError(502, 'OpenAI görsel döndürmedi')
    return Buffer.from(b64, 'base64')
  }

  function sseWriter(res: ServerResponse, model: string) {
    const w = {
      id: `chatcmpl-${randomUUID()}`,
      created: Math.floor(Date.now() / 1000),
      sent: false,
      chunk(delta: { content?: string | undefined; tool_calls?: Array<ToolCall & { index: number }> }, finish: 'stop' | 'tool_calls' | null = null) {
        if (!res.headersSent) res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
        if (delta.content) w.sent = true
        res.write(`data: ${JSON.stringify({ id: w.id, object: 'chat.completion.chunk', created: w.created, model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`)
      },
      /** OpenAI'nin include_usage biçimi: boş choices ve usage taşıyan son parça. */
      usage(u: TokenUsage) {
        res.write(`data: ${JSON.stringify({ id: w.id, object: 'chat.completion.chunk', created: w.created, model, choices: [], usage: wireUsage(u) })}\n\n`)
      },
    }
    return w
  }

  /** Alt süreci başlatır; iptal sinyalinde öldürür. stdout dışındaki çıktılar biriktirilir (günlüğe yazılmaz). */
  function launch(cmd: string, args: string[], env: NodeJS.ProcessEnv, signal: AbortSignal) {
    const child = d.spawn(resolveCommand(cmd, env, d.platform), args, { cwd: d.cwd, env, stdio: ['pipe', 'pipe', 'pipe'] })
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

  async function runClaude(cli: string, all: Message[], onText: ((text: string) => void) | undefined, signal: AbortSignal, prefix = '', suffix = ''): Promise<{ text: string; usage: TokenUsage }> {
    const { messages, images } = splitImages(all)
    const p = launch('claude', [
      '-p', '--model', cli, '--tools', '', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence',
      '--verbose', '--output-format', 'stream-json', '--include-partial-messages', '--system-prompt', CLAUDE_SYSTEM,
      // Görsel varsa istem tek bir stream-json kullanıcı mesajı olarak gider: metin + görsel blokları.
      ...(images.length ? ['--input-format', 'stream-json'] : []),
    ], cliEnv(d.env, d.claudeDir), signal)
    const input = prefix + JSON.stringify(messages) + suffix
    p.child.stdin?.end(images.length
      ? JSON.stringify({
        type: 'user',
        message: {
          role: 'user',
          content: [
            { type: 'text', text: input },
            ...images.flatMap((img, i) => [{ type: 'text', text: `[görsel ${i + 1}]` }, { type: 'image', source: { type: 'base64', media_type: img.mime, data: img.data } }]),
          ],
        },
      }) + '\n'
      : input)
    let result: { result?: unknown; is_error?: unknown; usage?: unknown } | undefined
    if (p.child.stdout) {
      for await (const line of createInterface({ input: p.child.stdout, crlfDelay: Infinity })) {
        let event: Record<string, unknown>
        try { event = JSON.parse(line) as Record<string, unknown> } catch { continue }
        if (event.type === 'result') result = event
        const delta = (event.event as { delta?: { type?: unknown; text?: unknown } } | undefined)?.delta
        if (onText && delta?.type === 'text_delta' && typeof delta.text === 'string' && delta.text) onText(delta.text)
      }
    }
    const code = await p.closed
    if (signal.aborted) throw signal.reason
    const text = typeof result?.result === 'string' ? result.result : ''
    if (code !== 0 || !result || result.is_error || !text) throw claudeError(`${text}\n${p.stderr()}`)
    return { text, usage: claudeUsage(result.usage) ?? estimateUsage(input + CLAUDE_SYSTEM, text) }
  }

  async function runCodex(all: Message[], signal: AbortSignal, prefix = CODEX_PREFIX): Promise<{ text: string; usage: TokenUsage }> {
    const env = cliEnv(d.env)
    await requireChatgpt(env, signal)
    const { messages, images } = splitImages(all)
    // Codex görseli dosyadan okur: geçici klasöre yazılır, iş bitince silinir.
    const tmp = images.length ? await mkdtemp(join(d.cwd, 'img-')) : ''
    const files: string[] = []
    for (const [i, img] of images.entries()) {
      const f = join(tmp, `gorsel-${i + 1}.${img.mime.split('/')[1]}`)
      await writeFile(f, Buffer.from(img.data, 'base64'))
      files.push(f)
    }
    try {
      return await codexText(messages, files, env, signal, prefix)
    } finally {
      if (tmp) await rm(tmp, { recursive: true, force: true })
    }
  }

  async function codexText(messages: Message[], images: string[], env: NodeJS.ProcessEnv, signal: AbortSignal, prefix: string): Promise<{ text: string; usage: TokenUsage }> {
    const p = launch('codex', [
      'exec', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '--ephemeral', '--sandbox', 'read-only',
      '-c', 'forced_login_method="chatgpt"', '-c', 'web_search="disabled"',
      ...['shell_tool', 'apps', 'plugins', 'multi_agent'].flatMap((f) => ['--disable', f]), '-',
      // İstem konumsal '-' ile stdin'den; görseller ondan sonra (çok değerli seçenek '-'yi yutmasın).
      ...images.flatMap((f) => ['--image', f]),
    ], env, signal)
    const input = prefix + JSON.stringify(messages)
    p.child.stdin?.end(input)
    let answer = ''
    p.child.stdout?.setEncoding('utf8')
    p.child.stdout?.on('data', (s: string) => { answer += s })
    const code = await p.closed
    if (signal.aborted) throw signal.reason
    if (code !== 0 || !answer.trim()) {
      if (/usage limit|rate limit|quota|429/i.test(p.stderr())) throw new GatewayError(429, 'ChatGPT hesabının Codex kullanım sınırı doldu')
      throw new GatewayError(502, 'ChatGPT yanıt vermedi: girişi, Codex CLI kurulumunu ve kullanım sınırını kontrol et')
    }
    const text = answer.trimEnd()
    return { text, usage: codexUsage(p.stderr(), input, text) }
  }

  async function forward(res: ServerResponse, r: Extract<Route, { kind: 'http' }>, model: string, messages: Message[], stream: boolean, signal: AbortSignal, tools: ToolDef[] = [], maxTokens?: number) {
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
      body: JSON.stringify({
        model: r.upstream, messages, stream, ...(stream ? { stream_options: { include_usage: true } } : {}),
        ...(tools.length ? { tools } : {}), ...(maxTokens ? { max_tokens: maxTokens } : {}),
      }),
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
    /** Tüm yuvalar dolu mu. */
    get busy() { return running >= limit },
    /** Sırada bekleyen istek sayısı. */
    get queued() { return waiting.length },
    /** Kapanışta etkin istekleri iptal eder. */
    abort() { for (const c of active) c.abort(new GatewayError(503, 'Gateway kapanıyor')) },
  }
}

/** CLI'ya giden görsel. */
export interface CliImage { mime: string; data: string }

/**
 * CLI'lar konuşmayı JSON metin olarak alır: görsel parçaları "[görsel N ekte]" yazısına çevrilir,
 * görseller sırayla ayrıca verilir (Claude: stream-json görsel bloğu, Codex: --image dosyası).
 */
export function splitImages(messages: Message[]): { messages: Message[]; images: CliImage[] } {
  const images: CliImage[] = []
  const out = messages.map((m): Message => {
    if (m.role !== 'user' || typeof m.content === 'string') return m
    const text = m.content.map((part) => {
      if (part.type === 'text') return part.text
      const hit = IMAGE_URL.exec(part.image_url.url)!
      images.push({ mime: hit[1]!, data: hit[2]! })
      return `[görsel ${images.length} ekte]`
    }).join('\n')
    return { role: 'user', content: text }
  })
  return { messages: out, images }
}

/** Bir çağrının token kullanımı. */
export interface TokenUsage { prompt: number; completion: number }

const wireUsage = (u: TokenUsage) => ({ prompt_tokens: u.prompt, completion_tokens: u.completion, total_tokens: u.prompt + u.completion })

/** Kabaca 4 karakter = 1 token; CLI kullanım bildirmezse. */
export function estimateUsage(input: string, output: string): TokenUsage {
  return { prompt: Math.ceil(input.length / 4), completion: Math.ceil(output.length / 4) }
}

/** Claude CLI result olayındaki usage: önbellekten okunan ve yazılan giriş de giriş tokenıdır. */
export function claudeUsage(u: unknown): TokenUsage | null {
  if (!u || typeof u !== 'object') return null
  const n = (k: string) => { const v = (u as Record<string, unknown>)[k]; return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0 }
  const prompt = n('input_tokens') + n('cache_creation_input_tokens') + n('cache_read_input_tokens')
  const completion = n('output_tokens')
  return prompt + completion > 0 ? { prompt, completion } : null
}

/** Codex CLI toplamı stderr'e "tokens used" diye yazar; çıkış tahmin edilip kalanı giriş sayılır. */
export function codexUsage(stderr: string, input: string, output: string): TokenUsage {
  const est = estimateUsage(input, output)
  const m = /tokens used[^\d]*([\d.,]+)/i.exec(stderr)
  const total = m ? Number(m[1]!.replace(/[.,]/g, '')) : NaN
  if (!Number.isFinite(total) || total <= 0) return est
  const completion = Math.min(est.completion, total)
  return { prompt: total - completion, completion }
}

function claudeError(text: string): GatewayError {
  if (/usage limit|rate limit|quota|limit reached|hit your limit/i.test(text)) return new GatewayError(429, 'Claude hesabının kullanım sınırı doldu')
  if (/log ?in|logged in|authenticat|credential|\/login/i.test(text)) return new GatewayError(502, 'Claude girişi gerekli: Ayarlar > Setüstü AI Gateway > Claude’a giriş yap')
  return new GatewayError(502, 'Claude yanıt vermedi: girişi, kullanım sınırını ve Claude Code CLI kurulumunu kontrol et')
}
