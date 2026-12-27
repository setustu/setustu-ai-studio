// Gerçek Postgres ile çalışır; TEST_DATABASE_URL yoksa atlanır (scripts/test-db.sh geçici konteyner açar).
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import postgres from 'postgres'
import type { ModelClient, Sandbox } from '@setustu/agent'
import type { Registry } from '@setustu/skills'
import { createApp } from './app.ts'
import { migrate, pgPersistence } from './persistence.ts'

const url = process.env.TEST_DATABASE_URL
const skip = url ? false : 'TEST_DATABASE_URL tanımlı değil'
const sql = url ? postgres(url, { max: 4, onnotice: () => {} }) : undefined

before(async () => { if (sql) { await sql`drop table if exists approvals, job_events, jobs cascade`; await migrate(sql); await migrate(sql) } })
after(async () => { await sql?.end() })

const registry: Registry = {
  list: () => [{ name: 'demo', group: 'g', description: 'deneme', dir: '/nope' }],
  get: () => undefined,
  body: async () => '# demo',
}
const sandbox: Sandbox = { run: async () => ({ exitCode: 0, stdout: '', stderr: '' }) }
const approvalThenDone: () => ModelClient = () => {
  let i = 0
  return {
    async chat() {
      return i++ === 0
        ? { content: null, toolCalls: [{ id: '1', name: 'request_approval', arguments: '{"action":"yayınla","reason":"r"}' }], promptTokens: 3, completionTokens: 2, costUsd: 0.0125 }
        : { content: 'Rapor', toolCalls: [], promptTokens: 4, completionTokens: 1, costUsd: 0.0025 }
    },
  }
}
const until = async (f: () => Promise<boolean>) => { for (let i = 0; i < 400 && !(await f()); i++) await new Promise((r) => setTimeout(r, 5)) }

test('iş, olaylar ve onay Postgres\'e yazılır; yeni sunucu örneği okur', { skip }, async () => {
  const persistence = pgPersistence(sql!)
  const jobsDir = await mkdtemp(join(tmpdir(), 'jobs-'))
  const first = createApp({ registry, model: approvalThenDone(), sandbox, jobsDir, allowedOrigins: [], persistence })
  const res = await first.app.request('/api/jobs', { method: 'POST', body: JSON.stringify({ task: 'kalıcı', tier: 'e' }) })
  const { id } = (await res.json()) as { id: string }

  await until(async () => (await first.store.get(id))?.status === 'needs_approval')
  const sub = (await first.store.subscribe(id, () => {}))!
  const ask = sub.past.find((e) => e.type === 'approval')
  assert.ok(ask?.type === 'approval')
  await first.app.request(`/api/approvals/${ask.request.id}`, { method: 'POST', body: JSON.stringify({ approved: true }) })
  sub.unsubscribe()
  await until(async () => (await persistence.loadJob(id))?.status === 'done')

  // Aynı veritabanına bağlanan yeni bir sunucu örneği (yeniden başlatma).
  const second = createApp({ registry, model: approvalThenDone(), sandbox, jobsDir, allowedOrigins: [], persistence })
  const job = (await (await second.app.request(`/api/jobs/${id}`)).json()) as { status: string; usage: { costUsd: number; promptTokens: number } }
  assert.equal(job.status, 'done')
  assert.equal(job.usage.promptTokens, 7)
  assert.ok(Math.abs(job.usage.costUsd - 0.015) < 1e-9)

  const sse = await (await second.app.request(`/api/jobs/${id}/events`)).text()
  assert.match(sse, /event: approval/)
  assert.match(sse, /"status":"done"/)

  const [a] = await sql!`select approved, decided_at from approvals where job_id = ${id}`
  assert.equal(a?.approved, true)
  assert.ok(a?.decided_at instanceof Date)
  const [row] = await sql!<{ n: number }[]>`select count(*)::int as n from job_events where job_id = ${id}`
  assert.ok((row?.n ?? 0) >= 5, `olay sayısı ${row?.n}`)
})

test('yarım kalan işler yeniden başlatmada başarısız sayılır', { skip }, async () => {
  const persistence = pgPersistence(sql!)
  const id = crypto.randomUUID()
  await persistence.saveJob({ id, task: 't', title: null, tier: 'd', model: null, mode: 'chat', projectId: null, workspaceId: null, permission: 'ask', ownerId: null, department: null, status: 'running', createdAt: new Date().toISOString(), usage: { promptTokens: 0, completionTokens: 0, costUsd: null } })
  assert.ok((await persistence.failInterrupted()) >= 1)
  assert.equal((await persistence.loadJob(id))?.status, 'failed')
  assert.equal((await persistence.loadJob(id))?.mode, 'chat')
  assert.equal((await persistence.loadJob(id))?.usage.costUsd, null)
})

test('geçersiz kimlik veritabanına gitmeden bulunamaz', { skip }, async () => {
  const persistence = pgPersistence(sql!)
  assert.equal(await persistence.loadJob("x' or 1=1 --"), undefined)
  assert.deepEqual(await persistence.loadEvents('nope'), [])
})

test('yeniden başlatmadan sonra iş kayıttaki geçmişle sürdürülür', { skip }, async () => {
  const persistence = pgPersistence(sql!)
  const jobsDir = await mkdtemp(join(tmpdir(), 'jobs-'))
  const seen: number[] = []
  const counting: ModelClient = {
    async chat({ messages }) { seen.push(messages.length); return { content: 'ok', toolCalls: [], promptTokens: 1, completionTokens: 1, costUsd: 0.001 } },
  }
  const first = createApp({ registry, model: counting, sandbox, jobsDir, allowedOrigins: [], persistence })
  const { id } = (await (await first.app.request('/api/jobs', { method: 'POST', body: JSON.stringify({ task: 'ilk' }) })).json()) as { id: string }
  await until(async () => (await persistence.loadJob(id))?.status === 'done' && !!(await persistence.loadHistory(id)))

  const second = createApp({ registry, model: counting, sandbox, jobsDir, allowedOrigins: [], persistence })
  const res = await second.app.request(`/api/jobs/${id}/messages`, { method: 'POST', body: JSON.stringify({ content: 'devam' }) })
  assert.deepEqual(await res.json(), { mode: 'continued' })
  await until(async () => seen.length === 2 && (await persistence.loadJob(id))?.status === 'done')
  // ilk: system+user = 2; sürdürme: system+user+assistant+user = 4
  assert.deepEqual(seen, [2, 4])
  const events = await persistence.loadEvents(id)
  assert.equal(events.filter((e) => e.type === 'user_message').length, 2)
})

test('iş listesi kayıttan gelir', { skip }, async () => {
  const persistence = pgPersistence(sql!)
  const list = await persistence.listJobs(5)
  assert.ok(list.length > 0 && list.length <= 5)
  assert.ok(list.every((j, i) => i === 0 || list[i - 1]!.createdAt >= j.createdAt))
})
