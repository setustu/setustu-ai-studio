// Kullanıcı yalıtımı: iş, proje, hafıza ve yönetici işlemleri sahibine göre.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ModelClient, Sandbox } from '@setustu/agent'
import type { Registry } from '@setustu/skills'
import { createApp } from './app.ts'
import { AuthStore, COOKIE } from './auth.ts'
import { MemoryStore } from './memory.ts'
import { ProjectStore } from './projects.ts'

const registry: Registry = { list: () => [], get: () => undefined, body: async () => '' }
const sandbox: Sandbox = { run: async () => ({ exitCode: 0, stdout: '', stderr: '' }) }
const model: ModelClient = { async chat() { return { content: 'Tamam', toolCalls: [], promptTokens: 1, completionTokens: 1, costUsd: null } } }

async function setup() {
  const store = AuthStore.memory()
  await store.setUser('yonetici@ornek.test', 'gizli-parola-1234')
  await store.setUser('uye@ornek.test', 'gizli-parola-5678')
  const memory = MemoryStore.memory()
  const { app } = createApp({
    registry, model, sandbox, memory, projects: ProjectStore.memory(),
    jobsDir: await mkdtemp(join(tmpdir(), 'jobs-')), allowedOrigins: [], auth: { store },
  })
  const cookie = async (email: string, password: string) => {
    const r = await app.request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) })
    return `${COOKIE}=${/studio_oturum=([^;]+)/.exec(r.headers.get('set-cookie') ?? '')![1]}`
  }
  const a = await cookie('yonetici@ornek.test', 'gizli-parola-1234')
  const b = await cookie('uye@ornek.test', 'gizli-parola-5678')
  const req = (who: string, path: string, init: RequestInit = {}) =>
    app.request(path, { ...init, headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), cookie: who } })
  return { app, memory, a, b, req }
}

test('iş yalnız sahibine görünür; başkası okuyamaz, yazamaz, durduramaz', async () => {
  const { a, b, req } = await setup()
  const job = (await (await req(a, '/api/jobs', { method: 'POST', body: JSON.stringify({ task: 'gizli iş', tier: 'e', mode: 'chat' }) })).json()) as { id: string; ownerId: string }
  assert.equal(job.ownerId, 'yonetici@ornek.test')
  assert.equal((await req(a, `/api/jobs/${job.id}`)).status, 200)
  for (const [path, method, body] of [
    [`/api/jobs/${job.id}`, 'GET'], [`/api/jobs/${job.id}/events`, 'GET'], [`/api/jobs/${job.id}/files`, 'GET'],
    [`/api/jobs/${job.id}/messages`, 'POST', { content: 'merhaba' }], [`/api/jobs/${job.id}/stop`, 'POST'],
    [`/api/jobs/${job.id}/permission`, 'POST', { permission: 'full' }],
  ] as const) {
    const r = await req(b, path, { method, ...(body ? { body: JSON.stringify(body) } : {}) })
    assert.equal(r.status, 404, `${method} ${path}`)
  }
  const listB = (await (await req(b, '/api/jobs')).json()) as unknown[]
  const listA = (await (await req(a, '/api/jobs')).json()) as { id: string }[]
  assert.equal(listB.length, 0)
  assert.deepEqual(listA.map((j) => j.id), [job.id])
})

test('projeler ve hafıza kullanıcıya ayrı', async () => {
  const { a, b, req, memory } = await setup()
  const p = (await (await req(b, '/api/projects', { method: 'POST', body: JSON.stringify({ name: 'Üye projesi' }) })).json()) as { id: string }
  assert.deepEqual(await (await req(a, '/api/projects')).json(), [])
  assert.equal((await req(a, `/api/projects/${p.id}`, { method: 'DELETE' })).status, 404)
  assert.equal((await req(a, '/api/jobs', { method: 'POST', body: JSON.stringify({ task: 'x', tier: 'e', mode: 'chat', projectId: p.id }) })).status, 400)

  await memory.add([{ text: 'Yöneticinin adı Ayşe.' }], null, { id: 'yonetici@ornek.test', admin: true })
  await memory.add([{ text: 'Üyenin adı Mehmet.' }], null, { id: 'uye@ornek.test', admin: false })
  const texts = async (who: string) => ((await (await req(who, '/api/memory')).json()) as { text: string }[]).map((f) => f.text)
  assert.deepEqual(await texts(a), ['Yöneticinin adı Ayşe.'])
  assert.deepEqual(await texts(b), ['Üyenin adı Mehmet.'])
  await req(b, '/api/memory', { method: 'DELETE' })
  assert.deepEqual(await texts(a), ['Yöneticinin adı Ayşe.'])
})

test('eski (sahipsiz) kayıtlar yöneticinin; üye görmez', async () => {
  const { a, b, req, memory } = await setup()
  await memory.add([{ text: 'Eski olgu.' }], null)
  assert.equal(((await (await req(a, '/api/memory')).json()) as unknown[]).length, 1)
  assert.equal(((await (await req(b, '/api/memory')).json()) as unknown[]).length, 0)
})

test('ayarlar, hesaplar ve kullanıcı yönetimi yalnız yöneticiye', async () => {
  const { a, b, req } = await setup()
  assert.equal((await req(b, '/api/settings', { method: 'PUT', body: '{}' })).status, 403)
  assert.equal((await req(b, '/api/accounts')).status, 403)
  assert.equal((await req(b, '/api/users')).status, 403)
  assert.equal((await req(b, '/api/users', { method: 'POST', body: JSON.stringify({ email: 'x@ornek.test', password: 'gizli-parola-9999' }) })).status, 403)
  const me = (await (await req(b, '/api/auth/me')).json()) as { admin: boolean }
  assert.equal(me.admin, false)

  const users = (await (await req(a, '/api/users')).json()) as { email: string; admin: boolean }[]
  assert.deepEqual(users.map((u) => [u.email, u.admin]), [['yonetici@ornek.test', true], ['uye@ornek.test', false]])
  assert.equal((await req(a, '/api/users', { method: 'POST', body: JSON.stringify({ email: 'yeni@ornek.test', password: 'gizli-parola-9999' }) })).status, 201)
  assert.equal((await req(a, '/api/users/yonetici@ornek.test', { method: 'DELETE' })).status, 400)
  assert.equal((await req(a, '/api/users/yonetici@ornek.test/admin', { method: 'POST', body: JSON.stringify({ admin: false }) })).status, 400)
  assert.equal((await req(a, '/api/users/uye@ornek.test/admin', { method: 'POST', body: JSON.stringify({ admin: true }) })).status, 200)
  assert.equal(((await (await req(b, '/api/auth/me')).json()) as { admin: boolean }).admin, true)
  assert.equal((await req(a, '/api/users/yeni@ornek.test', { method: 'DELETE' })).status, 200)
})

test('kendi parolasını değiştirir; yanlış mevcut parola reddedilir', async () => {
  const { b, req } = await setup()
  assert.equal((await req(b, '/api/auth/password', { method: 'POST', body: JSON.stringify({ current: 'yanlis-parola-00', next: 'yepyeni-parola-1' }) })).status, 403)
  assert.equal((await req(b, '/api/auth/password', { method: 'POST', body: JSON.stringify({ current: 'gizli-parola-5678', next: 'kisa' }) })).status, 400)
  assert.equal((await req(b, '/api/auth/password', { method: 'POST', body: JSON.stringify({ current: 'gizli-parola-5678', next: 'yepyeni-parola-1' }) })).status, 200)
  assert.equal((await req(b, '/api/jobs')).status, 200) // bu oturum açık kalır
})

test('akan yanıt parçası (delta) dinleyiciye gider ama geçmişe ve kayda girmez', async () => {
  const { JobStore } = await import('./jobs.ts')
  const store = new JobStore()
  const job = store.create('görev', 'd', 'chat', null, 'auto', null, null)
  const seen: string[] = []
  const sub = await store.subscribe(job.id, (e) => seen.push(e.type))
  store.emit(job.id, { type: 'delta', text: 'Mer' })
  store.emit(job.id, { type: 'message', role: 'assistant', content: 'Merhaba' })
  assert.deepEqual(seen, ['delta', 'message'])
  const again = await store.subscribe(job.id, () => {})
  assert.ok(again && !again.past.some((e) => e.type === 'delta'))
  sub?.unsubscribe(); again?.unsubscribe()
})

test('mesajlaşma oturum ister; yönetici bile başkasının sohbetini göremez', async () => {
  const { app, a, b, req } = await setup()
  for (const [method, path] of [['GET', ''], ['GET', '/events'], ['GET', '/chats/spark'], ['POST', '/chats/spark'], ['DELETE', '/chats/spark'], ['POST', '/chats/spark/retry'], ['POST', '/chats/spark/proposals/x']] as const) {
    assert.equal((await app.request(`/api/messenger${path}`, { method })).status, 401, `${method} ${path}`)
  }
  const sent = await req(b, '/api/messenger/chats/spark', { method: 'POST', body: JSON.stringify({ text: 'gizli mesaj', id: randomUUID() }) })
  assert.equal(sent.status, 201)
  const page = async (who: string) => ((await (await req(who, '/api/messenger/chats/spark')).json()) as { messages: { text: string }[] }).messages
  assert.equal((await page(b))[0]!.text, 'gizli mesaj')
  assert.deepEqual(await page(a), [])
  assert.doesNotMatch(await (await req(a, '/api/messenger')).text(), /gizli mesaj/)
})
