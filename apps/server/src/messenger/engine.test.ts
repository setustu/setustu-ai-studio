import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { appendFile, mkdtemp, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CHIEFS, DEPARTMENTS, ROOMS, type Job, type JobEvent, type MessengerEvent, type MessengerJob, type MessengerMessage, type MessengerOverview } from '@setustu/shared'
import type { ChatMessage, ChatResult, ModelClient } from '@setustu/agent'
import type { Registry, SpecialistEntry } from '@setustu/skills'
import { createApp } from '../app.ts'
import { filePersistence } from '../file-persistence.ts'
import { MemoryStore } from '../memory.ts'
import { hideTags, Messenger, type MessengerDeps } from './engine.ts'
import { MessengerStore } from './store.ts'

const until = async (f: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 400; i++) { if (await f()) return; await new Promise((r) => setTimeout(r, 5)) }
  assert.fail('beklenen durum oluşmadı')
}
const say = (content: string): ChatResult => ({ content, toolCalls: [], promptTokens: 1, completionTokens: 1, costUsd: 0 })
const call = (name: string, args: object): ChatResult => ({ content: null, toolCalls: [{ id: randomUUID(), name, arguments: JSON.stringify(args) }], promptTokens: 1, completionTokens: 1, costUsd: 0 })
type Reply = (m: ChatMessage[], tools: string[]) => ChatResult | Promise<ChatResult>
const model = (reply: Reply): ModelClient => ({ chat: async ({ messages, tools }) => reply(messages, tools.map((t) => t.name)) })
const lastUser = (m: ChatMessage[]) => String(m.findLast((x) => x.role === 'user')?.content)

const registry: Registry = {
  list: () => [{ name: 'blog-writing', group: 'setustu-ai-content', description: 'd', dir: '/nope' }],
  get: () => undefined, body: async () => '',
}

function engine(reply: Reply, over: Partial<MessengerDeps> = {}) {
  const store = over.store ?? MessengerStore.memory()
  const jobs: { owner: string; title: string; task: string }[] = []
  const m = new Messenger({
    store, model: model(reply), skills: () => [],
    startJob: (owner, title, task) => { jobs.push({ owner, title, task }); return { id: `is-${jobs.length}`, status: 'queued', createdAt: new Date().toISOString() } as Job },
    continueJob: async () => true, jobStatus: async () => 'running', withMemory: (s) => s,
    limits: () => ({ tokenBudget: 1_000_000 }), compact: { maxTokens: 48_000, keepTokens: 12_000 }, ...over,
  })
  const events: MessengerEvent[] = []
  m.subscribe('a', (e) => events.push(e))
  const list = (chief: string, owner = 'a') => store.messages(owner, chief)
  const quiet = (chief: string) => until(() => !m.overview('a').threads.find((t) => t.chief === chief)!.typing)
  return { m, store, jobs, events, list, quiet, write: (chief: string, text: string) => m.send('a', chief, text, randomUUID()) }
}

test('şef kendi kişiliğiyle yanıtlar, konuşma sonraki mesaja taşınır', async () => {
  const seen: ChatMessage[][] = []
  const e = engine((m) => { seen.push(structuredClone(m)); return say(`yanıt ${seen.length}`) })
  e.write('spark', 'selam')
  await e.quiet('spark')
  e.write('spark', 'devam')
  await e.quiet('spark')
  assert.deepEqual(e.list('spark').map((m) => [m.from, m.text]), [['user', 'selam'], ['spark', 'yanıt 1'], ['user', 'devam'], ['spark', 'yanıt 2']])
  assert.match(String(seen[0]![0]!.content), /Sen Spark\./)
  assert.ok(seen[1]!.some((m) => m.content === 'yanıt 1'))
  assert.equal(seen[1]!.filter((m) => m.role === 'system').length, 1)
})

test('aynı kimlikle yeniden gönderilen mesaj ikinci kez yazılmaz', async () => {
  let calls = 0
  const e = engine(() => { calls++; return say('ok') })
  const id = randomUUID()
  assert.equal(e.m.send('a', 'mins', 'x', id).duplicate, false)
  assert.equal(e.m.send('a', 'mins', 'x', id).duplicate, true)
  await e.quiet('mins')
  assert.equal(e.list('mins').length, 2)
  assert.equal(calls, 1)
})

test('yanıt yazılırken gelen mesaj da yanıtlanır, aynı anda tek yanıt yazılır', async () => {
  let open = 0, most = 0
  const e = engine(async (m) => { most = Math.max(most, ++open); await new Promise((r) => setTimeout(r, 15)); open--; return say(`>${lastUser(m)}`) })
  e.write('simo', 'bir')
  e.write('simo', 'iki')
  await e.quiet('simo')
  assert.equal(most, 1)
  assert.deepEqual(e.list('simo').filter((m) => m.from === 'simo').map((m) => m.text), ['>bir', '>iki'])
})

test('iş yalnız kullanıcı Başlat deyince açılır, iki basış tek iş açar', async () => {
  const e = engine((m) => (m.at(-1)!.role === 'tool' ? say('Kart hazır.') : call('propose_job', { title: 'Blog', task: 'Yazı yaz' })))
  e.write('spark', 'blog yaz')
  await e.quiet('spark')
  const p = e.list('spark').find((m) => m.kind === 'proposal')!
  assert.equal(p.state, 'open')
  assert.equal(e.jobs.length, 0)
  const r = await Promise.all([e.m.decide('a', 'spark', p.id, true), e.m.decide('a', 'spark', p.id, true)])
  assert.deepEqual(r, [true, false])
  assert.equal(e.jobs.length, 1)
  assert.match(e.jobs[0]!.task, /^Yazı yaz/)
  assert.equal(await e.m.decide('b', 'spark', p.id, true), false)
})

test('öneriden sonra "evet, başla" işi modele sormadan açar; başka söz açmaz', async () => {
  let calls = 0
  const e = engine((m) => { calls++; return lastUser(m) === 'blog yaz' && m.at(-1)!.role !== 'tool' ? call('propose_job', { title: 'Blog', task: 'Yaz' }) : say('tamam') })
  e.write('spark', 'blog yaz')
  await e.quiet('spark')
  e.write('spark', 'evet ama başlık kısa olsun')
  await e.quiet('spark')
  assert.equal(e.jobs.length, 0)
  const before = calls
  e.write('spark', 'Evet')
  await e.quiet('spark')
  // Araya başka söz girdi: "Evet" artık karta değil şefe gider.
  assert.equal(e.jobs.length, 0)
  assert.equal(calls, before + 1)
  e.write('spark', 'blog yaz')
  await e.quiet('spark')
  const mid = calls
  e.write('spark', 'Evet, başla')
  await until(() => e.jobs.length === 1)
  assert.equal(calls, mid)
  assert.deepEqual(e.list('spark').filter((m) => m.kind === 'proposal').map((m) => m.state), ['expired', 'accepted'])
})

test('SetGenie isteği doğru şefe iletir, şef kendi sohbetinden yazar; SetGenie iş açamaz', async () => {
  const tools: Record<string, string[]> = {}
  const e = engine((m, t) => {
    const who = /Sen (\S+)\./.exec(String(m[0]!.content))![1]!
    tools[who] = t
    if (who !== 'SetGenie') return say('Ben bakıyorum.')
    return m.at(-1)!.role === 'tool' ? say('Feili\'ye ilettim.') : call('hand_over', { chief: 'feili', request: 'Logo istiyor' })
  })
  e.write('cin', 'logo lazım')
  await until(() => e.list('feili').length === 2)
  await e.quiet('cin')
  assert.deepEqual(tools.SetGenie, ['set_reminder', 'cancel_reminder', 'hand_over'])
  assert.deepEqual(tools.Feili, ['set_reminder', 'cancel_reminder', 'propose_job'])
  assert.deepEqual(e.list('feili').map((m) => [m.from, m.kind]), [['cin', 'handoff'], ['feili', 'text']])
  assert.equal(e.list('cin').some((m) => m.kind === 'handoff' && m.chief === 'feili'), true)
  assert.equal(e.m.overview('a').threads.find((t) => t.chief === 'feili')!.unread, 2)
})

test('model hata verince sohbet kilitlenmez, yeniden deneme aynı mesajı yanıtlar', async (t) => {
  t.mock.method(console, 'warn', () => {})
  let fail = true
  const e = engine((m) => { if (fail) throw new Error('bağlantı yok'); return say(`>${lastUser(m)}`) })
  e.write('shann', 'kaç kişi')
  await e.quiet('shann')
  assert.equal(e.list('shann').at(-1)!.kind, 'error')
  assert.doesNotMatch(e.list('shann').at(-1)!.text, /bağlantı yok/)
  fail = false
  await e.m.reply('a', 'shann')
  assert.equal(e.list('shann').at(-1)!.text, '>kaç kişi')
})

test('kullanıcılar birbirinin sohbetini ve olaylarını görmez', async () => {
  const e = engine(() => say('gizli'))
  const other: MessengerEvent[] = []
  e.m.subscribe('b', (x) => other.push(x))
  e.write('turin', 'selam')
  await e.quiet('turin')
  assert.equal(other.length, 0)
  assert.equal(e.list('turin', 'b').length, 0)
  assert.equal(e.m.overview('b').threads.every((t) => t.last === null), true)
})

test('okunmamış sayısı okuyunca sıfırlanır', async () => {
  const e = engine(() => say('merhaba'))
  e.write('hope', 'selam')
  await e.quiet('hope')
  const unread = () => e.m.overview('a').threads.find((t) => t.chief === 'hope')!.unread
  assert.equal(unread(), 1)
  e.m.read('a', 'hope', 99)
  assert.equal(unread(), 0)
})

test('sohbetler diskten geri gelir, yarım satır okumayı bozmaz', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mesaj-'))
  const store = await MessengerStore.load(dir)
  const e = engine((m) => (m.at(-1)!.role === 'tool' ? say('kart') : call('propose_job', { title: 'T', task: 'G' })), { store })
  e.write('samu', 'oyun')
  await e.quiet('samu')
  await e.m.decide('a', 'samu', e.list('samu').find((m) => m.kind === 'proposal')!.id, false)
  await store.flush()
  const [name] = await readdir(dir)
  assert.doesNotMatch(name!, /^a$/)
  await appendFile(join(dir, name!, 'samu.jsonl'), '{"id":"yarım')
  const back = await MessengerStore.load(dir)
  assert.deepEqual(back.messages('a', 'samu'), e.list('samu'))
  assert.equal(back.messages('a', 'samu').find((m) => m.kind === 'proposal')!.state, 'declined')
})

test('sunucu yeniden başlayınca yarım yanıt ve yarım iş sohbete yazılır', async () => {
  const store = MessengerStore.memory()
  store.append('a', 'mins', { from: 'user', kind: 'text', text: 'araştır' })
  store.box('a').state.jobs.push({ id: 'j1', chief: 'spark', title: 'Blog', status: 'running', at: '', progress: null } satisfies MessengerJob)
  store.append('a', 'spark', { from: 'spark', kind: 'approval', text: 'onay', jobId: 'j1', state: 'open', approval: { id: 'o1', jobId: 'j1', action: 'x', reason: 'y' } })
  const e = engine(() => say('x'), { store, jobStatus: async () => 'failed' })
  await e.m.recover()
  assert.equal(e.list('mins').at(-1)!.kind, 'error')
  const spark = e.list('spark')
  assert.equal(spark[0]!.state, 'expired')
  assert.deepEqual([spark[1]!.kind, spark[1]!.jobStatus], ['job', 'failed'])
  assert.equal(e.m.overview('a').jobs[0]!.status, 'failed')
})

test('hafıza etiketi akan yanıtta görünmez', () => {
  let out = ''
  const s = hideTags((t) => { out += t })
  for (const p of ['Not ald', 'ım. <ha', 'fiza>- [kimlik/3] x</hafiza>']) s.push(p)
  assert.equal(out, 'Not aldım. ')
  s.reset()
  s.push('a < b ve <b>')
  assert.equal(out, 'Not aldım. a < b ve <b>')
})

async function api(reply: Reply, extra: object = {}) {
  const r = createApp({
    registry, model: model(reply), sandbox: { run: async () => ({ exitCode: 0, stdout: '', stderr: '' }) },
    jobsDir: await mkdtemp(join(tmpdir(), 'jobs-')), allowedOrigins: [], ...extra,
  })
  const json = (method: string, path: string, body?: object) => r.app.request(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) })
  const chat = async (chief: string) => ((await (await json('GET', `/api/messenger/chats/${chief}`)).json()) as { messages: MessengerMessage[] }).messages
  return { ...r, json, chat }
}
const isJob = (m: ChatMessage[]) => /Setüstü AI Studio'da çalışan bir ajansın/.test(String(m[0]!.content))

test('uçtan uca: öneri, iş, sohbetten onay, rapor ve sürdürme', async () => {
  const prompts: ChatMessage[][] = []
  const a = await api((m) => {
    prompts.push(structuredClone(m))
    const tool = m.at(-1)!.role === 'tool'
    if (isJob(m)) return tool || lastUser(m) === 'Kısalt' ? say('RAPOR: bitti') : call('request_approval', { action: 'Yayınla', reason: 'hazır' })
    if (tool) return say('Kart hazır.')
    if (lastUser(m) === 'kısalt') return call('propose_job', { title: 'Kısaltma', task: 'Kısalt', continue_job: true })
    return lastUser(m) === 'nasıl oldu' ? say('İyi.') : call('propose_job', { title: 'Yazı', task: 'Yazı yaz' })
  }, { persistence: await filePersistence(await mkdtemp(join(tmpdir(), 'state-'))), memory: MemoryStore.memory() })
  const send = (text: string) => a.json('POST', '/api/messenger/chats/spark', { text, id: randomUUID() })
  assert.equal((await send('yazı yaz')).status, 201)
  await until(async () => (await a.chat('spark')).at(-1)?.text === 'Kart hazır.')
  const p = (await a.chat('spark')).find((m) => m.kind === 'proposal')!
  assert.equal((await a.json('POST', `/api/messenger/chats/spark/proposals/${p.id}`, { accept: true })).status, 200)
  assert.equal((await a.json('POST', `/api/messenger/chats/spark/proposals/${p.id}`, { accept: true })).status, 409)
  await until(async () => (await a.chat('spark')).some((m) => m.kind === 'approval'))
  const ask = (await a.chat('spark')).find((m) => m.kind === 'approval')!
  assert.equal(ask.approval!.action, 'Yayınla')
  assert.equal((await a.json('POST', `/api/approvals/${ask.approval!.id}`, { approved: true })).status, 200)
  await until(async () => (await a.chat('spark')).some((m) => m.kind === 'job'))
  const list = await a.chat('spark')
  assert.equal(list.find((m) => m.kind === 'approval')!.state, 'accepted')
  assert.deepEqual([list.at(-1)!.text, list.at(-1)!.jobStatus], ['RAPOR: bitti', 'done'])
  const over = async () => (await (await a.json('GET', '/api/messenger')).json()) as MessengerOverview
  assert.equal((await over()).jobs[0]!.status, 'done')
  const job = (await a.store.get(list.at(-1)!.jobId!))!
  assert.equal(job.permission, 'auto')

  await send('nasıl oldu')
  await until(async () => (await a.chat('spark')).at(-1)?.text === 'İyi.')
  assert.ok(prompts.at(-1)!.some((m) => m.role === 'system' && String(m.content).includes('RAPOR: bitti')))

  await send('kısalt')
  await until(async () => (await a.chat('spark')).filter((m) => m.kind === 'proposal').length === 2)
  await until(async () => !(await over()).threads.find((t) => t.chief === 'spark')!.typing)
  await send('evet')
  await until(async () => (await a.chat('spark')).filter((m) => m.kind === 'job').length === 2)
  assert.equal((await over()).jobs.length, 1)
  assert.equal((await a.store.list(10)).length, 1)

  assert.equal((await a.json('DELETE', `/api/jobs/${job.id}`)).status, 200)
  assert.equal((await over()).jobs.length, 0)
  assert.equal((await a.json('DELETE', '/api/messenger/chats/spark')).status, 200)
  assert.equal((await a.chat('spark')).length, 0)
})

test('durdurulan iş sohbette durduruldu görünür', async () => {
  const a = await api((m) => (isJob(m) ? call('request_approval', { action: 'x', reason: 'y' }) : m.at(-1)!.role === 'tool' ? say('kart') : call('propose_job', { title: 'T', task: 'G' })))
  await a.json('POST', '/api/messenger/chats/mins', { text: 'x', id: randomUUID() })
  await until(async () => (await a.chat('mins')).at(-1)?.text === 'kart')
  await a.json('POST', '/api/messenger/chats/mins', { text: 'başla', id: randomUUID() })
  await until(async () => (await a.chat('mins')).some((m) => m.kind === 'approval'))
  const id = (await a.chat('mins')).find((m) => m.kind === 'approval')!.jobId!
  await a.json('POST', `/api/jobs/${id}/stop`)
  await until(async () => (await a.chat('mins')).at(-1)?.jobStatus === 'cancelled')
  assert.equal((await a.chat('mins')).find((m) => m.kind === 'approval')!.state, 'declined')
})

test('geçersiz istekler ve bilinmeyen şef reddedilir', async () => {
  const a = await api(() => say('x'))
  assert.equal((await a.json('GET', '/api/messenger/chats/yok')).status, 404)
  assert.equal((await a.json('POST', '/api/messenger/chats/yok/retry')).status, 404)
  assert.equal((await a.json('POST', '/api/messenger/chats/spark', { text: '  ', id: randomUUID() })).status, 400)
  assert.equal((await a.json('POST', '/api/messenger/chats/spark', { text: 'x', id: 'kısa' })).status, 400)
  assert.equal((await a.json('POST', '/api/messenger/chats/spark', { text: 'x'.repeat(8001), id: randomUUID() })).status, 400)
  const over = (await (await a.json('GET', '/api/messenger')).json()) as MessengerOverview
  assert.equal(over.threads.length, ROOMS.length)
})

test('departman sohbetini o departmanın şefi yanıtlar; bire bir sohbetine karışmaz', async () => {
  for (const [department, name] of Object.entries(DEPARTMENTS)) {
    const lead = CHIEFS.find((c) => c.group === department)!
    const room = `ekip-${department}`
    let system = '', group = ''
    const e = engine((m) => { system = String(m[0]!.content); return m.at(-1)!.role === 'tool' ? say('Kart hazır.') : call('propose_job', { title: 'T', task: 'G' }) }, {
      skills: (g) => { group = g; return [`beceri-${g}`] },
      specialists: [{ id: 'u1', name: 'Uzman Bir', role: 'r', department }, { id: 'u2', name: 'Başka Uzman', role: 'r', department: 'yok' }],
      startJob: (_o, _t, _task, d) => { assert.equal(d, department); return { id: 'is-1', status: 'queued', createdAt: '' } as Job },
    })
    e.write(room, 'merhaba')
    await e.quiet(room)
    assert.deepEqual(e.list(room).map((m) => m.from), ['user', lead.id, lead.id])
    assert.equal(e.list(lead.id).length, 0)
    assert.equal(group, department)
    assert.ok(system.includes(`Sen ${lead.name}.`) && system.includes(`${name} departmanının ortak sohbetindesin`) && system.includes(`beceri-${department}`))
    assert.ok(system.includes('Uzman Bir') && !system.includes('Başka Uzman'))
    assert.equal(await e.m.decide('a', room, e.list(room).find((m) => m.kind === 'proposal')!.id, true), true)
    assert.equal(e.m.overview('a').jobs[0]!.chief, room)
  }
})

test('departman sohbeti yeniden başlatmadan sonra okunur', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mesaj-'))
  const store = await MessengerStore.load(dir)
  const e = engine(() => say('yanıt'), { store })
  e.write('ekip-design', 'selam')
  await e.quiet('ekip-design')
  await store.flush()
  assert.deepEqual((await MessengerStore.load(dir)).messages('a', 'ekip-design').map((m) => m.text), ['selam', 'yanıt'])
})

const writer: SpecialistEntry = { id: 'yazar', name: 'Metin yazarı', role: 'Metin', department: 'content', skills: ['blog-writing'], write: true, shell: false, web: false, body: 'ROL-YAZAR' }
const checker: SpecialistEntry = { ...writer, id: 'denetci', name: 'Denetçi', write: false, body: 'ROL-DENETCI' }
const isExpert = (m: ChatMessage[]) => /ROL-/.test(String(m[0]!.content))

/** Departman sohbetinden işi açar ve bitmesini bekler. */
async function teamJob(job: Reply, extra: object = {}, room = 'ekip-content') {
  const a = await api((m, t) => (isJob(m) ? job(m, t) : m.at(-1)!.role === 'tool' ? say('Kart hazır.') : call('propose_job', { title: 'Yazı', task: 'Yazı yaz' })), { specialists: [writer, checker], ...extra })
  await a.json('POST', `/api/messenger/chats/${room}`, { text: 'yaz', id: randomUUID() })
  await until(async () => (await a.chat(room)).at(-1)?.text === 'Kart hazır.')
  await a.json('POST', `/api/messenger/chats/${room}`, { text: 'başla', id: randomUUID() })
  await until(async () => (await a.chat(room)).some((m) => m.kind === 'job'))
  const list = await a.chat(room)
  const sub = (await a.store.subscribe(list.at(-1)!.jobId!, () => {}))!
  sub.unsubscribe()
  return { ...a, list, past: sub.past as JobEvent[], job: (await a.store.get(list.at(-1)!.jobId!))! }
}

test('uzman yalnız işin alt adımı olarak konuşur; sohbetteki her uzmanın iş kaydında karşılığı var', async () => {
  const tools: Record<string, string[]> = {}
  const r = await teamJob((m, t) => {
    if (isExpert(m)) {
      tools[String(m[0]!.content).match(/ROL-\w+/)![0]] = t
      if (/ROL-YAZAR/.test(String(m[0]!.content)) && m.at(-1)!.role !== 'tool') return call('write_file', { path: 'yazi.md', content: 'metin' })
      return say(/ROL-YAZAR/.test(String(m[0]!.content)) ? 'Yazdım: yazi.md' : 'Denetledim')
    }
    const done = m.filter((x) => x.role === 'tool').length
    return done === 0 ? call('ask_specialist', { specialist: 'yazar', task: 'Metni yaz' }) : done === 1 ? call('ask_specialist', { specialist: 'denetci', task: 'Denetle' }) : say('Şefin raporu')
  })
  assert.deepEqual(r.list.filter((m) => m.kind === 'specialist' || m.kind === 'job').map((m) => [m.from, m.text]), [['yazar', 'Yazdım: yazi.md'], ['denetci', 'Denetledim'], ['spark', 'Şefin raporu']])
  assert.deepEqual(r.list.at(-1)!.files, ['yazi.md'])
  const events = r.past.filter((e) => e.type === 'specialist')
  assert.deepEqual(events.map((e) => [e.id, e.state]), [['yazar', 'started'], ['yazar', 'done'], ['denetci', 'started'], ['denetci', 'done']])
  for (const m of r.list.filter((x) => x.kind === 'specialist')) assert.ok(events.some((e) => e.id === m.from && e.state === 'done' && e.text === m.text))
  assert.ok(tools['ROL-YAZAR']!.includes('write_file') && !tools['ROL-DENETCI']!.includes('write_file'))
  for (const t of Object.values(tools)) for (const no of ['ask_specialist', 'update_plan', 'run_script', 'open_url']) assert.ok(!t.includes(no), no)
  // Uzmanların model çağrıları işin toplamına girer: şef 3, yazar 2, denetçi 1.
  assert.equal(r.job.usage.promptTokens, 6)
  assert.equal(r.job.department, 'content')
  const over = (await (await r.json('GET', '/api/messenger')).json()) as MessengerOverview
  assert.equal(over.jobs[0]!.working, undefined)
  assert.deepEqual(over.specialists.map((s) => Object.keys(s).sort()), [['department', 'id', 'name', 'role'], ['department', 'id', 'name', 'role']])
})

test('bitiremeyen uzman bitirdi görünmez; onay isteği uzmandan da kullanıcıya gelir', async () => {
  const r = await teamJob((m) => {
    if (isExpert(m)) return { ...say(''), content: null }
    return m.at(-1)!.role === 'tool' ? say(String(m.at(-1)!.content).startsWith('HATA') ? 'Uzman bitiremedi' : 'yanlış') : call('ask_specialist', { specialist: 'yazar', task: 'x' })
  })
  assert.deepEqual(r.list.filter((m) => m.kind === 'specialist').map((m) => m.jobStatus), ['failed'])
  assert.equal(r.list.at(-1)!.text, 'Uzman bitiremedi')

  const a = await api((m) => {
    if (isExpert(m)) return m.at(-1)!.role === 'tool' ? say(String(m.at(-1)!.content).slice(0, 10)) : call('request_approval', { action: 'Yayınla', reason: 'hazır' })
    if (isJob(m)) return m.at(-1)!.role === 'tool' ? say('bitti') : call('ask_specialist', { specialist: 'yazar', task: 'x' })
    return m.at(-1)!.role === 'tool' ? say('Kart hazır.') : call('propose_job', { title: 'Y', task: 'Y' })
  }, { specialists: [writer] })
  const room = 'ekip-content'
  await a.json('POST', `/api/messenger/chats/${room}`, { text: 'yaz', id: randomUUID() })
  await until(async () => (await a.chat(room)).at(-1)?.text === 'Kart hazır.')
  await a.json('POST', `/api/messenger/chats/${room}`, { text: 'başla', id: randomUUID() })
  await until(async () => (await a.chat(room)).some((m) => m.kind === 'approval'))
  const over = (await (await a.json('GET', '/api/messenger')).json()) as MessengerOverview
  assert.equal(over.jobs[0]!.working, 'yazar')
  await a.json('POST', `/api/approvals/${(await a.chat(room)).find((m) => m.kind === 'approval')!.approval!.id}`, { approved: false })
  await until(async () => (await a.chat(room)).some((m) => m.kind === 'job'))
  assert.match((await a.chat(room)).find((m) => m.kind === 'specialist')!.text, /^REDDEDİLDİ/)
})

test('uzman işin harcama tavanını aşamaz', async () => {
  let expert = 0
  const r = await teamJob((m) => {
    if (isExpert(m)) { expert++; return { ...call('read_file', { path: 'yok.md' }), promptTokens: 40 } }
    return m.at(-1)!.role === 'tool' ? { ...call('read_file', { path: 'yok.md' }), promptTokens: 10 } : { ...call('ask_specialist', { specialist: 'yazar', task: 'x' }), promptTokens: 10 }
  }, { tokenBudget: 100 })
  assert.equal(expert, 3)
  assert.equal(r.list.at(-1)!.jobStatus, 'failed')
  assert.equal(r.list.find((m) => m.kind === 'specialist')!.jobStatus, 'failed')
})

test('bire bir sohbetten açılan iş uzman çalıştırmaz', async () => {
  let tools: string[] = []
  const r = await teamJob((_m, t) => { tools = t; return say('bitti') }, {}, 'spark')
  assert.ok(!tools.includes('ask_specialist'))
  assert.equal(r.job.department, null)
})

test('rapordaki bilgi hafızaya yalnız karttaki onayla ve görünen hâliyle yazılır', async () => {
  const saved: string[] = []
  const e = engine((m) => (m.at(-1)!.role === 'tool' ? say('Kartta.') : call('propose_memory', { facts: [{ text: 'Setüstü  TypeScript kullanıyor.', category: 'iş' }, { text: ' ', category: 'iş' }] })),
    { remember: async (owner, facts) => { saved.push(...facts.map((f) => `${owner}:${f.text}`)) } })
  const card = () => e.list('lovela').findLast((m) => m.kind === 'memory')!
  e.write('lovela', 'bunları hatırla')
  await e.quiet('lovela')
  assert.deepEqual([card().state, card().text, saved.length], ['open', 'Setüstü TypeScript kullanıyor.', 0])
  await e.m.decide('a', 'lovela', card().id, false)
  assert.equal(await e.m.decide('a', 'lovela', card().id, true), false)
  assert.deepEqual(saved, [])
  e.write('lovela', 'yine de hatırla')
  await e.quiet('lovela')
  e.write('lovela', 'Evet, kaydet')
  await until(() => saved.length > 0)
  assert.deepEqual([saved, card().state], [['a:Setüstü TypeScript kullanıyor.'], 'accepted'])
})

test('şirket verisi: araç sohbette ve toplantıda çalışır, durum notu sistem metnine girer', async () => {
  const read: string[] = []
  const systems: string[] = []
  const e = engine((m, tools) => {
    systems.push(String(m[0]!.content))
    if (!tools.includes('setproject_company_overview')) return say('simo')
    const last = m.at(-1)!
    return last.role === 'tool' ? say(`${String(last.content)} müşterin var.`) : call('setproject_company_overview', {})
  }, { companyData: async (owner) => ({ note: 'Şirket verisi notu', tools: [{ name: 'setproject_company_overview', description: 'd', parameters: { type: 'object', properties: {} }, run: async () => { read.push(owner); return '3' } }] }) })
  e.write('simo', 'Kaç müşterimiz var?')
  await e.quiet('simo')
  assert.equal(e.list('simo').at(-1)!.text, '3 müşterin var.')
  assert.match(systems[0]!, /Şirket verisi notu/)

  const meeting = e.m.meet('a', { id: randomUUID(), topic: 'Müşteriler', members: ['simo', 'spark'] })!
  await until(() => e.list(meeting.id).filter((m) => m.text === '3 müşterin var.').length === 2)
  assert.deepEqual(read, ['a', 'a', 'a'])
})
