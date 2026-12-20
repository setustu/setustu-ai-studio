import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gatewayClient } from '@setustu/agent'
import { LocalWorkspaces, localModelFetch, workspaceTools, type WorkEvent } from './workspaces.ts'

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

test('yerel modeller: yalnız sahibine ve uygulama açıkken listelenir; istek köprüyle gider, yanıt akarak gelir', async () => {
  const ws = new LocalWorkspaces()
  ws.register({ device: 'mac1', deviceName: 'iMac', platform: 'darwin', workspaces: [], models: ['qwen3:8b'] }, 'ali')
  assert.deepEqual(ws.localModels('ali'), [])
  const seen: WorkEvent[] = []
  ws.subscribe('mac1', 'ali', (e) => seen.push(e))
  assert.deepEqual(ws.localModels('ali'), ['yerel/qwen3:8b'])
  assert.deepEqual(ws.localModels('veli'), [])

  const deltas: string[] = []
  const client = gatewayClient({ baseUrl: 'http://yerel.invalid/v1', apiKey: '', fetchImpl: localModelFetch(ws, 'ali') })
  const p = client.chat({ tier: 'd', model: 'yerel/qwen3:8b', messages: [{ role: 'user', content: 'selam' }], tools: [], onDelta: (t) => deltas.push(t) })
  await new Promise((r) => setTimeout(r, 0))
  const call = seen[0]
  assert.ok(call && call.type === 'call' && call.op === 'model')
  // Cihaza giden istekte önek düşer; başka cihaz parça yollayamaz.
  assert.equal(JSON.parse(String(call.input.body)).model, 'qwen3:8b')
  assert.equal(ws.chunk(call.id, 'baska', 'ali', 'x'), false)
  const sse = (t: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`
  assert.equal(ws.chunk(call.id, 'mac1', 'ali', sse('Mer')), true)
  ws.chunk(call.id, 'mac1', 'ali', sse('haba') + 'data: [DONE]\n\n')
  ws.answer(call.id, 'mac1', 'ali', { ok: true })
  const r = await p
  assert.equal(r.content, 'Merhaba')
  assert.deepEqual(deltas, ['Mer', 'haba'])
})

test('yerel model: başkasının modeli ya da kapalı uygulama açıklayıcı hata verir; uygulama hatası işe yansır', async () => {
  const ws = new LocalWorkspaces()
  ws.register({ device: 'mac1', deviceName: 'iMac', platform: 'darwin', workspaces: [], models: ['qwen3:8b'] }, 'ali')
  const chat = (owner: string) => gatewayClient({ baseUrl: 'http://y/v1', apiKey: '', fetchImpl: localModelFetch(ws, owner) })
    .chat({ tier: 'd', model: 'yerel/qwen3:8b', messages: [{ role: 'user', content: 'a' }], tools: [] })
  await assert.rejects(chat('ali'), /masaüstü uygulaması açık değil/)
  await assert.rejects(chat('veli'), /bulunamadı/)
  const seen: WorkEvent[] = []
  ws.subscribe('mac1', 'ali', (e) => seen.push(e))
  const p = chat('ali')
  await new Promise((r) => setTimeout(r, 0))
  ws.answer(seen[0]!.type === 'call' ? seen[0]!.id : '', 'mac1', 'ali', { ok: false, error: 'Ollama çalışmıyor' })
  await assert.rejects(p, /Ollama çalışmıyor/)
})
