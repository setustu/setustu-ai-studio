import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CreateJobRequest, JobEvent, createClient } from './index.ts'

test('iş isteği varsayılan katmanı d alır', () => {
  assert.equal(CreateJobRequest.parse({ task: 'x' }).tier, 'd')
})

test('boş görev reddedilir', () => {
  assert.equal(CreateJobRequest.safeParse({ task: '' }).success, false)
})

test('bilinmeyen olay türü reddedilir', () => {
  assert.equal(JobEvent.safeParse({ type: 'nope' }).success, false)
})

test('istemci yanıtı şemayla doğrular', async () => {
  const fake = (async () => new Response(JSON.stringify([{ name: 'a', group: 'g', description: 'd' }]))) as typeof fetch
  const skills = await createClient('http://x/', fake).skills()
  assert.equal(skills[0]?.name, 'a')
  const bad = (async () => new Response(JSON.stringify([{ name: 1 }]))) as typeof fetch
  await assert.rejects(createClient('http://x', bad).skills())
})
