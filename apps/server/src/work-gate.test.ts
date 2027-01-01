// Araç kullanan işi yalnız yönetici başlatır ve sürdürür; üyeye sohbet açıktır.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ModelClient, Sandbox } from '@setustu/agent'
import type { Registry } from '@setustu/skills'
import { createApp } from './app.ts'
import type { RemoteBrowsers } from './browser.ts'
import { AuthStore, COOKIE } from './auth.ts'
import { MessengerStore } from './messenger/store.ts'
import { ScheduleStore } from './schedules.ts'

type ChatRequest = Parameters<ModelClient['chat']>[0]

const registry: Registry = { list: () => [], get: () => undefined, body: async () => '' }
const sandbox: Sandbox = { run: async () => ({ exitCode: 0, stdout: '', stderr: '' }) }
const ADMIN = 'yonetici@ornek.test', MEMBER = 'uye@ornek.test'
const SCHEDULE = { name: 'Haftalık', task: 'Yaz', tier: 'd', skill: null, projectId: null, permission: 'auto', time: '09:00', timeZone: 'Europe/Istanbul', repeat: { kind: 'days', days: [1], everyHours: null } }

async function setup(first?: { name: string; arguments: string }, wait?: Promise<void>) {
  const asked: ChatRequest[] = []
  const model: ModelClient = { async chat(r) { asked.push(r); const n = asked.length; if (n === 1) await wait; return { content: 'Tamam', toolCalls: n === 1 && first ? [{ id: 'c1', ...first }] : [], promptTokens: 1, completionTokens: 1, costUsd: null } } }
  const store = AuthStore.memory()
  await store.setUser(ADMIN, 'gizli-parola-1234')
  await store.setUser(MEMBER, 'gizli-parola-5678')
  const schedules = ScheduleStore.memory(), messenger = MessengerStore.memory()
  const acts: string[] = []
  const browsers = { act: async (sid: string) => { acts.push(sid) }, attach: async () => () => {} } as unknown as RemoteBrowsers
  const made = createApp({ browsers, registry, model, sandbox, schedules, messenger, jobsDir: await mkdtemp(join(tmpdir(), 'jobs-')), allowedOrigins: [], auth: { store } })
  const { app } = made
  const cookie = async (email: string, password: string) => {
    const r = await app.request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) })
    return `${COOKIE}=${/studio_oturum=([^;]+)/.exec(r.headers.get('set-cookie') ?? '')![1]}`
  }
  const a = await cookie(ADMIN, 'gizli-parola-1234'), b = await cookie(MEMBER, 'gizli-parola-5678')
  const req = (who: string, path: string, method = 'GET', body?: unknown) =>
    app.request(path, { method, headers: { 'content-type': 'application/json', cookie: who }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  const admin = (on: boolean) => req(a, `/api/users/${MEMBER}/admin`, 'POST', { admin: on })
  const jobs = async (who: string) => (await (await req(who, '/api/jobs')).json()) as { id: string; mode: string; status: string }[]
  const settle = async (who: string) => { for (let i = 0; i < 100 && (await jobs(who)).some((j) => j.status === 'queued' || j.status === 'running'); i++) await new Promise((r) => setTimeout(r, 10)) }
  return { ...made, a, b, req, admin, jobs, settle, asked, acts, schedules, messenger }
}

test('üye iş açamaz; mod yazılmasa da iş sayılır; sohbet açar. Yönetici ikisini de açar', async () => {
  const t = await setup()
  assert.equal((await t.req(t.b, '/api/jobs', 'POST', { task: 'x', mode: 'work' })).status, 403)
  assert.equal((await t.req(t.b, '/api/jobs', 'POST', { task: 'x' })).status, 403)
  assert.deepEqual(await t.jobs(t.b), [])
  assert.equal(t.asked.length, 0)
  assert.equal((await t.req(t.b, '/api/jobs', 'POST', { task: 'x', mode: 'chat' })).status, 201)
  assert.equal((await t.req(t.a, '/api/jobs', 'POST', { task: 'x', mode: 'work' })).status, 201)
  await t.settle(t.a); await t.settle(t.b)
  assert.ok(t.asked.some((r) => (r.tools ?? []).length > 0))
})

test('üye sohbetini işe çeviremez; yöneticiyken açtığı işi yalnız sohbete çevirip sürdürür', async () => {
  const t = await setup()
  const chat = (await (await t.req(t.b, '/api/jobs', 'POST', { task: 'x', mode: 'chat' })).json()) as { id: string }
  await t.settle(t.b)
  assert.equal((await t.req(t.b, `/api/jobs/${chat.id}/messages`, 'POST', { content: 'dosya yaz', mode: 'work' })).status, 403)
  assert.equal((await t.req(t.b, `/api/jobs/${chat.id}/messages`, 'POST', { content: 'devam' })).status, 200)
  await t.admin(true)
  const work = (await (await t.req(t.b, '/api/jobs', 'POST', { task: 'y', mode: 'work' })).json()) as { id: string }
  await t.settle(t.b)
  await t.admin(false)
  const before = t.asked.length
  assert.equal((await t.req(t.b, `/api/jobs/${work.id}/messages`, 'POST', { content: 'devam' })).status, 403)
  assert.equal(t.asked.length, before)
  assert.equal((await t.req(t.b, `/api/jobs/${work.id}`)).status, 200)
  assert.equal((await t.req(t.b, `/api/jobs/${work.id}/messages`, 'POST', { content: 'özetle', mode: 'chat' })).status, 200)
  await t.settle(t.b)
  assert.ok(t.asked.length > before)
  assert.ok(t.asked.slice(before).every((r) => !(r.tools ?? []).length))
  assert.equal((await t.jobs(t.b)).find((j) => j.id === work.id)!.mode, 'chat')
})

test('zamanlanmış görev: üye kuramaz, çalıştıramaz, açamaz; eskisini duraklatır ve siler', async () => {
  const t = await setup()
  assert.equal((await t.req(t.b, '/api/schedules', 'POST', SCHEDULE)).status, 403)
  await t.admin(true)
  const made = await t.req(t.b, '/api/schedules', 'POST', SCHEDULE)
  assert.equal(made.status, 201, await made.clone().text())
  const { id } = (await made.json()) as { id: string }
  await t.admin(false)
  const path = `/api/schedules/${id}`
  assert.equal((await t.req(t.b, `${path}/run`, 'POST', {})).status, 403)
  assert.equal((await t.req(t.b, path, 'PATCH', { ...SCHEDULE, task: 'Başka' })).status, 403)
  assert.equal((await t.req(t.b, path, 'PATCH', { enabled: false })).status, 200)
  assert.equal((await t.req(t.b, path, 'PATCH', { enabled: true })).status, 403)
  assert.equal((await t.req(t.b, path, 'DELETE')).status, 200)
  assert.deepEqual(await t.jobs(t.b), [])
})

test('sohbetteki iş kartı: üyeye iş aracı verilmez; eski kart Başlat ile iş açmaz', async () => {
  const t = await setup()
  const names = () => t.asked.at(-1)!.tools!.map((x) => x.name)
  const write = async (who: string) => {
    const n = t.asked.length
    await t.req(who, '/api/messenger/chats/spark', 'POST', { text: 'selam', id: randomUUID() })
    for (let i = 0; i < 100 && t.asked.length === n; i++) await new Promise((r) => setTimeout(r, 10))
  }
  await write(t.a)
  assert.ok(names().includes('propose_job'))
  await write(t.b)
  assert.ok(!names().includes('propose_job'))
  assert.match(String(t.asked.at(-1)!.messages[0]!.content), /iş başlatamaz/)
  const card = t.messenger.append(MEMBER, 'spark', { from: 'spark', kind: 'proposal', title: 'Eski kart', text: 'Yaz', state: 'open' })
  await t.req(t.b, `/api/messenger/chats/spark/proposals/${card.id}`, 'POST', { accept: true })
  assert.deepEqual(await t.jobs(t.b), [])
  const last = t.messenger.messages(MEMBER, 'spark').at(-1)!
  assert.equal(last.kind, 'error')
  assert.match(last.text, /yalnız yönetici/)
  // Açık kart varken "evet" düz mesajdır: hata yerine yanıt gelir, iş açılmaz.
  const n = t.asked.length
  await t.req(t.b, '/api/messenger/chats/spark', 'POST', { text: 'evet', id: randomUUID() })
  for (let i = 0; i < 100 && t.asked.length === n; i++) await new Promise((r) => setTimeout(r, 10))
  assert.equal(t.asked.length, n + 1)
  assert.deepEqual(await t.jobs(t.b), [])
})

test('onay bekleyen iş: yöneticiliği alınan sahibi onaylayamaz ve yetki artıramaz; reddeder', async () => {
  const t = await setup({ name: 'write_file', arguments: JSON.stringify({ path: 'a.md', content: 'x' }) })
  await t.admin(true)
  const job = (await (await t.req(t.b, '/api/jobs', 'POST', { task: 'x', mode: 'work', permission: 'ask' })).json()) as { id: string }
  const status = async () => (await t.jobs(t.b)).find((j) => j.id === job.id)!.status
  for (let i = 0; i < 100 && (await status()) !== 'needs_approval'; i++) await new Promise((r) => setTimeout(r, 10))
  assert.equal(await status(), 'needs_approval')
  await t.admin(false)
  const ac = new AbortController()
  const reader = (await t.app.request(`/api/jobs/${job.id}/events`, { headers: { cookie: t.b }, signal: ac.signal })).body!.getReader()
  let text = ''
  while (!/"type":"approval"[^\n]*\n/.test(text)) { const r = await reader.read(); if (r.done) break; text += new TextDecoder().decode(r.value) }
  await reader.cancel(); ac.abort()
  const line = text.split('\n').find((l) => l.includes('"type":"approval"'))!
  const { id } = (JSON.parse(line.slice(line.indexOf('{'))) as { request: { id: string } }).request
  assert.equal((await t.req(t.b, `/api/jobs/${job.id}/permission`, 'POST', { permission: 'full' })).status, 403)
  assert.equal((await t.req(t.b, `/api/jobs/${job.id}/permission`, 'POST', { permission: 'ask' })).status, 200)
  assert.equal((await t.req(t.b, `/api/approvals/${id}`, 'POST', { approved: true })).status, 403)
  assert.equal(await status(), 'needs_approval')
  assert.equal((await t.req(t.b, `/api/approvals/${id}`, 'POST', { approved: false })).status, 200)
  await t.settle(t.b)
  assert.deepEqual(await (await t.req(t.b, `/api/jobs/${job.id}/files`)).json(), [])
})

test('süren iş: yöneticiliği alınan sahibi yön veremez, yeni tur başlamaz', async () => {
  let go = () => {}
  const t = await setup(undefined, new Promise<void>((r) => { go = r }))
  await t.admin(true)
  const job = (await (await t.req(t.b, '/api/jobs', 'POST', { task: 'x', mode: 'work' })).json()) as { id: string }
  for (let i = 0; i < 100 && !t.asked.length; i++) await new Promise((r) => setTimeout(r, 10))
  await t.admin(false)
  assert.equal((await t.req(t.b, `/api/jobs/${job.id}/messages`, 'POST', { content: 'şunu da yap' })).status, 403)
  go()
  await t.settle(t.b)
  assert.equal(t.asked.length, 1)
})

test('sunucudaki tarayıcıyı üye elle kullanamaz; yöneticilik alınınca o anda kapanır', async () => {
  const t = await setup()
  const act = (who: string) => t.req(who, '/api/browser/ornek-oturum-1/action', 'POST', { type: 'navigate', url: 'https://ornek.test' })
  assert.equal((await act(t.b)).status, 403)
  assert.equal((await t.req(t.b, '/api/browser/ornek-oturum-1/stream')).status, 403)
  assert.equal((await t.req(t.b, '/api/browse', 'POST', { url: 'https://ornek.test' })).status, 403)
  assert.deepEqual(t.acts, [])
  assert.equal((await act(t.a)).status, 200)
  await t.admin(true)
  const own = (who: string) => t.req(who, '/api/browser/ornek-oturum-2/action', 'POST', { type: 'navigate', url: 'https://ornek.test' })
  assert.equal((await own(t.b)).status, 200)
  await t.admin(false)
  assert.equal((await own(t.b)).status, 403)
  assert.deepEqual(t.acts, ['ornek-oturum-1', 'ornek-oturum-2'])
})
