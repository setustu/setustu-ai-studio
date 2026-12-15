import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, appendFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Job } from '@setustu/shared'
import { filePersistence } from './file-persistence.ts'

const job = (id: string, status: Job['status'], createdAt: string): Job => ({
  id, task: 'görev', tier: 'd', mode: 'chat', permission: 'ask', projectId: null, status, createdAt,
  usage: { promptTokens: 0, completionTokens: 0, costUsd: 0 },
} as Job)

test('dosya kalıcılığı: iş, olaylar ve geçmiş yeniden açılışta geri gelir; yarım iş başarısız sayılır', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'state-'))
  const a = '11111111-1111-4111-8111-111111111111'
  const b = '22222222-2222-4222-8222-222222222222'
  const p1 = await filePersistence(dir)
  await p1.saveJob(job(a, 'done', '2026-12-15T10:00:00.000Z'))
  await p1.saveJob(job(b, 'running', '2026-12-16T10:00:00.000Z'))
  await p1.appendEvent(a, 0, { type: 'user_message', content: 'selam', at: '2026-12-15T10:00:00.000Z' })
  await p1.appendEvent(a, 1, { type: 'message', role: 'assistant', content: 'merhaba' })
  await appendFile(join(dir, a, 'events.jsonl'), '{"type":"mess') // çökme anında yarım satır
  await p1.saveHistory(a, [{ role: 'user', content: 'selam' }])

  const p2 = await filePersistence(dir)
  assert.equal(await p2.failInterrupted(), 1)
  assert.deepEqual((await p2.listJobs(10)).map((j) => [j.id, j.status]), [[b, 'failed'], [a, 'done']])
  assert.deepEqual((await p2.loadEvents(a)).map((e) => e.type), ['user_message', 'message'])
  assert.deepEqual(await p2.loadHistory(a), [{ role: 'user', content: 'selam' }])
  assert.equal((await p2.loadEvents(b)).at(-1)?.type, 'status')
  assert.equal(await p2.loadJob('../etc'), undefined)
})
