import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ModelClient, Sandbox } from '@setustu/agent'
import type { Registry } from '@setustu/skills'
import { createApp } from './app.ts'

const registry: Registry = {
  list: () => [{ name: 'demo', group: 'g', description: 'deneme', dir: '/nope' }],
  get: (n) => (n === 'demo' ? { name: 'demo', group: 'g', description: 'deneme', dir: '/nope' } : undefined),
  body: async () => '# demo',
}
const sandbox: Sandbox = { run: async () => ({ exitCode: 0, stdout: '', stderr: '' }) }

function model(steps: { name: string; args: object }[]): ModelClient {
  let i = 0
  return {
    async chat() {
      const s = steps[i++]
      return s
        ? { content: null, toolCalls: [{ id: String(i), name: s.name, arguments: JSON.stringify(s.args) }], promptTokens: 1, completionTokens: 1, costUsd: 0.01 }
        : { content: 'Rapor', toolCalls: [], promptTokens: 1, completionTokens: 1, costUsd: 0.01 }
    },
  }
}

async function setup(m: ModelClient) {
  return createApp({ registry, model: m, sandbox, jobsDir: await mkdtemp(join(tmpdir(), 'jobs-')), allowedOrigins: ['http://localhost:3000'] })
}

const until = async (f: () => boolean) => { for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 5)) }

test('skill listesi döner', async () => {
  const { app } = await setup(model([]))
  const res = await app.request('/api/skills')
  assert.equal(res.status, 200)
  assert.equal(((await res.json()) as { name: string }[])[0]?.name, 'demo')
})

test('geçersiz iş isteği 400', async () => {
  const { app } = await setup(model([]))
  const res = await app.request('/api/jobs', { method: 'POST', body: JSON.stringify({ task: '' }) })
  assert.equal(res.status, 400)
})

test('iş onay kapısında durur, onaydan sonra biter', async () => {
  const { app, store } = await setup(model([{ name: 'request_approval', args: { action: 'yayınla', reason: 'r' } }]))
  const res = await app.request('/api/jobs', { method: 'POST', body: JSON.stringify({ task: 'x', tier: 'e' }) })
  assert.equal(res.status, 201)
  const { id } = (await res.json()) as { id: string }
  await until(() => store.get(id)?.status === 'needs_approval')
  assert.equal(store.get(id)?.status, 'needs_approval')

  const events = store.subscribe(id, () => {})!
  const approval = events.past.find((e) => e.type === 'approval')
  assert.ok(approval && approval.type === 'approval')
  const ok = await app.request(`/api/approvals/${approval.request.id}`, { method: 'POST', body: JSON.stringify({ approved: true }) })
  assert.equal(ok.status, 200)
  await until(() => store.get(id)?.status === 'done')
  assert.equal(store.get(id)?.status, 'done')
  assert.ok((store.get(id)?.usage.costUsd ?? 0) > 0)
})

test('SSE geçmiş olayları ve bitişi gönderir', async () => {
  const { app, store } = await setup(model([]))
  const res = await app.request('/api/jobs', { method: 'POST', body: JSON.stringify({ task: 'x' }) })
  const { id } = (await res.json()) as { id: string }
  await until(() => store.get(id)?.status === 'done')
  const text = await (await app.request(`/api/jobs/${id}/events`)).text()
  assert.match(text, /event: usage/)
  assert.match(text, /"status":"done"/)
})
