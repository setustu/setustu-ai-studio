import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chiefById, type Job, type JobEvent, type MessengerEvent, type MessengerMessage } from '@setustu/shared'
import type { ChatMessage, ChatResult, ModelClient } from '@setustu/agent'
import { createApp } from '../app.ts'
import { Messenger, type MessengerDeps } from './engine.ts'
import { mentions, picked, transcript, withoutName } from './meeting.ts'
import { MessengerStore } from './store.ts'

const until = async (f: () => boolean) => {
  for (let i = 0; i < 400; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 5)) }
  assert.fail('beklenen durum oluşmadı')
}
const say = (content: string): ChatResult => ({ content, toolCalls: [], promptTokens: 1, completionTokens: 1, costUsd: 0 })
const minutes = (args: object): ChatResult => ({ ...say(''), content: null, toolCalls: [{ id: 'x', name: 'write_minutes', arguments: JSON.stringify(args) }] })
const people = (...ids: string[]) => ids.map((id) => chiefById(id)!)

type Kind = 'speak' | 'pick' | 'minutes'
interface Call { kind: Kind; who: string; user: string }
/** Sahte model: çağrıları türüne göre sayar. */
function setup(reply: (c: Call, n: number) => ChatResult | Promise<ChatResult> = (c) => (c.kind === 'speak' ? say(`${c.who} konuştu`) : c.kind === 'pick' ? say('simo') : minutes({ summary: 'Özet', decisions: ['Karar bir'], open: [], jobs: [{ chief: 'spark', title: 'Duyuru', task: 'Duyuru yaz' }, { chief: 'yok', title: 'x', task: 'y' }] })), over: Partial<MessengerDeps> = {}) {
  const calls: Call[] = []
  const model: ModelClient = { chat: async ({ messages, tools }) => {
    const system = String(messages[0]!.content), user = String(messages.findLast((m: ChatMessage) => m.role === 'user')?.content)
    const c: Call = { kind: tools.some((t) => t.name === 'write_minutes') ? 'minutes' : system.startsWith('Bir toplantıda') ? 'pick' : 'speak', who: /Sen (\S+)\./.exec(system)?.[1] ?? '', user }
    calls.push(c)
    return reply(c, calls.length)
  } }
  const store = over.store ?? MessengerStore.memory()
  const jobs: string[] = [], notices: string[] = []
  const m = new Messenger({
    store, model, skills: () => [],
    startJob: (_o, title) => { jobs.push(title); return { id: `is-${jobs.length}`, status: 'queued', createdAt: new Date().toISOString() } as Job },
    continueJob: async () => true, jobStatus: async () => 'running', withMemory: (s) => s,
    limits: () => ({ tokenBudget: 1_000_000 }), compact: { maxTokens: 48_000, keepTokens: 12_000 },
    notifier: { notify: (_o, n) => { notices.push(n.text) }, digestDue: () => false, owners: () => [] }, ...over,
  })
  const events: MessengerEvent[] = []
  m.subscribe('a', (e) => events.push(e))
  const open = (members = ['spark', 'simo', 'mins'], id = randomUUID()) => m.meet('a', { id, topic: 'Yeni hizmet duyurusu', members })!
  const list = (id: string) => store.messages('a', id)
  const quiet = (id: string) => until(() => !m.overview('a').threads.find((t) => t.chief === id)?.typing)
  const from = (id: string) => list(id).map((x) => x.from)
  return { m, store, calls, jobs, notices, events, open, list, quiet, from }
}

test('açılışta herkes bir kez, sırayla konuşur ve öncekileri görür', async () => {
  const e = setup()
  const { id } = e.open()
  await e.quiet(id)
  assert.deepEqual(e.from(id), ['spark', 'simo', 'mins'])
  assert.deepEqual(e.calls.map((c) => c.kind), ['speak', 'speak', 'speak'])
  assert.doesNotMatch(e.calls[0]!.user, /konuştu/)
  assert.match(e.calls[2]!.user, /Spark: Spark konuştu[\s\S]*Simo: Simo konuştu/)
  assert.deepEqual(e.events.flatMap((x) => (x.type === 'typing' && x.who ? [x.who] : [])), ['spark', 'simo', 'mins'])
  // Tur bitince tek bildirim.
  assert.deepEqual(e.notices, ['Mins konuştu'])
})

test('aynı kimlikle ikinci istek yeni toplantı açmaz', async () => {
  const e = setup()
  const id = randomUUID()
  assert.equal(e.open(undefined, id).id, e.open(undefined, id).id)
  await e.quiet(`toplanti-${id}`)
  assert.equal(e.calls.length, 3)
})

test('adı anılan yanıtlar; ad yoksa bir seçim ve bir yanıt çağrısı yapılır', async () => {
  const e = setup()
  const { id } = e.open()
  await e.quiet(id)
  e.m.send('a', id, '@Mins bunu nasıl ölçeriz?', randomUUID())
  await e.quiet(id)
  assert.deepEqual(e.calls.slice(3).map((c) => [c.kind, c.who]), [['speak', 'Mins']])
  e.m.send('a', id, 'Peki bütçe?', randomUUID())
  await e.quiet(id)
  assert.deepEqual(e.calls.slice(4).map((c) => [c.kind, c.who]), [['pick', ''], ['speak', 'Simo']])
  assert.ok(e.m.round('a', id))
  await e.quiet(id)
  assert.deepEqual(e.calls.slice(6).map((c) => c.who), ['Spark', 'Simo', 'Mins'])
})

test('tur sürerken yazılan mesajı sıradaki görür, ayrıca seçim yapılmaz', async () => {
  let id = ''
  const e: ReturnType<typeof setup> = setup((c, n) => { if (n === 1) e.m.send('a', id, 'Bütçe küçük', randomUUID()); return say(`${c.who} konuştu`) })
  const uuid = randomUUID()
  id = `toplanti-${uuid}`
  e.open(['spark', 'simo'], uuid)
  await e.quiet(id)
  assert.deepEqual(e.calls.map((c) => c.kind), ['speak', 'speak'])
  assert.match(e.calls[1]!.user, /Kullanıcı: Bütçe küçük/)
})

test('bitince özet ve iş kartları çıkar, onaysız iş açılmaz; iş yapanın adıyla sürer', async () => {
  const e = setup()
  const { id } = e.open(['spark', 'simo'])
  await e.quiet(id)
  assert.ok(e.m.end('a', id))
  await e.quiet(id)
  const [sum, card, ...rest] = e.list(id).slice(2) as [MessengerMessage, MessengerMessage]
  assert.equal(rest.length, 0)
  assert.equal(sum.from, 'cin')
  assert.match(sum.text, /Özet[\s\S]*Kararlar[\s\S]*- Karar bir/)
  assert.deepEqual([card.kind, card.from, card.state], ['proposal', 'spark', 'open'])
  assert.ok(e.m.overview('a').meetings[0]!.endedAt)
  assert.deepEqual(e.jobs, [])
  // Düz "evet" toplantıda iş açmaz, toplantıyı yeniden açar.
  e.m.send('a', id, 'evet', randomUUID())
  await e.quiet(id)
  assert.deepEqual(e.jobs, [])
  assert.equal(e.m.overview('a').meetings[0]!.endedAt, null)
  await e.m.decide('a', id, card.id, true)
  assert.deepEqual(e.jobs, ['Duyuru'])
  const job = { id: 'is-1' } as Job
  e.m.onJobEvent(job, { type: 'message', role: 'assistant', content: 'Rapor' } as JobEvent)
  e.m.onJobEvent(job, { type: 'status', status: 'done' } as JobEvent)
  const done = e.list(id).at(-1)!
  assert.deepEqual([done.kind, done.from, done.text], ['job', 'spark', 'Rapor'])
})

test('hata olunca kimse atlanmaz: yeniden deneme kaldığı kişiden sürer, bozuk özet işi bitirmez', async (t) => {
  t.mock.method(console, 'warn', () => {})
  let broken = true
  const e = setup((c, n) => {
    if (n === 2) throw new Error('kapalı')
    if (c.kind === 'minutes' && broken) { broken = false; return say('özet') }
    return c.kind === 'minutes' ? minutes({ summary: 'Tamam', decisions: [], open: [], jobs: [] }) : say(`${c.who} konuştu`)
  })
  const { id } = e.open()
  await e.quiet(id)
  assert.deepEqual(e.list(id).map((x) => [x.from, x.kind]), [['spark', 'text'], ['simo', 'error']])
  void e.m.reply('a', id)
  await e.quiet(id)
  assert.deepEqual(e.list(id).filter((x) => x.kind === 'text').map((x) => x.from), ['spark', 'simo', 'mins'])
  e.m.end('a', id)
  await e.quiet(id)
  assert.equal(e.list(id).at(-1)!.kind, 'error')
  assert.equal(e.m.overview('a').meetings[0]!.endedAt, null)
  void e.m.reply('a', id)
  await e.quiet(id)
  assert.equal(e.list(id).at(-1)!.text, 'Tamam')
})

test('toplantı diskten geri gelir, yarım kalan sıra sürdürülür; silinince işin haberi yapana gider', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'toplanti-'))
  const first = setup(undefined, { store: await MessengerStore.load(dir) })
  const { id } = first.open(['spark', 'simo'])
  await first.quiet(id)
  first.m.end('a', id)
  await first.quiet(id)
  await first.m.decide('a', id, first.list(id).at(-1)!.id, true)
  first.store.box('a').state.meetings[0]!.queue = ['simo']
  first.store.saveState('a')
  await first.store.flush()

  const e = setup(undefined, { store: await MessengerStore.load(dir) })
  await e.m.recover()
  assert.match(e.list(id).at(-1)!.text, /yarıda kaldı/)
  void e.m.reply('a', id)
  await e.quiet(id)
  assert.equal(e.list(id).at(-1)!.from, 'simo')
  assert.ok(e.m.clear('a', id))
  assert.deepEqual(e.m.overview('a').meetings, [])
  e.m.onJobEvent({ id: 'is-1' } as Job, { type: 'status', status: 'done' } as JobEvent)
  assert.equal(e.list('spark').at(-1)!.kind, 'job')
  assert.equal(e.list(id).length, 0)
  await e.store.flush()
  assert.equal((await MessengerStore.load(dir)).messages('a', id).length, 0)
})

test('başkasının toplantısına erişilemez, geçersiz istek reddedilir', async () => {
  const e = setup()
  const { id } = e.open()
  await e.quiet(id)
  assert.equal(e.m.room('b', id), undefined)
  assert.equal(e.m.round('b', id), false)
  assert.equal(e.m.end('b', id), false)

  const { app } = createApp({ model: { chat: async () => say('ok') }, registry: { list: () => [], get: () => undefined, body: async () => '' }, allowedOrigins: [] } as unknown as Parameters<typeof createApp>[0])
  const post = (path: string, body: object) => app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const meet = (members: string[], topic = 'Konu') => post('/api/messenger/meetings', { id: randomUUID(), topic, members })
  for (const members of [['spark'], ['spark', 'spark'], ['spark', 'cin'], ['spark', 'yok'], ['spark', 'simo', 'mins', 'feili', 'shann', 'samu']]) assert.equal((await meet(members)).status, 400)
  assert.equal((await meet(['spark', 'simo'], ' ')).status, 400)
  const r = await meet(['spark', 'simo'])
  assert.equal(r.status, 201)
  const made = await r.json() as { id: string }
  assert.equal((await app.request(`/api/messenger/chats/${made.id}`)).status, 200)
  assert.equal((await app.request(`/api/messenger/chats/toplanti-${randomUUID()}`)).status, 404)
  assert.equal((await post(`/api/messenger/meetings/toplanti-${randomUUID()}/round`, {})).status, 404)
})

test('seslenme, seçim ve döküm', () => {
  const m = people('spark', 'simo', 'mccart')
  assert.deepEqual(mentions("Simo'ya katılıyorum, spark sen ne dersin", m), ['simo', 'spark'])
  assert.deepEqual(mentions('SIMO bakar mısın', m), ['simo'])
  assert.deepEqual(mentions('@McCart, Spark haklı mı?', m), ['mccart'])
  assert.deepEqual(mentions('@herkes ne diyor', m), ['spark', 'simo', 'mccart'])
  assert.deepEqual(mentions('sparkling ve a@spark.com', m), [])
  const msg = (seq: number, from: string, text: string): MessengerMessage => ({ id: `${seq}`, seq, at: '', from, kind: 'text', text })
  assert.equal(picked('**simo**', m, []), 'simo')
  assert.equal(picked('bilmiyorum', m, [msg(1, 'mccart', 'x')]), 'mccart')
  assert.equal(picked('', m, []), 'spark')
  const t = transcript('Konu', [msg(1, 'user', 'eski'), msg(2, 'spark', 'orta'), msg(3, 'user', 'yeni')], 30)
  assert.doesNotMatch(t, /eski/)
  assert.match(t, /önceki 1 mesaj çıkarıldı[\s\S]*Kullanıcı: yeni/)
  assert.equal(withoutName('Spark', '**Spark:** selam'), 'selam')
})

test('iş başlatamayan kullanıcıda toplantı özeti yazılır, iş kartı çıkmaz', async () => {
  const e = setup(undefined, { mayWork: () => false })
  const { id } = e.open()
  await e.quiet(id)
  e.m.end('a', id)
  await until(() => !!e.m.overview('a').meetings.find((x) => x.id === id)?.endedAt)
  assert.ok(e.list(id).some((x) => /Özet/.test(x.text)))
  assert.ok(!e.list(id).some((x) => x.kind === 'proposal'))
})
