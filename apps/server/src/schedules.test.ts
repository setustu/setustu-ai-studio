import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChatMessage, ModelClient, Sandbox } from '@setustu/agent'
import type { JobStatus, Schedule, ScheduleInput } from '@setustu/shared'
import type { Registry } from '@setustu/skills'
import { createApp } from './app.ts'
import { AuthStore, COOKIE } from './auth.ts'
import { nextRun, Scheduler, ScheduleStore } from './schedules.ts'

const TR = 'Europe/Istanbul'
const at = (r: Schedule['repeat'], time: string, after: string, tz = TR) => { const n = nextRun(r, time, tz, Date.parse(after)); return n === null ? null : new Date(n).toISOString() }
const every = [1, 2, 3, 4, 5, 6, 7]
const input = (p: Partial<ScheduleInput> = {}): ScheduleInput => ({
  name: 'Blog', task: 'Blog yazısı yaz', skill: null, projectId: null, tier: 'd', permission: 'auto', flow: null,
  repeat: { kind: 'days', days: every, everyHours: null }, time: '09:00', timeZone: TR, ...p,
})

test('takvim: günlük, seçili günler, gün içinde tekrar, aylık ve tek sefer', () => {
  const daily = { kind: 'days', days: every, everyHours: null } as const
  assert.equal(at({ ...daily, days: [...every] }, '09:00', '2026-12-22T05:59:59Z'), '2026-12-22T06:00:00.000Z')
  assert.equal(at({ ...daily, days: [...every] }, '09:00', '2026-12-22T06:00:00Z'), '2026-12-23T06:00:00.000Z')
  // İstanbul'da gün UTC'den önce değişir: 22 Aralık 22:30Z yerelde 23 Aralık 01:30.
  assert.equal(at({ kind: 'days', days: [3], everyHours: null }, '02:00', '2026-12-22T22:30:00Z'), '2026-12-22T23:00:00.000Z')
  assert.equal(at({ kind: 'days', days: [1], everyHours: null }, '09:00', '2026-12-22T12:00:00Z'), '2026-12-28T06:00:00.000Z')
  const news = { kind: 'days' as const, days: [...every], everyHours: 4 }
  assert.equal(at(news, '08:00', '2026-12-22T05:00:00Z'), '2026-12-22T09:00:00.000Z')
  assert.equal(at(news, '08:00', '2026-12-22T17:00:00Z'), '2026-12-23T05:00:00.000Z', '20:00 son çalışma, sonra ertesi gün 08:00')
  assert.equal(at({ kind: 'monthly', day: 31 }, '10:00', '2027-02-01T00:00:00Z'), '2027-02-28T07:00:00.000Z')
  assert.equal(at({ kind: 'once', date: '2026-12-25' }, '10:00', '2026-12-22T00:00:00Z'), '2026-12-25T07:00:00.000Z')
  assert.equal(at({ kind: 'once', date: '2026-12-20' }, '10:00', '2026-12-22T00:00:00Z'), null)
})

test('takvim: yaz saati geçişinde yerel saat korunur', () => {
  const daily = { kind: 'days' as const, days: [...every], everyHours: null }
  assert.equal(at(daily, '09:00', '2027-03-27T12:00:00Z', 'Europe/Berlin'), '2027-03-28T07:00:00.000Z')
  assert.equal(at(daily, '09:00', '2027-03-26T12:00:00Z', 'Europe/Berlin'), '2027-03-27T08:00:00.000Z')
  // 02:30 o gün yok: geçişten sonraya düşer, bir gün atlanmaz.
  assert.equal(at(daily, '02:30', '2027-03-28T00:00:00Z', 'Europe/Berlin'), '2027-03-28T01:30:00.000Z')
})

async function rig(p: Partial<ScheduleInput> = {}) {
  const store = ScheduleStore.memory()
  const t0 = Date.parse('2026-12-22T00:00:00Z')
  const s = await store.create(input(p), 'a@ornek.test', t0)
  const jobs = new Map<string, JobStatus>()
  let owner = true
  const sch = new Scheduler({ store, ownerExists: () => owner, mayWork: () => true, status: async (id) => jobs.get(id), start: async () => { const id = `is-${jobs.size + 1}`; jobs.set(id, 'done'); return id } })
  return { store, sch, jobs, get: () => store.get(s.id)!, dropOwner: () => { owner = false } }
}
const T = (s: string) => Date.parse(s)

test('vadesi gelen bir kez çalışır; aynı anda ikinci tur açmaz', async () => {
  const { sch, jobs, get } = await rig()
  await sch.tick(T('2026-12-22T05:59:00Z')); assert.equal(jobs.size, 0)
  await Promise.all([sch.tick(T('2026-12-22T06:00:10Z')), sch.tick(T('2026-12-22T06:00:10Z'))])
  await sch.tick(T('2026-12-22T06:00:30Z'))
  assert.equal(jobs.size, 1)
  assert.equal(get().nextRunAt, '2026-12-23T06:00:00.000Z')
  assert.equal(get().runs[0]!.jobId, 'is-1')
})

test('sunucu kapalıyken kaçan: yakınsa bir kez telafi, eskiyse atlanır', async () => {
  const { sch, jobs, get } = await rig()
  await sch.tick(T('2026-12-25T07:00:00Z'))
  assert.equal(jobs.size, 0)
  assert.match(get().runs[0]!.note!, /atlandı/)
  await sch.tick(T('2026-12-26T10:00:00Z'))
  assert.equal(jobs.size, 1)
})

test('önceki iş sürüyorsa ya da onay bekliyorsa yenisi açılmaz', async () => {
  const { sch, jobs, get } = await rig()
  await sch.tick(T('2026-12-22T06:00:00Z')); jobs.set('is-1', 'needs_approval')
  await sch.tick(T('2026-12-23T06:00:00Z'))
  assert.equal(jobs.size, 1)
  assert.match(get().runs[0]!.note!, /onayınızı bekliyor/)
  const n = get().runs.length
  assert.ok('note' in (await sch.run(get(), T('2026-12-23T07:00:00Z'), true)))
  assert.equal(get().runs.length, n, 'elle denenen ve reddedilen çalıştırma geçmişi doldurmaz')
})

test('üç başarısız işten sonra durur; tek seferlik çalışınca kapanır; sahibi silinen durur', async () => {
  const a = await rig()
  for (const d of ['22', '23', '24']) { await a.sch.tick(T(`2026-12-${d}T06:00:00Z`)); a.jobs.set(a.get().runs[0]!.jobId!, 'failed') }
  await a.sch.tick(T('2026-12-25T06:00:00Z'))
  assert.equal(a.jobs.size, 3)
  assert.equal(a.get().enabled, false)
  assert.match(a.get().pausedReason!, /başarısız/)
  const b = await rig({ repeat: { kind: 'once', date: '2026-12-22' } })
  await b.sch.tick(T('2026-12-22T06:00:00Z'))
  assert.equal(b.jobs.size, 1); assert.equal(b.get().enabled, false); assert.equal(b.get().nextRunAt, null)
  const c = await rig(); c.dropOwner()
  await c.sch.tick(T('2026-12-22T06:00:00Z'))
  assert.equal(c.jobs.size, 0); assert.match(c.get().pausedReason!, /hesabı silinmiş/)
})

test('dosyada kalıcı; bozuk dosyanın üzerine yazmaz', async () => {
  const f = join(await mkdtemp(join(tmpdir(), 'sch-')), 's.json')
  const s = await (await ScheduleStore.load(f)).create(input(), null)
  assert.deepEqual((await ScheduleStore.load(f)).get(s.id), s)
  await writeFile(f, '{bozuk')
  await assert.rejects(ScheduleStore.load(f))
})

test('API: oluşturma, yalıtım, doğrulama, şimdi çalıştırma ve önceki başlıklar', async () => {
  const seen: ChatMessage[][] = []
  let n = 0
  const model: ModelClient = { async chat({ messages }) {
    seen.push(structuredClone(messages)); n++
    return { content: n === 1 ? '' : 'Tamam', toolCalls: n === 1 ? [{ id: 'x', name: 'write_file', arguments: JSON.stringify({ path: 'yazi.md', content: '# Kışın kompresör bakımı\n\nMetin.' }) }] : [], promptTokens: 1, completionTokens: 1, costUsd: null }
  } }
  const registry: Registry = { list: () => [], get: () => undefined, body: async () => '' }
  const sandbox: Sandbox = { run: async () => ({ exitCode: 0, stdout: '', stderr: '' }) }
  const auth = AuthStore.memory()
  await auth.setUser('a@ornek.test', 'gizli-parola-1234'); await auth.setUser('b@ornek.test', 'gizli-parola-5678')
  const { app } = createApp({ registry, model, sandbox, jobsDir: await mkdtemp(join(tmpdir(), 'jobs-')), allowedOrigins: [], auth: { store: auth } })
  const login = async (email: string, password: string) => {
    const r = await app.request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) })
    return `${COOKIE}=${/studio_oturum=([^;]+)/.exec(r.headers.get('set-cookie') ?? '')![1]}`
  }
  const a = await login('a@ornek.test', 'gizli-parola-1234'), b = await login('b@ornek.test', 'gizli-parola-5678')
  const req = (cookie: string, method: string, path: string, body?: unknown) => app.request(path, { method, headers: { 'content-type': 'application/json', cookie }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  assert.equal((await app.request('/api/schedules')).status, 401)
  for (const [bad, msg] of [[input({ name: ' ' }), /Ad boş/], [input({ repeat: { kind: 'once', date: '2020-01-01' } }), /geçmişte/], [input({ repeat: { kind: 'days', days: [], everyHours: null } }), /bir gün/], [input({ skill: 'yok' }), /skill/], [input({ timeZone: 'Mars/Bir' }), /dilimi/], [{ ...input(), permission: 'full' }, /./]] as const) {
    const r = await req(a, 'POST', '/api/schedules', bad)
    assert.equal(r.status, 400); assert.match(((await r.json()) as { error: string }).error, msg)
  }
  const s = (await (await req(a, 'POST', '/api/schedules', input())).json()) as Schedule
  assert.ok(s.nextRunAt)
  assert.deepEqual(await (await req(b, 'GET', '/api/schedules')).json(), [])
  for (const [m, p] of [['PATCH', ''], ['DELETE', ''], ['POST', '/run']] as const) assert.equal((await req(b, m, `/api/schedules/${s.id}${p}`, { enabled: false })).status, 404)
  const run = async () => { const r = await req(a, 'POST', `/api/schedules/${s.id}/run`); assert.equal(r.status, 201); await new Promise((z) => setTimeout(z, 150)); return ((await r.json()) as { jobId: string }).jobId }
  const j1 = await run()
  const job = (await (await req(a, 'GET', `/api/jobs/${j1}`)).json()) as { title: string; status: string; task: string }
  assert.match(job.title, /^Blog · /); assert.equal(job.status, 'done'); assert.equal(job.task, 'Blog yazısı yaz')
  assert.equal((await req(b, 'GET', `/api/jobs/${j1}`)).status, 404)
  assert.match(JSON.stringify(seen[0]), /zamanlanmış görevden açıldı/); assert.doesNotMatch(JSON.stringify(seen[0]), /Önceki çalışmalarda/)
  await run()
  assert.match(JSON.stringify(seen.at(-1)), /Önceki çalışmalarda[\s\S]*Kışın kompresör bakımı/)
  const list = (await (await req(a, 'GET', '/api/schedules')).json()) as Schedule[]
  assert.deepEqual(list[0]!.runs.map((r) => r.status), ['done', 'done']); assert.equal(list[0]!.nextRunAt, s.nextRunAt)
  const off = (await (await req(a, 'PATCH', `/api/schedules/${s.id}`, { enabled: false })).json()) as Schedule
  assert.equal(off.enabled, false); assert.equal(off.nextRunAt, null)
  const edited = (await (await req(a, 'PATCH', `/api/schedules/${s.id}`, input({ name: 'Yeni ad' }))).json()) as Schedule
  assert.equal(edited.name, 'Yeni ad'); assert.equal(edited.enabled, false, 'kullanıcının kapattığı görev düzenlenince kapalı kalır')
  assert.equal((await req(a, 'DELETE', `/api/schedules/${s.id}`)).status, 200)
})

test('sahibi artık yönetici değilse görev çalışmaz, nedeni yazılıp duraklatılır', async () => {
  const store = ScheduleStore.memory()
  const s = await store.create({ name: 'Görev', task: 'Yaz', tier: 'd', skill: null, projectId: null, permission: 'auto', time: '09:00', timeZone: 'Europe/Istanbul', repeat: { kind: 'days', days: [1, 2, 3, 4, 5, 6, 7], everyHours: null } } as never, 'uye@ornek.test')
  let started = 0
  const scheduler = new Scheduler({ store, start: async () => { started++; return 'x' }, status: async () => undefined, ownerExists: () => true, mayWork: () => false })
  await scheduler.tick(Date.parse(s.nextRunAt!) + 1000)
  assert.equal(started, 0)
  assert.equal(store.get(s.id)!.enabled, false)
  assert.match(store.get(s.id)!.pausedReason!, /yalnız yönetici/)
})
