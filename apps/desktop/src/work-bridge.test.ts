import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WorkBridge } from './work-bridge.ts'
import { WorkspaceStore } from './workspaces.ts'

test('köprü: alanları bildirir, akıştan gelen çağrıyı yürütür ve sonucu yollar', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'kopru-'))
  await writeFile(join(folder, 'README.md'), '# Merhaba')
  const store = await new WorkspaceStore(join(await mkdtemp(join(tmpdir(), 'ws-')), 'w.json')).load()
  const w = await store.add(folder, 'site')
  const posted: { url: string; body: unknown }[] = []
  let pushed: ((s: string) => void) | undefined
  let close: (() => void) | undefined
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    if (url.endsWith('/api/desktop/workspaces')) { posted.push({ url, body: JSON.parse(String(init!.body)) }); return new Response('{}') }
    if (url.includes('/api/desktop/work?')) {
      const body = new ReadableStream<Uint8Array>({ start(c) { const e = new TextEncoder(); pushed = (s) => c.enqueue(e.encode(s)); close = () => c.close() } })
      return new Response(body, { headers: { 'content-type': 'text/event-stream' } })
    }
    posted.push({ url, body: JSON.parse(String(init!.body)) })
    return new Response('{}')
  }) as typeof fetch
  const statuses: string[] = []
  const b = new WorkBridge({ api: 'https://s', fetch: fetchImpl, store, device: 'd1', deviceName: 'mac', platform: 'darwin', backupDir: () => folder, onStatus: (s) => statuses.push(s) })
  b.start()
  while (!pushed) await new Promise((r) => setTimeout(r, 5))
  assert.deepEqual((posted[0]!.body as { workspaces: unknown[] }).workspaces, [w])
  pushed(`event: message\ndata: ${JSON.stringify({ type: 'call', id: 'c1', workspace: w.id, op: 'read', input: { path: 'README.md' } })}\n\n`)
  pushed(`data: ${JSON.stringify({ type: 'call', id: 'c2', workspace: w.id, op: 'read', input: { path: '../dis' } })}\n\n`)
  while (posted.length < 3) await new Promise((r) => setTimeout(r, 5))
  const byId = Object.fromEntries(posted.slice(1).map((p) => [p.url.match(/work\/(\w+)/)![1], p.body]))
  assert.deepEqual(byId.c1, { ok: true, result: '# Merhaba' })
  assert.match((byId.c2 as { error: string }).error, /dışında/)
  assert.ok(statuses.includes('online'))
  b.stop(); close?.()
})
