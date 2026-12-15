// Kabul testleri: ağ ve gerçek CLI olmadan, taklit komut çalıştırıcı ve taklit HTTP istemcisiyle.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough, Readable } from 'node:stream'
import { cliEnv, createGateway, route, type Spawn } from './gateway.ts'
import { ensureKey } from './key.ts'

const KEY = 'a'.repeat(64)
const PORT = 18317

// --- Taklit yanıt ------------------------------------------------------------
class FakeRes extends EventEmitter {
  status = 0
  headers: Record<string, string> = {}
  body = ''
  headersSent = false
  writableEnded = false
  destroyed = false
  done: Promise<void>
  private resolve!: () => void
  constructor() { super(); this.done = new Promise((r) => { this.resolve = r }) }
  writeHead(status: number, headers: Record<string, string>) { this.status = status; this.headers = headers; this.headersSent = true; return this }
  write(part: string | Uint8Array) { this.body += typeof part === 'string' ? part : Buffer.from(part).toString(); return true }
  end(part?: string) { if (part) this.write(part); this.writableEnded = true; this.resolve(); this.emit('close'); return this }
  destroy() { this.destroyed = true; this.resolve(); this.emit('close'); return this }
  json() { return JSON.parse(this.body) as Record<string, any> }
  events() { return this.body.split('\n\n').filter(Boolean) }
}

function request(path: string, o: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
  const req = Readable.from(o.body === undefined ? [] : [Buffer.from(o.body)], { objectMode: false }) as unknown as IncomingMessage
  Object.assign(req, { method: o.method ?? 'GET', url: path, headers: { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${KEY}`, ...o.headers } })
  return req
}

// --- Taklit süreç ------------------------------------------------------------
interface Call { cmd: string; args: string[]; env: NodeJS.ProcessEnv; stdin: string; killed: boolean }
type Script = (c: Call, out: PassThrough, err: PassThrough, exit: (code: number) => void) => void

function fakeSpawn(script: Script) {
  const calls: Call[] = []
  const spawn: Spawn = (cmd, args, options) => {
    const child = new EventEmitter() as ChildProcess & EventEmitter
    const stdin = new PassThrough(), stdout = new PassThrough(), stderr = new PassThrough()
    const call: Call = { cmd, args, env: options.env ?? {}, stdin: '', killed: false }
    calls.push(call)
    let exited = false
    const exit = (code: number) => {
      if (exited) return
      exited = true
      stdout.end(); stderr.end()
      setImmediate(() => child.emit('close', code))
    }
    Object.assign(child, {
      stdin, stdout, stderr,
      kill() { call.killed = true; exit(143); return true },
    })
    stdin.setEncoding('utf8')
    stdin.on('data', (s: string) => { call.stdin += s })
    stdin.on('end', () => script(call, stdout, stderr, exit))
    // login status gibi stdin'i hiç kapatılmayan komutlar için de çalışsın.
    if (args[0] === 'login') setImmediate(() => script(call, stdout, stderr, exit))
    return child
  }
  return { spawn, calls }
}

const codexOk: Script = (c, out, _err, exit) => {
  if (c.args[0] === 'login') { out.write('Logged in using ChatGPT\n'); return exit(0) }
  out.write('Merhaba\n'); exit(0)
}

function claudeLines(texts: string[], result: string, isError = false): string {
  return [
    JSON.stringify({ type: 'system', subtype: 'init' }),
    ...texts.map((t) => JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: t } } })),
    JSON.stringify({ type: 'result', result, is_error: isError }),
  ].join('\n') + '\n'
}

// --- Taklit HTTP -------------------------------------------------------------
interface Seen { url: string; init: RequestInit }
function fakeFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const seen: Seen[] = []
  const f = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input)
    seen.push({ url, init })
    return handler(url, init)
  }) as typeof fetch
  return { fetch: f, seen }
}

const localServers = (url: string): Response | null => {
  if (url === 'http://127.0.0.1:11434/api/tags') {
    return Response.json({ models: [{ name: 'qwen:8b' }, { name: 'gpt-oss:120b-cloud' }, { name: 'uzak', remote_host: 'https://ollama.com' }] })
  }
  if (url === 'http://127.0.0.1:1234/v1/models') return Response.json({ data: [{ id: 'local/test' }] })
  return null
}

function gateway(o: { script?: Script; http?: (url: string, init: RequestInit) => Response | Promise<Response>; apiKey?: string; env?: NodeJS.ProcessEnv; chatTimeoutMs?: number } = {}) {
  const sp = fakeSpawn(o.script ?? codexOk)
  const ff = fakeFetch(o.http ?? ((url) => localServers(url) ?? new Response('yok', { status: 404 })))
  const gw = createGateway({
    port: () => PORT, key: KEY, apiKey: o.apiKey, spawn: sp.spawn, fetch: ff.fetch,
    env: o.env ?? { PATH: '/usr/bin', HOME: '/tmp/ev' }, cwd: tmpdir(), claudeDir: '/tmp/ev/.setustu-claude',
    ...(o.chatTimeoutMs ? { chatTimeoutMs: o.chatTimeoutMs } : {}),
  })
  async function call(path: string, opts: Parameters<typeof request>[1] = {}) {
    const res = new FakeRes()
    await gw.handle(request(path, opts), res as unknown as ServerResponse)
    return res
  }
  const chat = (body: unknown) => call('/v1/chat/completions', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) })
  return { gw, call, chat, calls: sp.calls, seen: ff.seen }
}

const user = [{ role: 'user', content: 'Yalnızca OK yaz.' }]

// --- Testler -----------------------------------------------------------------
test('anahtar yok 401, yanlış Host 403, Origin 403; sağlayıcı çağrılmaz', async () => {
  const g = gateway()
  assert.equal((await g.call('/v1/models', { headers: { authorization: '' } })).status, 401)
  assert.equal((await g.call('/v1/models', { headers: { host: 'localhost:18317' } })).status, 403)
  assert.equal((await g.call('/v1/models', { headers: { origin: 'https://kotu.example' } })).status, 403)
  assert.equal((await g.call('/v1/chat/completions', { method: 'POST', headers: { authorization: 'Bearer yanlis' }, body: JSON.stringify({ messages: user }) })).status, 401)
  assert.equal(g.calls.length + g.seen.length, 0)
  assert.equal((await g.call('/v1/bilinmeyen')).status, 404)
  assert.equal((await g.call('/v1/chat/completions')).status, 404)
})

test('geçersiz istekler 400, büyük gövde 413', async () => {
  const g = gateway()
  for (const body of [
    '{bozuk',
    { messages: [] },
    { messages: [{ role: 'user', content: 5 }] },
    { messages: user, stream: 'evet' },
    { messages: user, temperature: 0.2 },
    { messages: [{ role: 'tool', content: 'x' }] },
    { model: 'gpt-4', messages: user },
  ]) {
    const r = await g.chat(body)
    assert.equal(r.status, 400, JSON.stringify(body))
    assert.equal(r.json().error.type, 'gateway_error')
  }
  assert.equal((await g.chat('x'.repeat(200_001))).status, 413)
  assert.equal(g.calls.length, 0)
})

test('model kimlikleri yönlendirmeye çevrilir', () => {
  assert.deepEqual(route('claude-opus'), { kind: 'claude', cli: 'opus' })
  assert.deepEqual(route('chatgpt'), { kind: 'codex' })
  assert.deepEqual(route('lmstudio/local/test'), { kind: 'http', provider: 'lmstudio', upstream: 'local/test' })
  assert.equal(route('openai/'), null)
  assert.equal(route('claude'), null)
})

test('model verilmezse Claude Sonnet; parçalı JSON satırları birleşir, yanıt bir kez görünür', async () => {
  const g = gateway({
    env: { PATH: '/usr/bin', CLAUDE_CODE_OAUTH_TOKEN: 'gizli', ANTHROPIC_API_KEY: 'gizli', OPENAI_API_KEY: 'gizli' },
    script: (_c, out, _e, exit) => {
      // Satırlar parçalanarak ve birleştirilerek gelir.
      const all = claudeLines(['Mer', 'haba'], 'Merhaba')
      out.write(all.slice(0, 17)); out.write(all.slice(17, 90)); out.write(all.slice(90)); exit(0)
    },
  })
  const r = await g.chat({ messages: [{ role: 'system', content: 'Kısa yanıt ver.' }, ...user] })
  assert.equal(r.status, 200)
  const data = r.json()
  assert.equal(data.choices[0].message.content, 'Merhaba')
  assert.equal(data.model, 'claude-sonnet')
  assert.match(data.id, /^chatcmpl-/)
  const c = g.calls[0]!
  assert.equal(c.cmd, 'claude')
  assert.equal(c.args[c.args.indexOf('--model') + 1], 'sonnet')
  assert.equal(c.env.CLAUDE_CONFIG_DIR, '/tmp/ev/.setustu-claude')
  assert.equal(c.env.CLAUDE_CODE_OAUTH_TOKEN, undefined)
  assert.equal(c.env.ANTHROPIC_API_KEY, undefined)
  assert.equal(c.env.OPENAI_API_KEY, undefined)
  assert.equal(JSON.parse(c.stdin).length, 2)

  const s = await g.chat({ model: 'claude-opus', messages: user, stream: true })
  assert.equal(s.headers['content-type'], 'text/event-stream')
  const ev = s.events()
  assert.equal(ev.at(-1), 'data: [DONE]')
  const chunks = ev.slice(0, -1).map((e) => JSON.parse(e.slice(6)))
  assert.deepEqual(chunks.map((x) => x.choices[0].delta.content ?? null), ['Mer', 'haba', null])
  assert.equal(chunks.at(-1).choices[0].finish_reason, 'stop')
  assert.equal(new Set(chunks.map((x) => x.id)).size, 1)
})

test('Claude hataları: giriş, kota ve sıfırdan farklı çıkış', async () => {
  let mode = 'login'
  const g = gateway({
    script: (_c, out, _e, exit) => {
      if (mode === 'login') { out.write(claudeLines([], 'Not logged in · Please run /login', true)); return exit(1) }
      if (mode === 'quota') { out.write(claudeLines([], "You've hit your limit · resets 5pm", true)); return exit(1) }
      out.write(claudeLines([], 'tamam')); exit(2)
    },
  })
  const a = await g.chat({ model: 'claude-haiku', messages: user })
  assert.equal(a.status, 502); assert.match(a.json().error.message, /giriş/)
  mode = 'quota'
  const b = await g.chat({ model: 'claude-haiku', messages: user })
  assert.equal(b.status, 429); assert.match(b.json().error.message, /sınır/)
  mode = 'exit'
  assert.equal((await g.chat({ model: 'claude-haiku', messages: user })).status, 502)
})

test('ChatGPT hesabı: anahtarsız yanıt; stdin çok turlu; anahtarlar süreçte yok; SSE tek içerik', async () => {
  const g = gateway({ env: { PATH: '/usr/bin', OPENAI_API_KEY: 'sk-x', CODEX_API_KEY: 'ck-x' } })
  const turns = [{ role: 'user', content: 'Selam' }, { role: 'assistant', content: 'Merhaba' }, { role: 'user', content: 'Nasılsın?' }]
  const r = await g.chat({ model: 'chatgpt', messages: turns })
  assert.equal(r.status, 200)
  assert.equal(r.json().choices[0].message.content, 'Merhaba')
  const exec = g.calls.find((c) => c.args[0] === 'exec')!
  assert.ok(exec.args.includes('forced_login_method="chatgpt"'))
  assert.deepEqual(JSON.parse(exec.stdin.slice(exec.stdin.indexOf('['))), turns)
  for (const c of g.calls) { assert.equal(c.env.OPENAI_API_KEY, undefined); assert.equal(c.env.CODEX_API_KEY, undefined) }

  const s = await g.chat({ model: 'chatgpt', messages: user, stream: true })
  const ev = s.events()
  assert.equal(ev.length, 3)
  assert.equal(JSON.parse(ev[0]!.slice(6)).choices[0].delta.content, 'Merhaba')
  assert.equal(JSON.parse(ev[1]!.slice(6)).choices[0].finish_reason, 'stop')
  assert.equal(ev[2], 'data: [DONE]')
})

test('ChatGPT: giriş yoksa, boş çıktı ve başarısız çıkış 502', async () => {
  let mode = 'nologin'
  const g = gateway({
    script: (c, out, _e, exit) => {
      if (c.args[0] === 'login') { out.write(mode === 'nologin' ? 'Logged in using an API key\n' : 'Logged in using ChatGPT\n'); return exit(0) }
      if (mode === 'empty') return exit(0)
      out.write('yarım'); exit(1)
    },
  })
  const a = await g.chat({ model: 'chatgpt', messages: user })
  assert.equal(a.status, 502); assert.match(a.json().error.message, /ChatGPT girişi/)
  assert.ok(!g.calls.some((c) => c.args[0] === 'exec'))
  mode = 'empty'
  assert.equal((await g.chat({ model: 'chatgpt', messages: user })).status, 502)
  mode = 'fail'
  assert.equal((await g.chat({ model: 'chatgpt', messages: user })).status, 502)
})

test('OpenAI API: anahtarsız 503; anahtarla yalnız OpenAI hedefine doğru model gider', async () => {
  assert.equal((await gateway().chat({ model: 'openai/gpt-4.1-mini', messages: user })).status, 503)
  const g = gateway({
    apiKey: 'sk-test',
    http: (url, init) => localServers(url) ?? Response.json({ id: 'x', choices: [{ message: { role: 'assistant', content: JSON.parse(String(init.body)).model } }] }),
  })
  const r = await g.chat({ model: 'openai/gpt-4.1-mini', messages: user })
  assert.equal(r.status, 200)
  assert.equal(r.json().choices[0].message.content, 'gpt-4.1-mini')
  assert.equal(r.json().model, 'openai/gpt-4.1-mini')
  const post = g.seen.at(-1)!
  assert.equal(post.url, 'https://api.openai.com/v1/chat/completions')
  assert.equal((post.init.headers as Record<string, string>).authorization, 'Bearer sk-test')
  assert.equal(post.init.redirect, 'error')
  const list = (await g.call('/v1/models')).json().data.map((m: { id: string }) => m.id)
  assert.ok(list.includes('openai/gpt-4.1-mini'))
})

test('yerel keşif: biri kapalıyken diğeri listelenir; bulut ve uzak modeller çalıştırılmaz', async () => {
  const g = gateway({ http: (url) => { if (url.includes(':1234')) throw new TypeError('bağlanılamadı'); return localServers(url) ?? new Response('', { status: 404 }) } })
  const ids = (await g.call('/v1/models')).json().data.map((m: { id: string }) => m.id)
  assert.deepEqual(ids, ['claude-opus', 'claude-sonnet', 'claude-haiku', 'chatgpt', 'ollama/qwen:8b'])
  assert.equal((await g.chat({ model: 'ollama/gpt-oss:120b-cloud', messages: user })).status, 503)
  assert.equal((await g.chat({ model: 'ollama/uzak', messages: user })).status, 503)
  assert.equal((await g.chat({ model: 'lmstudio/local/test', messages: user })).status, 503)
  assert.ok(!g.seen.some((s) => s.url.endsWith('/chat/completions')))
})

test('iç içe model adı: lmstudio/local/test sunucuya local/test gider; yerel isteklerde Authorization yok', async () => {
  const g = gateway({
    apiKey: 'sk-test',
    http: (url, init) => {
      const l = localServers(url)
      if (l) return l
      const { model, stream } = JSON.parse(String(init.body))
      if (stream) return new Response(`data: {"model":"${model}"}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } })
      return Response.json({ choices: [{ message: { role: 'assistant', content: model } }] })
    },
  })
  const r = await g.chat({ model: 'lmstudio/local/test', messages: user })
  assert.equal(r.json().choices[0].message.content, 'local/test')
  assert.equal(r.json().model, 'lmstudio/local/test')
  const s = await g.chat({ model: 'ollama/qwen:8b', messages: user, stream: true })
  assert.equal(s.body, 'data: {"model":"qwen:8b"}\n\ndata: [DONE]\n\n')
  for (const x of g.seen.filter((s) => s.url.startsWith('http://127.0.0.1'))) {
    assert.equal((x.init.headers as Record<string, string> | undefined)?.authorization, undefined)
  }
  // Üst servis hatası durum koduyla döner.
  const h = gateway({ http: (url) => localServers(url) ?? new Response('iç ayrıntı', { status: 500 }) })
  const e = await h.chat({ model: 'ollama/qwen:8b', messages: user })
  assert.equal(e.status, 500)
  assert.doesNotMatch(e.body, /iç ayrıntı/)
})

test('eşzamanlılık: ikinci sohbet 429; iptal ve zaman aşımından sonra yeni sohbet çalışır', async () => {
  let hang = true
  const g = gateway({
    chatTimeoutMs: 80,
    script: (c, out, _e, exit) => { if (hang) return; out.write(claudeLines([], 'tamam')); exit(0) },
  })
  // 1) İstemci ayrılınca süreç öldürülür, kilit bırakılır.
  const res = new FakeRes()
  const first = g.gw.handle(request('/v1/chat/completions', { method: 'POST', body: JSON.stringify({ messages: user }) }), res as unknown as ServerResponse)
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(g.gw.busy, true)
  assert.equal((await g.chat({ messages: user })).status, 429)
  res.destroy()
  await first
  assert.equal(g.calls[0]!.killed, true)
  assert.equal(g.gw.busy, false)
  // 2) Zaman aşımı.
  const t = await g.chat({ messages: user })
  assert.equal(t.status, 504)
  assert.equal(g.gw.busy, false)
  // 3) Sonraki sohbet çalışır.
  hang = false
  assert.equal((await g.chat({ messages: user })).status, 200)
})

test('CLI ortamı ve anahtar dosyası', () => {
  const env = cliEnv({ OPENAI_API_KEY: 'a', CODEX_API_KEY: 'b', CLAUDE_X: 'c', PATH: '/bin' }, '/d')
  assert.deepEqual(env, { PATH: '/bin', CLAUDE_CONFIG_DIR: '/d' })
  const dir = mkdtempSync(join(tmpdir(), 'gw-key-'))
  const file = join(dir, 'setustu-gateway-test', 'local.key')
  const k = ensureKey(file)
  assert.match(k, /^[0-9a-f]{64}$/)
  assert.equal(ensureKey(file), k)
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.equal(statSync(join(dir, 'setustu-gateway-test')).mode & 0o777, 0o700)
  writeFileSync(file, 'bozuk')
  const k2 = ensureKey(file)
  assert.notEqual(k2, k)
  assert.equal(readFileSync(file, 'utf8'), k2)
})
