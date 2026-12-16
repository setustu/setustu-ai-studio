import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { Accounts, parseClaude, parseCodex } from './accounts.ts'

type Script = (child: FakeChild, args: string[]) => void
class FakeChild extends EventEmitter {
  stdin = new PassThrough()
  stdout = new PassThrough()
  stderr = new PassThrough()
  exitCode: number | null = null
  killed = false
  kill() { this.killed = true; this.finish(143); return true }
  finish(code: number) { if (this.exitCode !== null) return; this.exitCode = code; setImmediate(() => this.emit('close', code)) }
}

function fake(scripts: Record<string, Script>) {
  const calls: string[] = []
  const spawn = (cmd: string, args: string[]) => {
    const key = `${cmd} ${args.join(' ')}`
    calls.push(key)
    const child = new FakeChild()
    const s = scripts[key]
    if (!s) throw new Error(`beklenmeyen komut: ${key}`)
    setImmediate(() => s(child, args))
    return child as unknown as ChildProcessWithoutNullStreams
  }
  return { spawn, calls }
}

test('çıktıdan bağlantı ve cihaz kodu ayrılır', () => {
  assert.equal(parseClaude('Opening…\nvisit:\nhttps://claude.ai/oauth/authorize?a=1&b=2\nPaste code here if prompted > ').url, 'https://claude.ai/oauth/authorize?a=1&b=2')
  const c = parseCodex('1. Open\n   \u001b[94mhttps://auth.openai.com/codex/device\u001b[0m\n2. Enter this one-time code \u001b[90m(expires)\u001b[0m\n   \u001b[94m5J4B-QVTZZ\u001b[0m')
  assert.deepEqual(c, { url: 'https://auth.openai.com/codex/device', userCode: '5J4B-QVTZZ' })
})

test('Claude girişi: bağlantı döner, kod CLI\'a yazılır, başarı bildirilir', async () => {
  let typed = ''
  const f = fake({
    'claude auth login': (ch) => {
      ch.stdout.write('If the browser didn\'t open, visit:\nhttps://claude.ai/oauth/authorize?x=1\nPaste code here if prompted > ')
      ch.stdin.on('data', (b: Buffer) => { typed += b.toString(); ch.stdout.write('Signing in…\nLogin successful.\n'); ch.finish(0) })
    },
  })
  const a = new Accounts({ spawn: f.spawn, env: { HOME: '/ev' } })
  const flow = await a.start('claude')
  assert.equal(flow.url, 'https://claude.ai/oauth/authorize?x=1')
  assert.equal(flow.needsCode, true)
  const done = await a.submitCode('  KOD#durum  ')
  assert.equal(typed, 'KOD#durum\n')
  assert.equal(done.state, 'done')
})

test('Claude yanlış kodu reddederse beklemeden hata döner', async () => {
  const f = fake({
    'claude auth login': (ch) => {
      ch.stdout.write('visit:\nhttps://claude.ai/oauth/authorize?x=1\n')
      ch.stdin.on('data', () => ch.stderr.write('OAuth error: invalid code\n'))
    },
  })
  const a = new Accounts({ spawn: f.spawn })
  await a.start('claude')
  const r = await a.submitCode('yanlis')
  assert.equal(r.state, 'failed')
  assert.match(r.message ?? '', /invalid code/)
  assert.equal(a.flow('claude'), null)
})

test('ChatGPT girişi: bağlantı ve kod döner, CLI bitince akış tamamlanır', async () => {
  let child: FakeChild | undefined
  const f = fake({
    'codex login --device-auth': (ch) => { child = ch; ch.stdout.write('https://auth.openai.com/codex/device\n   ABCD-12345\n') },
  })
  const a = new Accounts({ spawn: f.spawn })
  const flow = await a.start('chatgpt')
  assert.deepEqual([flow.url, flow.userCode, flow.needsCode], ['https://auth.openai.com/codex/device', 'ABCD-12345', false])
  child!.stdout.write('Successfully logged in\n')
  child!.finish(0)
  await new Promise((r) => setImmediate(r))
  await new Promise((r) => setImmediate(r))
  assert.equal(a.flow('chatgpt')?.state, 'done')
})

test('durum: CLI çıktısından bağlı mı okunur; araç yoksa bağlı değil', async () => {
  const f = fake({
    'claude auth status': (ch) => { ch.stdout.write('{"loggedIn":true,"authMethod":"claude.ai","loginExpiresAt":"2027-01-14T00:00:00.000Z"}'); ch.finish(0) },
    'codex login status': (ch) => { ch.stderr.write('Not logged in\n'); ch.finish(1) },
  })
  const a = new Accounts({ spawn: f.spawn })
  const [c, g] = await a.list()
  assert.deepEqual(c, { provider: 'claude', connected: true, method: 'claude.ai aboneliği', expiresAt: '2027-01-14T00:00:00.000Z' })
  assert.equal(g!.connected, false)
  const none = new Accounts({ spawn: () => { throw new Error('spawn ENOENT') } })
  assert.equal((await none.status('claude')).connected, false)
})

test('bağlantı gelmezse akış zaman aşımıyla başarısız olur ve süreç kapanır', async () => {
  let child: FakeChild | undefined
  const f = fake({ 'codex login --device-auth': (ch) => { child = ch } })
  const a = new Accounts({ spawn: f.spawn, startTimeoutMs: 20 })
  const flow = await a.start('chatgpt')
  assert.equal(flow.state, 'failed')
  assert.equal(child?.killed, true)
})
