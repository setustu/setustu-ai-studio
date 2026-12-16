import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defaultShell, Terminals, type PtyLike, type SpawnPty } from './terminals.ts'

test('terminal: veri tamponlanır, yazma/boyut iletilir, kapanış bildirilir', () => {
  let onData: (d: string) => void = () => {}
  let onExit: (e: { exitCode: number }) => void = () => {}
  const writes: string[] = []
  const sizes: number[][] = []
  let spawned: { file: string; cwd: string } | undefined
  const fake: SpawnPty = (file, _a, o) => {
    spawned = { file, cwd: o.cwd }
    const p: PtyLike = { onData: (cb) => { onData = cb }, onExit: (cb) => { onExit = cb }, write: (d) => writes.push(d), resize: (c, r) => sizes.push([c, r]), kill: () => {} }
    return p
  }
  const got: string[] = []
  const exits: number[] = []
  const t = new Terminals(fake, { data: (_id, c) => got.push(c), exit: (_id, c) => exits.push(c) }, 'darwin')
  const s = t.create({ cwd: '/proje', workspaceId: 'w1', cols: 100, rows: 30 })
  assert.equal(spawned?.cwd, '/proje')
  onData('merhaba ')
  onData('dünya')
  assert.equal(t.list()[0]!.buffer, 'merhaba dünya')
  t.write(s.id, 'ls\r')
  t.resize(s.id, 120, 40)
  assert.deepEqual(writes, ['ls\r'])
  assert.deepEqual(sizes, [[120, 40]])
  onExit({ exitCode: 0 })
  assert.equal(t.list()[0]!.alive, false)
  t.write(s.id, 'yazılmaz')
  assert.deepEqual(writes, ['ls\r'])
  t.close(s.id)
  assert.equal(t.list().length, 0)
  assert.deepEqual(exits, [0])
})

test('kabuk seçimi: Windows PowerShell, diğerleri giriş kabuğu', () => {
  assert.equal(defaultShell('win32', {}).file, 'powershell.exe')
  assert.deepEqual(defaultShell('darwin', { SHELL: '/bin/bash' }), { file: '/bin/bash', args: ['-l'] })
})

test('gerçek pty: komut çalışır ve çıktı gelir', { skip: process.platform === 'win32' }, async (t) => {
  const pty = createRequire(import.meta.url)('@lydell/node-pty') as { spawn: SpawnPty }
  const cwd = await mkdtemp(join(tmpdir(), 'pty-'))
  // Bazı kum havuzları sözde terminal açmaya izin vermez; orada bu test anlamsız.
  try { pty.spawn('/bin/sh', ['-c', 'true'], { name: 'xterm', cols: 80, rows: 24, cwd, env: {} }).kill() } catch { t.skip('sözde terminal açılamıyor (kum havuzu)'); return }
  let out = ''
  const done = new Promise<number>((resolve) => {
    const t = new Terminals((f, _a, o) => pty.spawn(f, ['-c', 'echo SETUSTU_$((40+2)); pwd'], o), { data: (_id, c) => { out += c }, exit: (_id, c) => resolve(c) })
    t.create({ cwd })
  })
  assert.equal(await done, 0)
  assert.match(out, /SETUSTU_42/)
  assert.match(out, /pty-/)
})
