import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Registry } from '@setustu/skills'
import { createApp } from './app.ts'
import { upscaleTool } from './upscale-tool.ts'
import { LocalWorkspaces, type WorkCall } from './workspaces.ts'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])
const BIG = new Uint8Array([...PNG, 5, 6])
const w1 = { id: 'w1', name: 'site', path: '/Users/k/site' }

async function setup(o: { upscale?: boolean; workspace?: string; on?: (ws: LocalWorkspaces, c: WorkCall) => void } = {}) {
  const ws = new LocalWorkspaces()
  ws.register({ device: 'mac1', deviceName: 'iMac', platform: 'darwin', workspaces: [w1], upscale: o.upscale ?? true }, 'ali')
  const calls: WorkCall[] = []
  ws.subscribe('mac1', 'ali', (e) => { if (e.type === 'call') { calls.push(e); setImmediate(() => o.on?.(ws, e)) } })
  const jobDir = await mkdtemp(join(tmpdir(), 'is-'))
  await writeFile(join(jobDir, 'post.png'), PNG)
  const tool = (owner = 'ali') => upscaleTool({ ws, owner, jobDir, ...(o.workspace ? { workspace: o.workspace } : {}) })
  return { ws, calls, jobDir, tool }
}

test('iş görseli yalnız sahibinin cihazıyla paylaşılır, sonuç yeni dosyaya yazılır', async () => {
  const s = await setup({
    on: (ws, c) => {
      assert.deepEqual(ws.fileFor(c.id, 'mac1', 'ali')?.length, PNG.length)
      assert.equal(ws.fileFor(c.id, 'mac1', 'veli'), null)
      assert.equal(ws.fileFor(c.id, 'baska', 'ali'), null)
      assert.equal(ws.putFile(c.id, 'mac1', 'veli', BIG), false)
      ws.putFile(c.id, 'mac1', 'ali', BIG)
      ws.answer(c.id, 'mac1', 'ali', { ok: true, result: 'tamam' })
      assert.equal(ws.fileFor(c.id, 'mac1', 'ali'), null)
    },
  })
  assert.match(String(await s.tool().run({ reason: 'baskı için', path: 'post.png', scale: 2 })), /2 kat büyütüldü: post-2x\.png/)
  assert.deepEqual(new Uint8Array(await readFile(join(s.jobDir, 'post-2x.png'))), BIG)
  assert.deepEqual(new Uint8Array(await readFile(join(s.jobDir, 'post.png'))), PNG)
  assert.deepEqual(s.calls.map((c) => [c.op, c.workspace, c.input]), [['upscale', '', { scale: 2, style: 'fotograf' }]])
  await assert.rejects(s.tool('veli').run({ reason: 'baskı için', path: 'post.png' }), /masaüstü uygulaması açık olmalı/)
})

test('geçersiz girdi cihaza gitmez; Upscayl yoksa ve görsel gelmezse açık hata verir', async () => {
  const s = await setup()
  await assert.rejects(s.tool().run({ reason: 'baskı için', path: 'a.pdf' }), /bitmeli/)
  await assert.rejects(s.tool().run({ reason: 'baskı için', path: 'post.png', scale: 8 }), /scale/)
  await assert.rejects(s.tool().run({ reason: 'baskı için', path: 'post.png', output: './post.png' }), /farklı/)
  await assert.rejects(s.tool().run({ reason: 'baskı için', path: 'post.png', output: 'x.jpg' }), /bitmeli/)
  await assert.rejects(s.tool().run({ reason: 'baskı için', path: 'yok.png' }), /bulunamadı/)
  await assert.rejects(s.tool().run({ path: 'post.png' }), /reason gerekli/)
  assert.equal(s.calls.length, 0)
  await assert.rejects((await setup({ upscale: false })).tool().run({ reason: 'baskı için', path: 'post.png' }), /Upscayl kurulu olmalı/)
  const empty = await setup({ on: (ws, c) => ws.answer(c.id, 'mac1', 'ali', { ok: true, result: 'tamam' }) })
  await assert.rejects(empty.tool().run({ reason: 'baskı için', path: 'post.png' }), /yollamadı/)
})

test('yerel klasördeki görsel sunucuya gelmez', async () => {
  const s = await setup({
    workspace: 'w1',
    on: (ws, c) => { assert.equal(ws.fileFor(c.id, 'mac1', 'ali'), null); ws.answer(c.id, 'mac1', 'ali', { ok: true, result: 'Görsel 4 kat büyütüldü: img/a-4x.jpg' }) },
  })
  assert.match(String(await s.tool().run({ reason: 'baskı için', path: 'img/a.jpg' })), /img\/a-4x\.jpg/)
  assert.deepEqual(s.calls[0] && [s.calls[0].workspace, s.calls[0].input], ['w1', { scale: 4, style: 'fotograf', path: 'img/a.jpg', output: 'img/a-4x.jpg' }])
})

test('durdurulan iş cihazdaki büyütmeyi iptal eder', async () => {
  const s = await setup()
  const seen: string[] = []
  s.ws.subscribe('mac1', 'ali', (e) => seen.push(e.type))
  const ctl = new AbortController()
  const p = s.ws.upscale('ali', { scale: 4 }, { file: PNG, signal: ctl.signal })
  ctl.abort()
  await assert.rejects(p, /durduruldu/)
  assert.deepEqual(seen, ['call', 'cancel'])
})

test('aktarım uçları: yalnız bekleyen çağrı, yalnız bu makine, yalnız görsel', async () => {
  const s = await setup()
  // Giriş kapalıyken kullanıcı tek yerel kullanıcıdır.
  const local = new LocalWorkspaces()
  const registry = { list: () => [], get: () => undefined, body: async () => '' } as unknown as Registry
  const { app } = createApp({ registry, model: { chat: async () => { throw new Error('yok') } }, sandbox: { run: async () => ({ exitCode: 0, stdout: '', stderr: '' }) }, jobsDir: s.jobDir, allowedOrigins: [], workspaces: local })
  const env = { incoming: { socket: { remoteAddress: '127.0.0.1', remotePort: 5000, remoteFamily: 'IPv4' } } }
  const body = JSON.stringify({ device: 'mac1', workspaces: [w1], upscale: true })
  assert.equal((await app.request('/api/desktop/workspaces', { method: 'PUT', headers: { 'content-type': 'application/json' }, body }, env)).status, 200)
  const owner = local.ownerOf('w1')!
  let id = ''
  local.subscribe('mac1', owner, (e) => { if (e.type === 'call') id = e.id })
  const p = local.upscale(owner, { scale: 4 }, { file: PNG })
  const url = `/api/desktop/work/${id}/file?device=mac1`
  assert.equal((await app.request(url)).status, 403)
  assert.equal((await app.request('/api/desktop/work/yok/file?device=mac1', {}, env)).status, 404)
  assert.deepEqual(new Uint8Array(await (await app.request(url, {}, env)).arrayBuffer()), PNG)
  assert.equal((await app.request(url, { method: 'POST', body: '<svg></svg>' }, env)).status, 415)
  assert.equal((await app.request(url, { method: 'POST', body: BIG }, env)).status, 200)
  local.answer(id, 'mac1', owner, { ok: true, result: 'tamam' })
  assert.deepEqual((await p).bytes, BIG)
  assert.equal((await app.request(url, { method: 'POST', body: BIG }, env)).status, 404)
})
