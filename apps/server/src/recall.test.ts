import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { JobEvent } from '@setustu/shared'
import { chunksOf, recallBlock, SearchIndex, terms } from './recall.ts'

const job = (id: string, task: string) => ({ id, task, createdAt: '2026-12-15T10:00:00.000Z' })
const ev = (pairs: [string, string][]): JobEvent[] => pairs.flatMap(([u, a]) => [
  { type: 'user_message', content: u, at: '2026-12-15T10:00:00.000Z' } as JobEvent,
  { type: 'message', role: 'assistant', content: a } as JobEvent,
])

test('Türkçe ekler kaba kökle eşleşir, dolgu kelimeleri atılır', () => {
  assert.deepEqual(terms('Hangi takımı tutuyordum?'), ['takım', 'tutuy'])
  assert.deepEqual(terms('Fenerbahçe\'yi tutuyorum, takımım'), ['fener', 'tutuy', 'takım'])
})

test('geçmiş konuşmadan ilgili parça bulunur, ilgisizler gelmez', () => {
  const idx = SearchIndex.open()
  const put = (c: ReturnType<typeof chunksOf>) => idx.put(c[0]!.jobId, c)
  put(chunksOf(job('a', 'Tanışma'), ev([['Merhaba, adım Koray. Fenerbahçe\'yi tutuyorum, takımım çok önemli benim için.', 'Memnun oldum Koray!']]), null))
  put(chunksOf(job('b', 'Fırın kampanyası'), ev([['Kuzey Fırın için slogan öner', 'Yavaş mayalanır, çabuk sevilir.']]), null))
  put(chunksOf(job('c', 'Tarif'), ev([['Ekşi maya nasıl yapılır?', 'Un ve su ile başlanır.']]), 'Ekşi maya tarifi konuşuldu.'))
  const hits = idx.search('Hangi takımı tutuyordum?')
  assert.equal(hits[0]?.jobId, 'a')
  assert.equal(hits.length, 1)
  assert.deepEqual(idx.search('Bugün hava nasıl?'), [])
  assert.deepEqual(idx.search('Hangi takımı tutuyordum?', { exclude: 'a' }), [])
  assert.equal(idx.search('ekşi maya tarifi')[0]?.jobId, 'c')
  assert.equal(idx.search('Fırının sloganı neydi?')[0]?.jobId, 'b')
  assert.match(recallBlock(hits)!, /«Tanışma» \(15 Aralık 2026\)\nKullanıcı: Merhaba, adım Koray/)
  assert.equal(recallBlock([]), null)
})
