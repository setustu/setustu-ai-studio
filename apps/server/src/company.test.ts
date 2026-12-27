import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from './app.ts'
import { CompanyStore } from './company.ts'
import { MemoryStore } from './memory.ts'

test('şirket bilgisi diskten geri gelir, kişiye özeldir; bozuk dosya sessizce boş sayılmaz', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'sirket-')), 'company.json')
  const s = await CompanyStore.load(file)
  await s.set('a', '12 müşterimiz var')
  const again = await CompanyStore.load(file)
  assert.deepEqual([again.get('a'), again.get('b')], ['12 müşterimiz var', ''])
  await again.set('a', '')
  assert.equal((await CompanyStore.load(file)).get('a'), '')
  await writeFile(file, '{bozuk')
  await assert.rejects(CompanyStore.load(file))
})

test('kaydedilen bilgi ekip liderinin sistem metnine girer', async () => {
  const seen: string[] = []
  const { app } = createApp({
    model: { chat: async ({ messages }: { messages: { content: unknown }[] }) => { seen.push(String(messages[0]!.content)); return { content: 'ok', toolCalls: [], promptTokens: 1, completionTokens: 1, costUsd: 0 } } },
    registry: { list: () => [], get: () => undefined, body: async () => '' }, allowedOrigins: [], memory: MemoryStore.memory(),
  } as unknown as Parameters<typeof createApp>[0])
  const send = (path: string, method: string, body: object) => app.request(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal((await send('/api/company', 'PUT', { text: 'x'.repeat(4_001) })).status, 400)
  assert.equal((await send('/api/company', 'PUT', { text: ' 12 müşterimiz var ' })).status, 200)
  assert.deepEqual(await (await app.request('/api/company')).json(), { text: '12 müşterimiz var' })
  await send('/api/messenger/chats/set', 'POST', { id: randomUUID(), text: 'Kaç müşterimiz var?' })
  for (let i = 0; i < 200 && !seen.length; i++) await new Promise((r) => setTimeout(r, 5))
  assert.match(seen[0]!, /Şirket bilgileri[\s\S]*12 müşterimiz var/)
})
