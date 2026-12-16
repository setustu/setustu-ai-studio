import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LocalWorkspaces, workspaceTools, type WorkEvent } from './workspaces.ts'

const reg = (ws: LocalWorkspaces) => ws.register({ device: 'mac1', deviceName: 'iMac', platform: 'darwin', workspaces: [{ id: 'w1', name: 'site', path: '/Users/k/site' }] }, 'ali')

test('kayıtlı alan listelenir; uygulama bağlı değilse çevrimdışı görünür ve çağrı açıklayıcı hata verir', async () => {
  const ws = new LocalWorkspaces()
  reg(ws)
  assert.deepEqual(ws.list('ali').map((w) => [w.id, w.online, w.deviceName]), [['w1', false, 'iMac']])
  await assert.rejects(ws.call('w1', 'read', { path: 'a' }), /masaüstü uygulaması açık değil/)
  await assert.rejects(ws.call('yok', 'read', {}), /bulunamadı/)
})

test('çağrı uygulamaya gider, yalnız aynı cihazın yanıtı kabul edilir', async () => {
  const ws = new LocalWorkspaces()
  reg(ws)
  const seen: WorkEvent[] = []
  ws.subscribe('mac1', 'ali', (e: WorkEvent) => seen.push(e))
  assert.equal(ws.get('w1', 'ali')?.online, true)
  const p = ws.call('w1', 'read', { path: 'README.md' })
  const call = seen[0]
  assert.ok(call && call.type === 'call' && call.op === 'read')
  assert.equal(ws.answer(call.id, 'baska-cihaz', 'ali', { ok: true, result: 'x' }), false)
  assert.equal(ws.answer(call.id, 'mac1', 'ali', { ok: true, result: '# Başlık' }), true)
  assert.equal(await p, '# Başlık')
})

test('uygulama hata döndürürse ya da bağlantı koparsa bekleyen çağrı düşer', async () => {
  const ws = new LocalWorkspaces()
  reg(ws)
  const seen: WorkEvent[] = []
  const off = ws.subscribe('mac1', 'ali', (e: WorkEvent) => seen.push(e))!
  const a = ws.call('w1', 'write', { path: '../x', content: '' })
  ws.answer(seen[0]!.id, 'mac1', 'ali', { ok: false, error: 'Klasör dışında yol' })
  await assert.rejects(a, /Klasör dışında/)
  const b = ws.call('w1', 'list', {})
  off()
  await assert.rejects(b, /bağlantı koptu/)
})

test('süre dolunca çağrı iptal edilir', async () => {
  const ws = new LocalWorkspaces()
  reg(ws)
  const seen: WorkEvent[] = []
  ws.subscribe('mac1', 'ali', (e: WorkEvent) => seen.push(e))
  await assert.rejects(ws.call('w1', 'exec', { command: 'sleep 99' }, 20), /süre doldu/)
  assert.equal(seen.at(-1)?.type, 'cancel')
})

test('run_command onay ister, sonucu biçimlendirir ve terminal olayı üretir', async () => {
  const ws = new LocalWorkspaces()
  reg(ws)
  ws.subscribe('mac1', 'ali', (e: WorkEvent) => { if (e.type === 'call') setImmediate(() => ws.answer(e.id, 'mac1', 'ali', { ok: true, result: { exitCode: 0, stdout: 'ok\n', stderr: '', ms: 5 } })) })
  const ran: string[] = []
  const tools = workspaceTools(ws, 'w1', { onCommand: (r) => ran.push(r.command) })
  const cmd = tools.find((t) => t.name === 'run_command')!
  assert.equal(cmd.needsApproval, true)
  assert.match(String(await cmd.run({ command: 'ls' })), /çıkış kodu: 0[\s\S]*ok/)
  assert.deepEqual(ran, ['ls'])
  const write = tools.find((t) => t.name === 'write_file')!
  ws.subscribe('mac1', 'ali', (e: WorkEvent) => { if (e.type === 'call' && e.op === 'write') assert.equal(e.input.content, '{\n  "a": 1\n}\n') })
  await write.run({ path: 'a.json', content: { a: 1 } })
})

test('cihaz ilk kaydedene aittir: başka kullanıcı alanı göremez, kaydı ezemez, dinleyemez, yanıtlayamaz', async () => {
  const ws = new LocalWorkspaces()
  reg(ws)
  assert.deepEqual(ws.list('veli'), [])
  assert.equal(ws.get('w1', 'veli'), undefined)
  assert.equal(ws.register({ device: 'mac1', deviceName: 'x', platform: 'x', workspaces: [] }, 'veli'), false)
  assert.equal(ws.list('ali').length, 1)
  assert.equal(ws.subscribe('mac1', 'veli', () => {}), null)
  const seen: WorkEvent[] = []
  ws.subscribe('mac1', 'ali', (e: WorkEvent) => seen.push(e))
  const p = ws.call('w1', 'read', { path: 'a' })
  assert.equal(ws.answer(seen[0]!.id, 'mac1', 'veli', { ok: true, result: 'sahte' }), false)
  ws.answer(seen[0]!.id, 'mac1', 'ali', { ok: true, result: 'gercek' })
  assert.equal(await p, 'gercek')
})
