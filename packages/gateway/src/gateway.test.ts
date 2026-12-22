// Kabul testleri: ağ ve gerçek CLI olmadan, taklit komut çalıştırıcı ve taklit HTTP istemcisiyle.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough, Readable } from 'node:stream'
import { claudeUsage, cliEnv, codexUsage, createGateway, jsonContentStream, splitImages, parseToolReply, pngHasAlpha, route, validateImage, type Spawn } from './gateway.ts'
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

function gateway(o: { script?: Script; http?: (url: string, init: RequestInit) => Response | Promise<Response>; apiKey?: string; env?: NodeJS.ProcessEnv; chatTimeoutMs?: number; concurrency?: number; maxQueue?: number } = {}) {
  const sp = fakeSpawn(o.script ?? codexOk)
  const ff = fakeFetch(o.http ?? ((url) => localServers(url) ?? new Response('yok', { status: 404 })))
  const gw = createGateway({
    port: () => PORT, key: KEY, apiKey: o.apiKey, spawn: sp.spawn, fetch: ff.fetch,
    env: o.env ?? { PATH: '/usr/bin', HOME: '/tmp/ev' }, cwd: tmpdir(), claudeDir: '/tmp/ev/.setustu-claude',
    ...(o.chatTimeoutMs ? { chatTimeoutMs: o.chatTimeoutMs } : {}),
    ...(o.concurrency !== undefined ? { concurrency: o.concurrency } : {}),
    ...(o.maxQueue !== undefined ? { maxQueue: o.maxQueue } : {}),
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
    { messages: user, tools: [{ type: 'function', function: { name: 'kötü ad' } }] },
    { messages: user, tools: 'x' },
    { messages: user, tool_choice: 'required' },
    { messages: user, max_tokens: 0 },
    { messages: [{ role: 'assistant', content: null, tool_calls: [{ id: '1' }] }] },
  ]) {
    const r = await g.chat(body)
    assert.equal(r.status, 400, JSON.stringify(body))
    assert.equal(r.json().error.type, 'gateway_error')
  }
  assert.equal((await g.chat('x'.repeat(40_000_001))).status, 413)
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
  const all = ev.slice(0, -1).map((e) => JSON.parse(e.slice(6)))
  const chunks = all.filter((x) => x.choices.length)
  assert.deepEqual(chunks.map((x) => x.choices[0].delta.content ?? null), ['Mer', 'haba', null])
  assert.equal(chunks.at(-1).choices[0].finish_reason, 'stop')
  assert.equal(new Set(all.map((x) => x.id)).size, 1)
  // Son parça kullanım bildirir (claudeLines usage vermez: tahmin).
  assert.ok(all.at(-1).usage.prompt_tokens > 0 && all.at(-1).usage.completion_tokens > 0)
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
  assert.equal(ev.length, 4)
  assert.equal(JSON.parse(ev[0]!.slice(6)).choices[0].delta.content, 'Merhaba')
  assert.equal(JSON.parse(ev[1]!.slice(6)).choices[0].finish_reason, 'stop')
  assert.deepEqual(JSON.parse(ev[2]!.slice(6)).choices, [])
  assert.equal(ev[3], 'data: [DONE]')
  assert.ok(r.json().usage.total_tokens > 0)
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

test('eşzamanlılık: yuva ve sıra doluysa 429 + Retry-After; iptal ve zaman aşımından sonra yeni sohbet çalışır', async () => {
  let hang = true
  const g = gateway({
    chatTimeoutMs: 80, concurrency: 1, maxQueue: 0,
    script: (c, out, _e, exit) => { if (hang) return; out.write(claudeLines([], 'tamam')); exit(0) },
  })
  // 1) İstemci ayrılınca süreç öldürülür, kilit bırakılır.
  const res = new FakeRes()
  const first = g.gw.handle(request('/v1/chat/completions', { method: 'POST', body: JSON.stringify({ messages: user }) }), res as unknown as ServerResponse)
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(g.gw.busy, true)
  const full = await g.chat({ messages: user })
  assert.equal(full.status, 429)
  assert.equal(full.headers['retry-after'], '3')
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

test('sıra: yuva doluyken gelen istek bekler, yuva boşalınca sırayla çalışır; bekleyen ayrılırsa sıradan çıkar', async () => {
  const exits: Array<() => void> = []
  const g = gateway({ concurrency: 1, script: (_c, out, _e, exit) => { exits.push(() => { out.write(claudeLines([], 'tamam')); exit(0) }) } })
  const r1 = new FakeRes(), r2 = new FakeRes(), r3 = new FakeRes()
  const body = JSON.stringify({ messages: user })
  const p1 = g.gw.handle(request('/v1/chat/completions', { method: 'POST', body }), r1 as unknown as ServerResponse)
  await new Promise((r) => setTimeout(r, 10))
  const p2 = g.gw.handle(request('/v1/chat/completions', { method: 'POST', body }), r2 as unknown as ServerResponse)
  const p3 = g.gw.handle(request('/v1/chat/completions', { method: 'POST', body }), r3 as unknown as ServerResponse)
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(g.gw.queued, 2)
  assert.equal(g.calls.length, 1)
  r3.destroy() // üçüncü beklerken ayrıldı
  await p3
  assert.equal(g.gw.queued, 1)
  exits.shift()!()
  await p1
  assert.equal(r1.status, 200)
  await new Promise((r) => setTimeout(r, 10))
  assert.equal(g.calls.length, 2)
  exits.shift()!()
  await p2
  assert.equal(r2.status, 200)
  assert.equal(g.calls.length, 2)
  assert.equal(g.gw.busy, false)
})

test('jsonContentStream: content alanı parça parça çözülür; araç çağrısı ve düz metin akmaz', () => {
  const run = (parts: string[]) => { let out = ''; const f = jsonContentStream((s) => { out += s }); for (const p of parts) f(p); return out }
  assert.equal(run(['``', '`json\n{"con', 'tent": "Mer', 'ha\\nba \\u00e7', 'ay \\"x\\""}\n```']), 'Merha\nba çay "x"')
  assert.equal(run(['{"tool_calls":[{"name":"a","arguments":{"content":"x"}}]}']), '')
  assert.equal(run(['Düz metin yanıt']), '')
  assert.equal(run(['{"content":"a\\', 'tb"}']), 'a\tb')
})

test('akış + araçlar: Claude JSON content akar, son parça tekrar etmez', async () => {
  const reply = JSON.stringify({ content: 'Merhaba dünya' })
  const g = gateway({ script: (_c, out, _e, exit) => { out.write(claudeLines([reply.slice(0, 15), reply.slice(15)], reply)); exit(0) } })
  const tools = [{ type: 'function', function: { name: 'oku', description: 'd', parameters: { type: 'object', properties: {} } } }]
  const r = await g.chat({ messages: user, tools, stream: true })
  const text = r.events().filter((e) => e.startsWith('data: {')).map((e) => JSON.parse(e.slice(6)).choices[0]?.delta.content ?? '').join('')
  assert.equal(text, 'Merhaba dünya')
  assert.ok(r.events().filter((e) => e.includes('"content":"')).length >= 2)
})

test('kullanım: Claude usage alanı önbellekli girişle toplanır; Codex toplamı stderr\'den', () => {
  assert.deepEqual(claudeUsage({ input_tokens: 10, cache_creation_input_tokens: 200, cache_read_input_tokens: 3000, output_tokens: 50 }), { prompt: 3210, completion: 50 })
  assert.equal(claudeUsage({}), null)
  assert.equal(claudeUsage('x'), null)
  assert.deepEqual(codexUsage('...\ntokens used\n12,345\n', 'a'.repeat(400), 'b'.repeat(40)), { prompt: 12_335, completion: 10 })
  assert.deepEqual(codexUsage('', 'a'.repeat(400), 'b'.repeat(40)), { prompt: 100, completion: 10 })
})

test('Claude usage CLI\'den gelirse yanıtta aynen döner', async () => {
  const g = gateway({ script: (_c, out, _e, exit) => {
    out.write(JSON.stringify({ type: 'result', result: 'tamam', is_error: false, usage: { input_tokens: 7, cache_read_input_tokens: 93, output_tokens: 4 } }) + '\n'); exit(0)
  } })
  const r = await g.chat({ messages: user })
  assert.deepEqual(r.json().usage, { prompt_tokens: 100, completion_tokens: 4, total_tokens: 104 })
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

const tools = [{ type: 'function', function: { name: 'read_file', description: 'Dosya okur', parameters: { type: 'object', properties: { path: { type: 'string' } } } } }]

test('araçlar: Claude ve ChatGPT istemle araç çağırır; araç sonucu sonraki turda gider', async () => {
  let reply = '```json\n{"tool_calls":[{"name":"read_file","arguments":{"path":"a.md"}}]}\n```'
  const g = gateway({ script: (c, out, _e, exit) => {
    if (c.cmd === 'codex') { if (c.args[0] === 'login') { out.write('Logged in using ChatGPT\n'); return exit(0) } out.write(reply); return exit(0) }
    out.write(claudeLines([reply], reply)); exit(0)
  } })
  const r = await g.chat({ model: 'claude-opus', messages: user, tools })
  assert.equal(r.status, 200)
  const choice = r.json().choices[0]
  assert.equal(choice.finish_reason, 'tool_calls')
  assert.equal(choice.message.tool_calls[0].function.name, 'read_file')
  assert.deepEqual(JSON.parse(choice.message.tool_calls[0].function.arguments), { path: 'a.md' })
  assert.match(g.calls[0]!.stdin, /Available tools/)
  assert.ok(g.calls[0]!.args.includes('--tools'))

  reply = '{"content":"Bitti"}'
  const next = [...user, { role: 'assistant', content: null, tool_calls: choice.message.tool_calls }, { role: 'tool', tool_call_id: choice.message.tool_calls[0].id, content: '# a' }]
  const r2 = await g.chat({ model: 'chatgpt', messages: next, tools, tool_choice: 'auto' })
  assert.equal(r2.status, 200)
  assert.equal(r2.json().choices[0].message.content, 'Bitti')
  assert.equal(r2.json().choices[0].finish_reason, 'stop')
  assert.match(g.calls.at(-1)!.stdin, /"role":"tool"/)

  const s = await g.chat({ model: 'claude-haiku', messages: user, tools, stream: true })
  const chunks = s.events().slice(0, -1).map((e) => JSON.parse(e.slice(6))).filter((x) => x.choices.length)
  assert.equal(chunks[0].choices[0].delta.content, 'Bitti')
  assert.equal(chunks.at(-1).choices[0].finish_reason, 'stop')
})

test('araçlar: yerel modele olduğu gibi iletilir; tool_choice none araçları kaldırır', async () => {
  const g = gateway({ http: (url, init) => localServers(url) ?? Response.json({ choices: [{ message: { role: 'assistant', content: null, tool_calls: [] } }], seen: JSON.parse(String(init.body)) }) })
  await g.chat({ model: 'ollama/qwen:8b', messages: user, tools, max_tokens: 64 })
  assert.deepEqual(JSON.parse(String(g.seen.at(-1)!.init.body)).tools, tools)
  assert.equal(JSON.parse(String(g.seen.at(-1)!.init.body)).max_tokens, 64)
  await g.chat({ model: 'ollama/qwen:8b', messages: user, tools, tool_choice: 'none' })
  assert.equal(JSON.parse(String(g.seen.at(-1)!.init.body)).tools, undefined)
})

test('araç yanıtı ayrıştırma: düz metin, gömülü JSON, bozuk JSON', () => {
  assert.deepEqual(parseToolReply('Merhaba'), { content: 'Merhaba', toolCalls: [] })
  assert.equal(parseToolReply('Tamam: {"tool_calls":[{"name":"x","arguments":"{}"}]}').toolCalls[0]!.function.arguments, '{}')
  assert.equal(parseToolReply('{"tool_calls": [').content, '{"tool_calls": [')
  const x = parseToolReply('Skill yüklüyorum.\n<invoke name="load_skill">\n<parameter name="name">photography-prompt</parameter>\n<parameter name="limit">3</parameter>\n</invoke>')
  assert.equal(x.toolCalls[0]!.function.name, 'load_skill')
  assert.deepEqual(JSON.parse(x.toolCalls[0]!.function.arguments), { name: 'photography-prompt', limit: 3 })
  assert.equal(x.content, 'Skill yüklüyorum.')
})

const PNG_RGBA = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0])
const PNG_RGB = Buffer.from(PNG_RGBA.map((b, i) => (i === 25 ? 2 : b)))

test('görsel isteği: kurallar (saydam PNG, arka planlı JPEG) ve geçersiz alanlar', () => {
  assert.deepEqual(validateImage(JSON.stringify({ prompt: 'kahve' })), { model: 'chatgpt', prompt: 'kahve', background: 'opaque', format: 'jpeg', size: 'auto' })
  assert.equal(validateImage(JSON.stringify({ prompt: 'logo', background: 'transparent' })).format, 'png')
  for (const b of [{ prompt: 'x', background: 'transparent', output_format: 'jpeg' }, { prompt: '' }, { prompt: 'x', n: 2 }, { prompt: 'x', model: 'claude-opus' }, { prompt: 'x', size: '10x10' }, { prompt: 'x', quality: 'high' }]) {
    assert.throws(() => validateImage(JSON.stringify(b)), JSON.stringify(b))
  }
  assert.equal(pngHasAlpha(PNG_RGBA), true)
  assert.equal(pngHasAlpha(PNG_RGB), false)
})

test('görsel: ChatGPT hesabıyla Codex üretir; dosya okunur, silinir; JPEG için sips çağrılır', async () => {
  const home = mkdtempSync(join(tmpdir(), 'gw-home-'))
  const made: string[] = []
  const g = gateway({
    env: { PATH: '/usr/bin', HOME: home, OPENAI_API_KEY: 'gizli' },
    script: (c, out, _e, exit) => {
      if (c.cmd === 'codex' && c.args[0] === 'login') { out.write('Logged in using ChatGPT\n'); return exit(0) }
      if (c.cmd === 'codex') {
        const dir = join(home, '.codex', 'generated_images', 'th-1')
        mkdirSync(dir, { recursive: true })
        writeFileSync(join(dir, 'exec-1.png'), c.stdin.includes('transparent') ? PNG_RGBA : PNG_RGB)
        made.push(dir)
        out.write(JSON.stringify({ type: 'thread.started', thread_id: 'th-1' }) + '\n')
        out.write(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Oluşturuldu' } }) + '\n')
        return exit(0)
      }
      if (c.cmd === 'sips') { writeFileSync(c.args.at(-1)!, 'JPEGDATA'); return exit(0) }
      exit(1)
    },
  })
  const call = (body: object) => g.call('/v1/images/generations', { method: 'POST', body: JSON.stringify(body) })
  const r = await call({ prompt: 'Türk kahvesi' })
  assert.equal(r.status, 200, r.body)
  assert.equal(Buffer.from(r.json().data[0].b64_json, 'base64').toString(), 'JPEGDATA')
  assert.equal(r.json().output_format, 'jpeg')
  assert.equal(existsSync(made[0]!), false)
  const codex = g.calls.find((c) => c.cmd === 'codex' && c.args[0] === 'exec')!
  assert.match(codex.stdin, /Türk kahvesi/)
  assert.equal(codex.env.OPENAI_API_KEY, undefined)
  assert.ok(!codex.args.includes('image_generation'))

  const t = await call({ prompt: 'logo', background: 'transparent' })
  assert.equal(t.status, 200)
  assert.equal(t.json().output_format, 'png')
  assert.equal(t.json().warning, undefined)
  assert.ok(Buffer.from(t.json().data[0].b64_json, 'base64').equals(PNG_RGBA))
  assert.equal(g.calls.filter((c) => c.cmd === 'sips').length, 1)
})

test('görsel: dosya yoksa 502 ve modelin sözü; OpenAI anahtarsız 503', async () => {
  const home = mkdtempSync(join(tmpdir(), 'gw-home-'))
  const g = gateway({
    env: { PATH: '/usr/bin', HOME: home },
    script: (c, out, _e, exit) => {
      if (c.args[0] === 'login') { out.write('Logged in using ChatGPT\n'); return exit(0) }
      out.write(JSON.stringify({ type: 'thread.started', thread_id: 'th-2' }) + '\n')
      out.write(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Bu isteği karşılayamam.' } }) + '\n')
      exit(0)
    },
  })
  const r = await g.call('/v1/images/generations', { method: 'POST', body: JSON.stringify({ prompt: 'x' }) })
  assert.equal(r.status, 502)
  assert.match(r.json().error.message, /karşılayamam/)
  const o = await g.call('/v1/images/generations', { method: 'POST', body: JSON.stringify({ prompt: 'x', model: 'openai/gpt-image-2' }) })
  assert.equal(o.status, 503)
})

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'
const withImage = [{ role: 'user', content: [{ type: 'text', text: 'Bu ne renk?' }, { type: 'image_url', image_url: { url: `data:image/png;base64,${PNG}` } }] }]

test('görsel: Claude stream-json ile metin + görsel bloğu alır; konuşma metninde yer tutucu kalır', async () => {
  const g = gateway({ script: (_c, out, _e, exit) => { out.write(claudeLines([], 'Kırmızı')); exit(0) } })
  const r = await g.chat({ model: 'claude-haiku', messages: withImage })
  assert.equal(r.status, 200)
  assert.equal(r.json().choices[0].message.content, 'Kırmızı')
  const c = g.calls[0]!
  assert.equal(c.args[c.args.indexOf('--input-format') + 1], 'stream-json')
  const line = JSON.parse(c.stdin.trim()) as { type: string; message: { content: Array<Record<string, any>> } }
  assert.equal(line.type, 'user')
  const [text, , image] = line.message.content
  assert.ok(text!.text.includes('Bu ne renk?') && text!.text.includes('[görsel 1 ekte]'))
  assert.doesNotMatch(text!.text, /base64/)
  assert.deepEqual(image!.source, { type: 'base64', media_type: 'image/png', data: PNG })
  // Görselsiz istek eskisi gibi düz metin.
  await g.chat({ model: 'claude-haiku', messages: user })
  assert.equal(g.calls[1]!.args.includes('--input-format'), false)
})

test('görsel: ChatGPT --image dosyasıyla alır, dosya iş bitince silinir', async () => {
  let seenFile = ''
  let bytes = 0
  const g = gateway({ script: (c, out, _e, exit) => {
    if (c.args[0] === 'login') { out.write('Logged in using ChatGPT\n'); return exit(0) }
    seenFile = c.args[c.args.indexOf('--image') + 1]!
    bytes = existsSync(seenFile) ? readFileSync(seenFile).length : 0
    out.write('Kırmızı\n'); exit(0)
  } })
  const r = await g.chat({ model: 'chatgpt', messages: withImage })
  assert.equal(r.status, 200)
  const exec = g.calls.find((c) => c.args[0] === 'exec')!
  assert.ok(exec.args.indexOf('-') < exec.args.indexOf('--image'))
  assert.match(seenFile, /gorsel-1\.png$/)
  assert.equal(bytes, Buffer.from(PNG, 'base64').length)
  assert.equal(existsSync(seenFile), false)
  assert.match(exec.stdin, /\[görsel 1 ekte\]/)
})

test('görsel doğrulaması: yalnız data: adresi ve izinli türler; splitImages sırayı korur', async () => {
  const g = gateway()
  for (const url of ['https://ornek.test/a.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,***']) {
    assert.equal((await g.chat({ messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url } }] }] })).status, 400, url)
  }
  assert.equal((await g.chat({ messages: [{ role: 'system', content: [{ type: 'text', text: 'x' }] }] })).status, 400)
  const s = splitImages(withImage as never)
  assert.equal(s.images.length, 1)
  assert.equal(s.messages[0]!.content, 'Bu ne renk?\n[görsel 1 ekte]')
})

test('araç yanıtı ayrıştırma: canlıda görülen artıklar sohbete ve çağrılara sızmaz', () => {
  const inv = (name: string, args = '') => `<invoke name="${name}">\n${args}</invoke>`
  const cmd = '<parameter name="command">ls</parameter>\n'
  const calls = (t: string) => parseToolReply(t).toolCalls.map((c) => [c.function.name, c.function.arguments])
  // Kapanış etiketi ve ardından gelen not atılır.
  const a = parseToolReply(`\n${inv('run_command', cmd)}\n</tool_calls>\n\nNot valid format; correcting:\n\ní`)
  assert.equal(a.content, null)
  assert.equal(a.toolCalls.length, 1)
  // Aynı çağrının yinelenmesi ve boş ikizi çalışmaz; farklı girdili çağrılar kalır.
  assert.deepEqual(calls(`${inv('generate_image', '<parameter name="path">a.jpg</parameter>')}\n</tool_calls>\nWait.\n${inv('generate_image')}`), [['generate_image', '{"path":"a.jpg"}']])
  assert.equal(calls(`${inv('run_command', cmd)}${inv('run_command', cmd)}`).length, 1)
  assert.equal(calls(`${inv('run_command', cmd)}${inv('run_command', cmd.replace('ls', 'pwd'))}`).length, 2)
  // Parametresiz tek çağrı geçerlidir.
  assert.deepEqual(calls(inv('list_files')), [['list_files', '{}']])
  // Sonda JSON ile düzeltilen çağrı geçerli olandır.
  assert.deepEqual(calls(`${inv('run_command', '<parameter name="command">{a}</parameter>')}\n</tool_calls>\nNot valid; correcting.\n{"tool_calls":[{"name":"run_command","arguments":{"command":"{b}"}}]}`), [['run_command', '{"command":"{b}"}']])
  // Çağrıyla gelen tek sözcük artıktır; gerçek ara mesaj kalır.
  assert.equal(parseToolReply('{"content":"_end","tool_calls":[{"name":"x","arguments":{}}]}').content, null)
  assert.equal(parseToolReply(`callsplaceholder ${inv('x')}`).content, null)
  assert.equal(parseToolReply('{"content":"Logoyu arıyorum.","tool_calls":[{"name":"x","arguments":{}}]}').content, 'Logoyu arıyorum.')
  // Çağrısız yanıtta yalnız uçlardaki etiket silinir; ortadaki örneğe ve kısa yanıta dokunulmaz.
  assert.equal(parseToolReply('Rapor hazır.\n</invoke>\n</tool_calls>').content, 'Rapor hazır.')
  assert.equal(parseToolReply('Etiket `</tool_calls>` ile kapanır.').content, 'Etiket `</tool_calls>` ile kapanır.')
  assert.equal(parseToolReply('{"content":"Tamam"}').content, 'Tamam')
})

test('jsonContentStream: tek sözcük bekletilir, metin gelince baştan akar', () => {
  const run = (parts: string[]) => { const out: string[] = []; const f = jsonContentStream((s) => { out.push(s) }); for (const p of parts) f(p); return out }
  assert.deepEqual(run(['{"content":"_e', 'nd","tool_calls":[]}']), [])
  assert.deepEqual(run(['{"content":"Mer', 'haba dün', 'ya"}']), ['Merhaba dün', 'ya'])
})
