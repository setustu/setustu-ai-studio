import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, randomUUID, verify } from 'node:crypto'
import { mkdtemp, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MessengerPrefs, type MessengerMessage, type MessengerSettings, type AccountDevice } from '@setustu/shared'
import type { ChatResult, ModelClient } from '@setustu/agent'
import type { Registry } from '@setustu/skills'
import { createApp } from '../app.ts'
import { AuthStore, COOKIE, deviceName } from '../auth.ts'
import { Messenger, type MessengerDeps } from './engine.ts'
import { inQuiet, localTime, Notifier, NotifyStore, type NotifierDeps } from './notify.ts'
import { MessengerStore } from './store.ts'
import { encrypt, isPushService, vapidHeader, vapidKeys } from './webpush.ts'

const wait = (ms = 15) => new Promise((r) => setTimeout(r, ms))
const until = async (f: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 400; i++) { if (await f()) return; await wait(5) }
  assert.fail('beklenen durum oluşmadı')
}
/** Tarayıcının yerini tutar: abonelik üretir, gelen bildirimi çözer. */
function phone(name: string) {
  const e = createECDH('prime256v1')
  e.generateKeys()
  const auth = randomBytes(16)
  return {
    sub: { endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, keys: { p256dh: e.getPublicKey('base64url'), auth: auth.toString('base64url') } },
    open(body: Uint8Array): Record<string, unknown> {
      const b = Buffer.from(body)
      const theirs = b.subarray(21, 86)
      const key = Buffer.from(hkdfSync('sha256', e.computeSecret(theirs), auth, Buffer.concat([Buffer.from('WebPush: info\0'), e.getPublicKey(), theirs]), 32))
      const part = (info: string, n: number) => Buffer.from(hkdfSync('sha256', key, b.subarray(0, 16), info, n))
      const d = createDecipheriv('aes-128-gcm', part('Content-Encoding: aes128gcm\0', 16), part('Content-Encoding: nonce\0', 12))
      d.setAuthTag(b.subarray(-16))
      return JSON.parse(Buffer.concat([d.update(b.subarray(86, -16)), d.final()]).subarray(0, -1).toString('utf8')) as Record<string, unknown>
    },
  }
}

const NOON = Date.parse('2026-12-27T09:00:00Z') // İstanbul 12:00
function notifier(over: Partial<NotifierDeps> = {}) {
  const p = phone('a')
  const clock = { now: NOON }
  const got: Record<string, unknown>[] = []
  const urls: string[] = []
  const reply = { status: 201 }
  const n = new Notifier({
    store: NotifyStore.memory(), alive: () => true, unread: () => 3, subject: 'https://ornek.test', waitMs: 1, now: () => clock.now,
    fetch: (async (u: string, init: RequestInit) => { urls.push(u); if (reply.status < 300) got.push(p.open(init.body as Uint8Array)); return new Response(null, { status: reply.status }) }) as typeof fetch, ...over,
  })
  n.subscribe('a', 's1', p.sub)
  const send = async (chief: string, kind: 'approval' | 'reply' | 'event', text = 'gizli içerik') => { n.notify('a', { chief, kind, text, read: () => false }); await wait() }
  return { n, got, urls, reply, clock, send, prefs: (x: Partial<MessengerPrefs>) => n.setPrefs('a', { ...n.prefs('a'), ...x }) }
}

test('şifreleme RFC 8291 örneğiyle birebir aynı', () => {
  const body = encrypt(
    { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
    'When I grow up, I want to be a watermelon', { privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', salt: 'DGv6ra1nlYgDCS1FRnbzlw' })
  assert.equal(body.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN')
})

test('sunucu kimliği doğru imzalanır, servis adresine bağlıdır', () => {
  const k = vapidKeys()
  const [, t, key] = /^vapid t=([^,]+), k=(.+)$/.exec(vapidHeader('https://web.push.apple.com/abc', k, 'https://ornek.test', NOON))!
  const [h, b, sig] = t!.split('.') as [string, string, string]
  const claims = JSON.parse(Buffer.from(b, 'base64url').toString()) as { aud: string; exp: number }
  assert.equal(claims.aud, 'https://web.push.apple.com')
  assert.equal(claims.exp, NOON / 1000 + 43_200)
  const pub = Buffer.from(key!, 'base64url')
  const pk = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } })
  assert.ok(verify('sha256', Buffer.from(`${h}.${b}`), { key: pk, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')))
})

test('yalnız bilinen bildirim servislerine istek gider', () => {
  for (const u of ['https://fcm.googleapis.com/fcm/send/x', 'https://web.push.apple.com/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://db5.notify.windows.com/w/?token=x']) assert.ok(isPushService(u), u)
  for (const u of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com.kotu.test/x', 'https://kotu.test/fcm.googleapis.com', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/x', 'https://push.apple.com.kotu.test/', 'x']) assert.ok(!isPushService(u), u)
})

test('kilit ekranında içerik görünmez; açılırsa görünür', async () => {
  const x = notifier()
  await x.send('spark', 'reply')
  await x.send('spark', 'approval')
  assert.deepEqual(x.got.map((g) => [g.title, g.body, g.url]), [['Spark sana yazdı', '', '/mesajlar?sohbet=spark'], ['Spark onayını bekliyor', '', '/mesajlar?sohbet=spark']])
  assert.ok(!JSON.stringify(x.got).includes('gizli'))
  x.prefs({ preview: true })
  await x.send('spark', 'reply', '**Merhaba** `x`')
  assert.deepEqual([x.got[2]!.title, x.got[2]!.body], ['Spark', 'Merhaba x'])
})

test('okunan, susturulan ve art arda gelen mesaj', async () => {
  const x = notifier()
  x.n.notify('a', { chief: 'spark', kind: 'reply', text: 'x', read: () => true })
  x.prefs({ muted: ['mins'] })
  await x.send('mins', 'approval')
  assert.equal(x.got.length, 0)
  x.n.notify('a', { chief: 'spark', kind: 'approval', text: '1', read: () => false })
  x.n.notify('a', { chief: 'spark', kind: 'reply', text: '2', read: () => false })
  await wait()
  assert.deepEqual(x.got.map((g) => g.title), ['Spark onayını bekliyor'])
})

test('sessiz saatte telefon çalmaz, bitince tek bildirim gelir; yazdığına yanıt çalar', async () => {
  assert.ok(inQuiet({ on: true, from: '23:00', to: '08:00' }, '02:00'))
  assert.ok(!inQuiet({ on: true, from: '23:00', to: '08:00' }, '08:00'))
  assert.ok(inQuiet({ on: true, from: '13:00', to: '14:00' }, '13:30'))
  assert.ok(!inQuiet({ on: false, from: '23:00', to: '08:00' }, '02:00'))
  const x = notifier()
  x.clock.now = Date.parse('2026-12-27T22:30:00Z') // 01:30
  await x.send('hope', 'event'); await x.send('spark', 'approval'); await x.n.tick()
  assert.equal(x.got.length, 0)
  await x.send('mins', 'reply')
  assert.equal(x.got.length, 1)
  x.clock.now = Date.parse('2026-12-28T05:01:00Z') // 08:01
  await x.n.tick(); await x.n.tick()
  assert.deepEqual(x.got.map((g) => g.title), ['Mins sana yazdı', '3 okunmamış mesajın var'])
})

test('günlük sınır: fazlası sessiz tek bildirim, onay ve yanıt sayılmaz, ertesi gün sıfırlanır', async () => {
  const x = notifier()
  x.prefs({ limit: 2 })
  for (const c of ['spark', 'mins', 'hope', 'samu']) await x.send(c, 'event')
  assert.deepEqual(x.got.map((g) => g.tag), ['sef-spark', 'sef-mins', 'toplu', 'toplu'])
  assert.equal(x.got[2]!.silent, true)
  await x.send('set', 'approval'); await x.send('set', 'reply')
  assert.deepEqual(x.got.slice(4).map((g) => g.tag), ['sef-set', 'sef-set'])
  x.clock.now += 864e5
  await x.send('spark', 'event')
  assert.equal(x.got.at(-1)!.tag, 'sef-spark')
})

test('ölen abonelik ve kapanan oturum silinir; geçici hata aboneliği silmez', async () => {
  const open = new Set(['s1'])
  const x = notifier({ alive: (_o, s) => open.has(s!) })
  x.reply.status = 503
  await x.send('spark', 'reply')
  assert.equal(x.n.sessions('a').size, 1)
  x.reply.status = 410
  await x.send('spark', 'reply')
  assert.equal(x.n.sessions('a').size, 0)
  await x.send('spark', 'reply')
  assert.equal(x.urls.length, 2)
  const y = notifier({ alive: (_o, s) => open.has(s!) })
  open.clear()
  await y.send('spark', 'approval')
  assert.equal(y.urls.length, 0)
})

test('aynı telefon başka hesaba geçince eski hesabın bildirimi gitmez', async () => {
  const x = notifier()
  const other = phone('a')
  x.n.subscribe('b', 's2', other.sub)
  await x.send('spark', 'approval')
  assert.equal(x.urls.length, 0)
  assert.equal(x.n.sessions('b').size, 1)
})

test('anahtar ve abonelik diskte kalır, dosyayı yalnız sahibi okur; bozuk dosyada anahtar yenilenmez', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'bildirim-')), 'bildirim.json')
  const s = await NotifyStore.load(file)
  s.person('a').prefs.limit = 7
  await s.save()
  const again = await NotifyStore.load(file)
  assert.equal(again.data.keys.publicKey, s.data.keys.publicKey)
  assert.equal(again.person('a').prefs.limit, 7)
  assert.equal((await stat(file)).mode & 0o777, 0o600)
  await writeFile(file, '{bozuk')
  await assert.rejects(NotifyStore.load(file))
})

const say = (content: string): ChatResult => ({ content, toolCalls: [], promptTokens: 1, completionTokens: 1, costUsd: 0 })
const call = (name: string, args: object): ChatResult => ({ content: null, toolCalls: [{ id: randomUUID(), name, arguments: JSON.stringify(args) }], promptTokens: 1, completionTokens: 1, costUsd: 0 })

function chat(replies: (ChatResult | Error)[], over: Partial<MessengerDeps> = {}) {
  const store = MessengerStore.memory()
  const clock = { now: NOON }
  const seen: { system: string; user: string; tools: string[] }[] = []
  const notices: string[] = []
  const model: ModelClient = { chat: async ({ messages, tools }) => {
    seen.push({ system: String(messages[0]!.content), user: String(messages.findLast((m) => m.role === 'user')?.content), tools: tools.map((t) => t.name) })
    const r = replies.shift() ?? say('tamam')
    if (r instanceof Error) throw r
    return r
  } }
  const m = new Messenger({
    store, model, skills: () => [], startJob: () => { throw new Error('yok') }, continueJob: async () => true, jobStatus: async () => 'running', withMemory: (s) => s,
    limits: () => ({ tokenBudget: 1_000_000 }), compact: { maxTokens: 48_000, keepTokens: 12_000 }, now: () => clock.now,
    notifier: { notify: (_o, n) => { notices.push(`${n.chief}:${n.kind}`) }, digestDue: () => false, owners: () => [] }, ...over,
  })
  const quiet = (c: string) => until(() => !m.overview('a').threads.find((t) => t.chief === c)!.typing)
  const write = async (c: string, text: string) => { m.send('a', c, text, randomUUID()); await quiet(c) }
  return { m, store, clock, seen, notices, quiet, write, list: (c: string) => store.messages('a', c) }
}

test('tek seferlik hatırlatma zamanı gelince bir kez, model çağrılmadan yazılır', async () => {
  const x = chat([call('set_reminder', { text: 'Faturayı kes.', date: '2026-12-28', time: '10:00' }), say('Kurdum.')])
  await x.write('simo', 'yarın 10\'da faturayı hatırlat')
  assert.equal(x.m.reminders('a')[0]!.nextAt, '2026-12-28T07:00:00.000Z')
  x.m.tick()
  assert.equal(x.list('simo').length, 2)
  x.clock.now = Date.parse('2026-12-28T07:00:05Z')
  const calls = x.seen.length
  x.m.tick(); x.m.tick()
  assert.equal(x.list('simo').at(-1)!.text, 'Faturayı kes.')
  assert.equal(x.list('simo').length, 3)
  assert.equal(x.m.reminders('a').length, 0)
  assert.equal(x.seen.length, calls)
  assert.deepEqual(x.notices, ['simo:reply', 'simo:event'])
})

test('her pazartesi yazan şef: mesaj o an yazılır, sıradaki haftaya kurulur; silinen hesaba yazılmaz', async () => {
  const x = chat([call('set_reminder', { text: 'Haftalık içerik fikri ver', days: [1], time: '09:00', fresh: true }), say('Kurdum.'), say('Bu hafta kahve hikâyeleri.')])
  await x.write('spark', 'her pazartesi fikir ver')
  x.clock.now = Date.parse('2026-12-28T06:00:01Z')
  x.m.tick(() => false)
  assert.equal(x.list('spark').length, 2)
  x.m.tick()
  await until(() => x.list('spark').length === 3)
  await x.quiet('spark')
  assert.equal(x.list('spark').at(-1)!.text, 'Bu hafta kahve hikâyeleri.')
  assert.match(x.seen.at(-1)!.user, /Haftalık içerik fikri ver/)
  assert.equal(x.m.reminders('a')[0]!.nextAt, '2027-01-04T06:00:00.000Z')
  assert.equal(x.notices.at(-1), 'spark:event')
  await x.write('spark', 'sağ ol')
  assert.match(x.seen.at(-1)!.system, /Kurulu hatırlatmaların[\s\S]*her pazartesi 09:00/)
})

test('model çalışmasa da düzenli mesaj kaybolmaz', async () => {
  const x = chat([call('set_reminder', { text: 'fikir ver', days: [1], time: '09:00', fresh: true }), say('Kurdum.'), new Error('kapalı')])
  await x.write('spark', 'her pazartesi fikir ver')
  x.clock.now = Date.parse('2026-12-28T06:00:01Z')
  x.m.tick()
  await until(() => x.list('spark').length === 3)
  assert.match(x.list('spark').at(-1)!.text, /Benden şunu istemiştin: fikir ver/)
})

test('hatırlatma aracı: dakika, geçmiş saat, eksik ve çelişkili zaman, iptal', async () => {
  const x = chat([
    call('set_reminder', { text: 'a', time: '10:00', date: '2026-12-27' }), call('set_reminder', { text: 'a', time: '10:00' }),
    call('set_reminder', { text: 'a', time: '10:00', date: '2026-12-29', days: [1] }), call('set_reminder', { text: 'Çayı kapat', in_minutes: 20 }), say('oldu'),
  ])
  await x.write('cin', '20 dakika sonra çayı hatırlat')
  const [r, ...rest] = x.m.reminders('a')
  assert.equal(rest.length, 0)
  assert.equal(r!.nextAt, new Date(NOON + 20 * 60_000).toISOString())
  assert.ok(x.seen[0]!.tools.includes('set_reminder'))
  assert.equal(x.m.dropReminder('b', r!.id), false)
  assert.equal(x.m.dropReminder('a', r!.id), true)
})

test('zamanlanmış işin onayı ve raporu şefin sohbetine düşer', async () => {
  const x = chat([])
  const job = { id: 'j1', status: 'running', createdAt: new Date(NOON).toISOString() } as Parameters<Messenger['onJobEvent']>[0]
  x.m.adopt('a', 'spark', job, 'Günlük gönderi')
  x.m.onJobEvent(job, { type: 'message', role: 'assistant', content: 'Gönderi hazır.' })
  x.m.onJobEvent(job, { type: 'status', status: 'done' })
  const last = x.list('spark').at(-1)!
  assert.deepEqual([last.kind, last.title, last.text], ['job', 'Günlük gönderi', 'Gönderi hazır.'])
  assert.deepEqual(x.notices, ['spark:event'])
})

test('günlük özet günde bir kez, kayıtlardan yazılır; boşsa yazılmaz', async () => {
  const clock = { now: NOON }
  const n = new Notifier({ store: NotifyStore.memory(), alive: () => true, unread: () => 0, subject: 'https://ornek.test', now: () => clock.now })
  n.setPrefs('a', MessengerPrefs.parse({ digest: { on: true, time: '11:30' } }))
  const x = chat([], { notifier: n, now: () => clock.now })
  x.store.append('a', 'spark', { from: 'spark', kind: 'job', title: 'Slogan', text: 'r', jobStatus: 'done' })
  x.store.append('a', 'mins', { from: 'mins', kind: 'approval', title: 'Pazar raporu', text: 'r', state: 'open' })
  clock.now = Date.now() > NOON ? clock.now : NOON
  x.m.tick(); x.m.tick()
  assert.equal(x.list('cin').length, 1)
  assert.match(x.list('cin')[0]!.text, /Biten işler: Slogan \(Spark\)[\s\S]*Onayını bekleyenler: Pazar raporu \(Mins\)/)
  assert.equal(x.seen.length, 0)
  const y = chat([], { notifier: (() => { const e = new Notifier({ store: NotifyStore.memory(), alive: () => true, unread: () => 0, subject: 'x', now: () => NOON }); e.setPrefs('a', MessengerPrefs.parse({ digest: { on: true, time: '11:30' } })); return e })() })
  y.m.tick()
  assert.equal(y.list('cin').length, 0)
  assert.equal(localTime(NOON).time, '12:00')
})

const registry: Registry = { list: () => [], get: () => undefined, body: async () => '' }
async function api(messengerUrl?: string) {
  const store = AuthStore.memory()
  await store.setUser('a@ornek.test', 'gizli-parola-1234')
  await store.setUser('b@ornek.test', 'gizli-parola-5678')
  const pushed: string[] = []
  const { app, messengerTick } = createApp({
    registry, model: { chat: async () => say('Merhaba') }, sandbox: { run: async () => ({ exitCode: 0, stdout: '', stderr: '' }) }, jobsDir: await mkdtemp(join(tmpdir(), 'jobs-')), allowedOrigins: [],
    publicUrl: 'https://studio.ornek.test', ...(messengerUrl ? { messengerUrl } : {}),
    auth: { store, publicUrl: 'https://studio.ornek.test', ...(messengerUrl ? { messengerUrl } : {}), setproject: { url: 'https://p.test', clientId: 'x', clientSecret: 'y' } },
    fetchImpl: (async (u: string) => { pushed.push(String(u)); return new Response(null, { status: 201 }) }) as typeof fetch,
  })
  const login = async (email: string, password: string, ua: string) => {
    const r = await app.request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) })
    const cookie = `${COOKIE}=${/studio_oturum=([^;]+)/.exec(r.headers.get('set-cookie') ?? '')![1]}`
    return (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
      app.request(path, { method, headers: { cookie, 'user-agent': ua, ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) })
  }
  return { app, login, pushed, messengerTick }
}
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel) Chrome/140.0 Mobile Safari/537.36'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit Version/19 Safari/605'

test('kaybolan telefon çıkarılınca 401 alır, canlı akışı kapanır, bildirimi kesilir', async () => {
  const x = await api()
  const lost = await x.login('a@ornek.test', 'gizli-parola-1234', ANDROID)
  const mac = await x.login('a@ornek.test', 'gizli-parola-1234', MAC)
  const other = await x.login('b@ornek.test', 'gizli-parola-5678', MAC)
  assert.equal((await lost('POST', '/api/messenger/push', phone('kayip').sub)).status, 200)
  const stream = (await lost('GET', '/api/messenger/events')).body!.getReader()
  await stream.read()
  const devices = (await (await mac('GET', '/api/messenger/devices')).json()) as AccountDevice[]
  assert.deepEqual(devices.map((d) => [d.name, d.current, d.push]).sort(), [['Android · Chrome', false, true], ['Mac · Safari', true, false]].sort())
  const id = devices.find((d) => !d.current)!.id
  assert.equal((await other('DELETE', `/api/messenger/devices/${id}`)).status, 404)
  assert.equal((await mac('DELETE', `/api/messenger/devices/${id}`)).status, 200)
  assert.equal((await lost('GET', '/api/messenger')).status, 401)
  await mac('POST', '/api/messenger/chats/spark', { text: 'selam', id: randomUUID() })
  let text = ''
  for (;;) { const r = await stream.read(); if (r.done) break; text += new TextDecoder().decode(r.value) }
  assert.ok(!text.includes('selam'))
  await until(async () => ((await (await mac('GET', '/api/messenger/chats/spark')).json()) as { messages: MessengerMessage[] }).messages.length === 2)
  await x.messengerTick()
  assert.equal(((await (await mac('GET', '/api/messenger/devices')).json()) as AccountDevice[]).length, 1)
  assert.deepEqual(x.pushed, [])
})

test('abonelik ve ayar uçları: yabancı adres reddedilir, tercihler kişiye özel, deneme gider', async () => {
  const x = await api()
  const a = await x.login('a@ornek.test', 'gizli-parola-1234', ANDROID)
  const b = await x.login('b@ornek.test', 'gizli-parola-5678', MAC)
  const p = phone('t').sub
  assert.equal((await a('POST', '/api/messenger/push', { ...p, endpoint: 'https://127.0.0.1/ic-ag' })).status, 400)
  assert.equal((await a('POST', '/api/messenger/push', p)).status, 200)
  assert.equal((await b('POST', '/api/messenger/push/test', { endpoint: p.endpoint })).status, 502)
  assert.equal((await a('POST', '/api/messenger/push/test', { endpoint: p.endpoint })).status, 200)
  assert.deepEqual(x.pushed, [p.endpoint])
  const s = (await (await a('GET', '/api/messenger/settings')).json()) as MessengerSettings
  assert.equal((await a('PUT', '/api/messenger/settings', { ...s.prefs, quiet: { on: true, from: '25:00', to: '08:00' } })).status, 400)
  assert.equal((await a('PUT', '/api/messenger/settings', { ...s.prefs, limit: 5 })).status, 200)
  assert.equal(((await (await b('GET', '/api/messenger/settings')).json()) as MessengerSettings).prefs.limit, 10)
  assert.ok(!JSON.stringify(s).includes('privateKey'))
  assert.equal((await x.app.request('/api/messenger/settings')).status, 401)
})

test('ayrı adres yalnız mesajlaşmayı açar, öbür sayfalar Studio\'ya gider, arama motorlarına kapalıdır', async () => {
  const x = await api('https://mesaj.ornek.test')
  const host = { host: 'mesaj.ornek.test' }
  const go = async (path: string, h: Record<string, string> = host) => { const r = await x.app.request(path, { headers: h }); return [r.status, r.headers.get('location'), r.headers.get('x-robots-tag')] }
  assert.deepEqual((await go('/')).slice(0, 2), [302, '/mesajlar'])
  assert.deepEqual((await go('/?job=1')).slice(0, 2), [302, 'https://studio.ornek.test/?job=1'])
  assert.deepEqual((await go('/ayarlar')).slice(0, 2), [302, 'https://studio.ornek.test/ayarlar'])
  assert.deepEqual(await go('/mesajlar'), [404, null, 'noindex, nofollow'])
  assert.deepEqual((await go('/giris?next=%2Fmesajlar')).slice(0, 2), [302, '/mesajlar/giris?next=%2Fmesajlar'])
  assert.deepEqual(await go('/mesajlar/giris'), [404, null, 'noindex, nofollow'])
  assert.deepEqual((await go('/giris', { host: 'studio.ornek.test' })).slice(0, 2), [404, null])
  assert.deepEqual(await go('/mesajlar', { host: 'studio.ornek.test' }), [404, null, 'noindex, nofollow'])
  assert.deepEqual(await go('/ayarlar', { host: 'studio.ornek.test' }), [404, null, null])
  const a = await x.login('a@ornek.test', 'gizli-parola-1234', ANDROID)
  const post = (origin: string) => a('POST', '/api/messenger/chats/spark/read', { seq: 0 }, { origin })
  assert.equal((await post('https://mesaj.ornek.test')).status, 200)
  assert.equal((await post('https://studio.ornek.test')).status, 200)
  assert.equal((await post('https://kotu.test')).status, 403)
  const sp = async (h: string) => ((await (await a('GET', '/api/auth/me', undefined, { host: h })).json()) as { setproject?: boolean }).setproject
  assert.equal(await sp('mesaj.ornek.test'), undefined)
  assert.equal(await sp('studio.ornek.test'), true)
})

test('cihaz adı', () => {
  assert.equal(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Version/26 Mobile Safari/604.1'), 'iPhone · Safari')
  assert.equal(deviceName('Mozilla/5.0 (Windows NT 10.0) Chrome/140 Safari/537 Edg/140'), 'Windows · Edge')
  assert.equal(deviceName(undefined), 'Bilinmeyen cihaz')
})
