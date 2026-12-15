import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { GatewayManager, gatewayPath, mask, type GatewayState } from './gateway-manager.ts'

const KEY = 'b'.repeat(64)

function fakeChild() {
  const c = new EventEmitter() as ChildProcess & EventEmitter
  const stdout = new PassThrough(), stderr = new PassThrough(), stdin = new PassThrough()
  let killed: string | null = null
  Object.assign(c, { stdout, stderr, stdin, kill(sig: string) { killed = sig; setImmediate(() => c.emit('exit', 0)); return true } })
  return { c, stdout, stderr, killed: () => killed }
}

function manager(o: { fetch?: typeof fetch } = {}) {
  const children: ReturnType<typeof fakeChild>[] = []
  const envs: NodeJS.ProcessEnv[] = []
  const states: GatewayState[] = []
  const m = new GatewayManager({
    entry: '/x/main.ts', port: 18317,
    spawn: (_cmd, _args, opts) => { const f = fakeChild(); children.push(f); envs.push(opts.env ?? {}); return f.c },
    readFile: () => `${KEY}\n`,
    fetch: o.fetch ?? (async () => Response.json({})),
    env: { PATH: '/usr/bin', OPENAI_API_KEY: 'ortamdan' }, home: '/Users/t', autostart: true,
    saveAutostart: () => {}, onChange: (s) => states.push(s), testTimeoutMs: 1000,
  })
  return { m, children, envs, states }
}

const tick = () => new Promise((r) => setImmediate(r))

test('hazır satırı parçalı gelse de okunur; anahtar maskelenir', async () => {
  const { m, children, envs } = manager()
  await m.start()
  assert.equal(m.state().status, 'starting')
  children[0]!.stdout.write('http://127.0.0.1:18317/v1 /tmp/setustu-')
  await tick()
  assert.equal(m.state().status, 'starting')
  children[0]!.stdout.write('gateway-501/local.key\n')
  await tick()
  const st = m.state()
  assert.equal(st.status, 'running')
  assert.equal(st.url, 'http://127.0.0.1:18317/v1')
  assert.equal(st.maskedKey, mask(KEY))
  assert.ok(!JSON.stringify(st).includes(KEY))
  assert.equal(m.secret(), KEY)
  // Ortamdaki API anahtarı Gateway'e geçmez; PATH genişler.
  assert.equal(envs[0]!.OPENAI_API_KEY, undefined)
  assert.equal(envs[0]!.SETUSTU_GATEWAY_PORT, '18317')
  assert.match(envs[0]!.PATH!, /^\/Users\/t\/\.local\/bin:\/opt\/homebrew\/bin/)
})

test('kapı doluysa nedeni gösterilir', async () => {
  const { m, children } = manager()
  await m.start()
  children[0]!.stderr.write('GATEWAY_ERROR port-in-use\n')
  await tick()
  children[0]!.c.emit('exit', 3)
  await tick()
  assert.equal(m.state().status, 'error')
  assert.match(m.state().message, /18317 kapısı kullanımda/)
})

test('durdurup hemen başlatınca önceki süreç kapanmadan yenisi açılmaz', async () => {
  const { m, children } = manager()
  await m.start()
  children[0]!.stdout.write(`http://127.0.0.1:18317/v1 /k\n`)
  await tick()
  const stopping = m.stop()
  const starting = m.start()
  assert.equal(children.length, 1)
  await stopping
  await starting
  assert.equal(children[0]!.killed(), 'SIGTERM')
  assert.equal(children.length, 2)
  assert.equal(m.state().status, 'starting')
})

test('API anahtarı yalnız servis dururken değişir ve başlatınca uygulanır', async () => {
  const { m, children, envs } = manager()
  assert.equal(m.setApiKey('sk-oturum'), true)
  await m.start()
  assert.equal(envs[0]!.OPENAI_API_KEY, 'sk-oturum')
  assert.equal(m.setApiKey('sk-yeni'), false)
  children[0]!.stdout.write('http://127.0.0.1:18317/v1 /k\n')
  await tick()
  assert.equal(m.state().apiKeySet, true)
})

test('bağlantı testi: başarı, sağlayıcı hatası ve meşgul ayrı raporlanır', async () => {
  let reply: Response = Response.json({ choices: [{ message: { content: 'OK' } }] })
  const { m, children } = manager({ fetch: (async () => reply) as typeof fetch })
  assert.equal((await m.runTest('chatgpt')).ok, false)
  await m.start()
  children[0]!.stdout.write('http://127.0.0.1:18317/v1 /k\n')
  await tick()
  const a = await m.runTest('chatgpt')
  assert.equal(a.ok, true)
  assert.equal(a.reply, 'OK')
  reply = Response.json({ error: { message: 'ChatGPT girişi gerekli' } }, { status: 502 })
  const b = await m.runTest('chatgpt')
  assert.equal(b.ok, false)
  assert.match(b.message, /Gateway çalışıyor ama sağlayıcı yanıt vermedi: ChatGPT girişi gerekli/)
  reply = Response.json({ error: { message: 'One request at a time' } }, { status: 429 })
  assert.match((await m.runTest('chatgpt')).message, /meşgul/)
})

test('PATH tekrarsız birleşir', () => {
  assert.equal(gatewayPath('/h', '/usr/bin:/x'), '/h/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/x')
})
