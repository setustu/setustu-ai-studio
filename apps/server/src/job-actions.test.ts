// İş silme, arama ve dosya ekleme.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChatMessage, ModelClient, Sandbox } from '@setustu/agent'
import type { Registry } from '@setustu/skills'
import { asText, createApp, safeName } from './app.ts'
import { AuthStore, COOKIE } from './auth.ts'
import { filePersistence } from './file-persistence.ts'
import { ProjectStore } from './projects.ts'

const registry: Registry = { list: () => [], get: () => undefined, body: async () => '' }
const sandbox: Sandbox = { run: async () => ({ exitCode: 0, stdout: '', stderr: '' }) }

async function setup() {
  const seen: ChatMessage[][] = []
  const asked: (string | undefined)[] = []
  const model: ModelClient = { async chat({ messages, model: name }) { seen.push(messages); asked.push(name); return { content: 'Tamam', toolCalls: [], promptTokens: 1, completionTokens: 1, costUsd: null } } }
  const store = AuthStore.memory()
  await store.setUser('yonetici@ornek.test', 'gizli-parola-1234')
  await store.setUser('uye@ornek.test', 'gizli-parola-5678')
  const jobsDir = await mkdtemp(join(tmpdir(), 'jobs-'))
  const persistence = await filePersistence(await mkdtemp(join(tmpdir(), 'state-')))
  const { app } = createApp({ registry, model, sandbox, persistence, projects: ProjectStore.memory(), jobsDir, allowedOrigins: [], auth: { store } })
  const cookie = async (email: string, password: string) => {
    const r = await app.request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) })
    return `${COOKIE}=${/studio_oturum=([^;]+)/.exec(r.headers.get('set-cookie') ?? '')![1]}`
  }
  const a = await cookie('yonetici@ornek.test', 'gizli-parola-1234')
  const b = await cookie('uye@ornek.test', 'gizli-parola-5678')
  const req = (who: string, path: string, init: RequestInit = {}) =>
    app.request(path, { ...init, headers: { ...(typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}), cookie: who } })
  const create = async (who: string, body: Record<string, unknown>) => (await (await req(who, '/api/jobs', { method: 'POST', body: JSON.stringify({ tier: 'e', ...body }) })).json()) as { id: string }
  const settle = () => new Promise((r) => setTimeout(r, 80))
  const upload = (who: string, name: string, content: string | Uint8Array<ArrayBuffer>) => {
    const fd = new FormData()
    fd.append('file', new File([content], name))
    return req(who, '/api/uploads', { method: 'POST', body: fd })
  }
  return { a, b, req, create, settle, upload, jobsDir, persistence, seen, asked }
}

test('iş silme: sahibi siler, konuşma ve dosyalar gider; başkası silemez', async () => {
  const { a, b, req, create, settle, jobsDir, persistence } = await setup()
  const job = await create(a, { task: 'silinecek iş', mode: 'chat' })
  await settle()
  assert.equal((await req(b, `/api/jobs/${job.id}`, { method: 'DELETE' })).status, 404)
  assert.ok(await persistence.loadJob(job.id))
  assert.equal((await req(a, `/api/jobs/${job.id}`, { method: 'DELETE' })).status, 200)
  assert.equal((await req(a, `/api/jobs/${job.id}`)).status, 404)
  assert.deepEqual(await (await req(a, '/api/jobs')).json(), [])
  assert.equal(await persistence.loadJob(job.id), undefined)
  assert.equal(existsSync(join(jobsDir, job.id)), false)
})

test('iş arama: başlıkta Türkçe harf ve büyük/küçük farkı gözetmeden; yalnız kendi işleri', async () => {
  const { a, b, req, create, settle } = await setup()
  await create(a, { task: 'İstanbul şubesi satış raporu', mode: 'chat' })
  await create(a, { task: 'Logo tasarımı', mode: 'chat' })
  await create(b, { task: 'İstanbul toplantısı', mode: 'chat' })
  await settle()
  const find = async (who: string, q: string) => ((await (await req(who, `/api/jobs?q=${encodeURIComponent(q)}`)).json()) as { task: string }[]).map((j) => j.task)
  assert.deepEqual(await find(a, 'istanbul'), ['İstanbul şubesi satış raporu'])
  assert.deepEqual(await find(a, 'SATIS'), ['İstanbul şubesi satış raporu'])
  assert.deepEqual(await find(b, 'istanbul'), ['İstanbul toplantısı'])
  assert.deepEqual(await find(a, 'yok-boyle-bir-sey'), [])
})

test('dosya ekleme: metin eki iş klasörüne yazılır, sohbette mesaja gömülür; ikili dosya reddedilir', async () => {
  const { a, b, req, create, settle, upload, jobsDir, seen } = await setup()
  assert.equal((await upload(a, 'resim.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 1]))).status, 415)
  const up = (await (await upload(a, '../../veri.csv', 'ad,adet\nçay,3\n')).json()) as { id: string; name: string }
  assert.equal(up.name, 'veri.csv')
  // Başkasının eki kullanılamaz.
  assert.equal((await req(b, '/api/jobs', { method: 'POST', body: JSON.stringify({ task: 'x', tier: 'e', mode: 'chat', attachments: [up.id] }) })).status, 400)
  const job = await create(a, { task: 'Tabloyu özetle', mode: 'chat', attachments: [up.id] })
  await settle()
  assert.ok(existsSync(join(jobsDir, job.id, 'ekler', 'veri.csv')))
  const asked = seen.at(-1)!.filter((m) => m.role === 'user').at(-1)!
  assert.ok(asked.content?.includes('Tabloyu özetle') && asked.content.includes('çay,3'))
  // Ek bir kez kullanılır.
  assert.equal((await req(a, '/api/jobs', { method: 'POST', body: JSON.stringify({ task: 'x', tier: 'e', mode: 'chat', attachments: [up.id] }) })).status, 400)
  const events = await (await req(a, `/api/jobs/${job.id}/events`)).text()
  assert.match(events, /"attachments":\["ekler\/veri.csv"\]/)
})

test('ek yardımcıları: güvenli ad ve metin denetimi', () => {
  assert.equal(safeName('..\\gizli/../a:b?.md'), 'ab.md')
  assert.equal(safeName('...'), 'ek.txt')
  assert.equal(asText(Buffer.from('﻿merhaba')), 'merhaba')
  assert.equal(asText(Buffer.from([0xff, 0xfe, 0x00])), null)
})

test('yeniden adlandırma: başlık değişir, ilk mesaj (task) aynı kalır, aramada bulunur; başkası değiştiremez', async () => {
  const { a, b, req, create, settle, persistence } = await setup()
  const job = await create(a, { task: 'stok tablosunu özetle', mode: 'chat' })
  await settle()
  const patch = (who: string, body: unknown) => req(who, `/api/jobs/${job.id}`, { method: 'PATCH', body: JSON.stringify(body) })
  assert.equal((await patch(b, { title: 'Başkası' })).status, 404)
  assert.equal((await patch(a, { title: '   ' })).status, 400)
  assert.equal((await patch(a, {})).status, 400)
  const r = await patch(a, { title: '  Aralık stok özeti ' })
  assert.equal(r.status, 200)
  const j = await r.json() as { title: string; task: string }
  assert.equal(j.title, 'Aralık stok özeti')
  assert.equal(j.task, 'stok tablosunu özetle')
  await settle()
  assert.equal((await persistence.loadJob(job.id))?.title, 'Aralık stok özeti')
  const found = await (await req(a, '/api/jobs?q=aralik')).json() as { id: string }[]
  assert.deepEqual(found.map((x) => x.id), [job.id])
  assert.equal((await (await patch(a, { title: null })).json() as { title: null }).title, null)
})

test('iş başına model: açarken ve sonradan seçilir, model çağrısına gider; null katmana döner', async () => {
  const { a, req, create, settle, asked, persistence } = await setup()
  const job = await create(a, { task: 'merhaba', mode: 'chat', model: 'chatgpt' })
  await settle()
  assert.equal(asked.at(-1), 'chatgpt')
  assert.equal((await req(a, `/api/jobs/${job.id}`, { method: 'PATCH', body: JSON.stringify({ model: 'kötü model!' }) })).status, 400)
  assert.equal((await req(a, `/api/jobs/${job.id}`, { method: 'PATCH', body: JSON.stringify({ model: 'claude-opus' }) })).status, 200)
  await req(a, `/api/jobs/${job.id}/messages`, { method: 'POST', body: JSON.stringify({ content: 'devam' }) })
  await settle()
  assert.equal(asked.at(-1), 'claude-opus')
  assert.equal((await persistence.loadJob(job.id))?.model, 'claude-opus')
  await req(a, `/api/jobs/${job.id}`, { method: 'PATCH', body: JSON.stringify({ model: null, tier: 'g' }) })
  await req(a, `/api/jobs/${job.id}/messages`, { method: 'POST', body: JSON.stringify({ content: 'bir daha' }) })
  await settle()
  assert.equal(asked.at(-1), undefined)
  assert.equal((await persistence.loadJob(job.id))?.tier, 'g')
  assert.equal((await req(a, '/api/jobs', { method: 'POST', body: JSON.stringify({ task: 'x', model: '../x y' }) })).status, 400)
})
