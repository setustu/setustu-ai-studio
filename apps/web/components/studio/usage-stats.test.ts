import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Job } from '@setustu/shared'
import { compact, summarize } from './usage-stats.ts'

const job = (o: Partial<Job>): Job => ({
  id: crypto.randomUUID(), task: 't', title: null, tier: 'd', model: null, mode: 'work', projectId: null, workspaceId: null, ownerId: null, department: null, permission: 'auto', status: 'done',
  createdAt: new Date(2026, 11, 15, 10).toISOString(), usage: { promptTokens: 100, completionTokens: 20, costUsd: null }, ...o,
})

test('kullanım özeti iş, token, oran ve günleri sayar', () => {
  const s = summarize([
    job({}),
    job({ mode: 'chat', tier: 'e', projectId: 'p1', status: 'failed' }),
    job({ status: 'needs_approval', createdAt: new Date(2026, 11, 14, 9).toISOString() }),
    job({ createdAt: new Date(2026, 10, 1).toISOString() }), // pencere dışında
  ], new Date(2026, 11, 15, 18), 7)
  assert.equal(s.jobs, 4)
  assert.equal(s.chat, 1)
  assert.equal(s.tokens, 480)
  assert.equal(s.successRate, 2 / 3)
  assert.equal(s.waiting, 1)
  assert.equal(s.days.length, 7)
  assert.deepEqual(s.days.at(-1), { date: '2026-12-15', chat: 1, work: 1 })
  assert.deepEqual(s.days.at(-2), { date: '2026-12-14', chat: 0, work: 1 })
  assert.deepEqual(s.byTier.e, { jobs: 1, tokens: 120 })
  assert.deepEqual(s.byProject.get('p1'), { jobs: 1, tokens: 120 })
})

test('sayılar kısaltılır', () => {
  assert.equal(compact(950), '950')
  assert.equal(compact(12_340), '12,3 B')
  assert.equal(compact(4_500_000), '4,5 Mn')
})
