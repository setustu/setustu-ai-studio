import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderMail } from './mail/mailer.ts'
import { SettingsStore } from './settings.ts'
import { findProblems, QUIET_NEWS_MS, WATCH_MS, Watcher, type Problem, type WatchInput } from './watch.ts'

const NOW = Date.parse('2026-12-25T18:00:00Z')
const fine = (): WatchInput => ({
  news: { enabled: true, publish: true, pausedReason: null, items: [] }, blog: { enabled: true, pausedReason: null },
  schedules: [], status: async () => 'done', backup: { state: 'ok', problems: [] }, accounts: [],
})
const task = (p: Partial<WatchInput['schedules'][number]> = {}): WatchInput['schedules'][number] => ({ id: 'g1', name: 'Uydurma görev', enabled: true, pausedReason: null, runs: [{ at: new Date(NOW).toISOString(), jobId: 'j1', note: null, status: null }], ...p })
const ids = async (p: Partial<WatchInput>, seen: string[] = []) => (await findProblems({ ...fine(), ...p }, seen, NOW)).map((x) => x.id)

test('her şey yolundayken ve akış elle kapatılınca sorun yok', async () => {
  assert.deepEqual(await ids({ schedules: [task()] }), [])
  assert.deepEqual(await ids({ news: { enabled: false, publish: true, pausedReason: null, items: [] }, blog: { enabled: false, pausedReason: null } }), [])
  assert.deepEqual(await ids({ backup: { state: 'off', problems: [] }, schedules: [task({ enabled: false, runs: [] })] }), [])
})

test('duran akış, görev, yedek ve kopan hesap bulunur', async () => {
  assert.deepEqual(await ids({ news: { enabled: false, publish: true, pausedReason: 'Üst üste 2 tur', items: [] }, blog: { enabled: false, pausedReason: 'Hata' } }), ['haber:durdu', 'blog:durdu'])
  assert.deepEqual(await ids({ schedules: [task({ enabled: false, pausedReason: 'Son 3 çalışma başarısız oldu.' })] }), ['gorev:g1:durdu'])
  assert.deepEqual(await ids({ schedules: [task()], status: async () => 'failed' }), ['gorev:g1:hata'])
  assert.deepEqual(await ids({ schedules: [task()], status: async () => 'needs_approval' }), ['gorev:g1:onay'])
  assert.deepEqual(await ids({ schedules: [task({ runs: [{ at: '', jobId: null, note: 'Başlatılamadı: neden', status: null }] })] }), ['gorev:g1:hata'])
  assert.deepEqual(await ids({ backup: { state: 'problem', problems: ['Son yedek başarısız'] } }), ['yedek'])
  const off = { accounts: [{ provider: 'claude' as const, connected: false }] }
  assert.deepEqual(await ids(off), [], 'hiç bağlanmamış hesap sorun değildir')
  assert.deepEqual(await ids(off, ['claude']), ['hesap:claude'])
})

test('uzun süre haber çıkmazsa sorun sayılır; taslak haber yayımlanmış sayılmaz', async () => {
  const item = (ago: number, url: string | null) => ({ at: new Date(NOW - ago).toISOString(), url }) as WatchInput['news']['items'][number]
  const news = (items: WatchInput['news']['items'], publish = true) => ({ news: { enabled: true, publish, pausedReason: null, items } })
  assert.deepEqual(await ids(news([item(3_600_000, 'https://x.test/a')])), [])
  assert.deepEqual(await ids(news([item(3_600_000, null), item(QUIET_NEWS_MS + 1, 'https://x.test/a')])), ['haber:sessiz'])
  assert.deepEqual(await ids(news([item(QUIET_NEWS_MS + 1, 'https://x.test/a')], false)), [])
})

test('bildirim: iki bakışta görülen sorun bir kez gider, düzelip bozulunca yeniden gider, yeniden başlatmada yinelenmez', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'gozcu-')), 'gozcu.json')
  const mails: string[][] = []
  let input = fine()
  let open = true
  let fail = false
  const make = () => new Watcher({ file, input: async () => input, send: () => (open ? async (p: Problem[]) => { if (fail) throw new Error('E-posta sunucusuna ulaşılamadı.'); mails.push(p.map((x) => x.id)) } : null) })
  let w = make()
  await w.load()
  const bad = { ...fine(), blog: { enabled: false, pausedReason: 'Hata' } }

  input = bad; await w.check(NOW)
  input = fine(); await w.check(NOW)
  assert.deepEqual(mails, [], 'anlık aksama bildirilmez')

  input = bad; await w.check(NOW); fail = true; await w.check(NOW)
  assert.match(w.error!, /ulaşılamadı/)
  fail = false; await w.check(NOW); await w.check(NOW)
  assert.deepEqual(mails, [['blog:durdu']], 'gidemeyen ileti yeniden denenir, giden yinelenmez')
  assert.equal(w.error, null)

  w = make(); await w.load(); await w.check(NOW); await w.check(NOW)
  assert.equal(mails.length, 1)
  input = fine(); await w.check(NOW)
  input = bad; open = false; await w.check(NOW); await w.check(NOW)
  assert.equal(mails.length, 1)
  open = true; await w.check(NOW)
  assert.equal(mails.length, 2, 'adres sonradan girilince süren sorun bildirilir')
  assert.deepEqual(Object.keys(JSON.parse(await readFile(file, 'utf8')).sent), ['blog:durdu'])

  await writeFile(file, 'bozuk'); w = make(); await w.load()
  assert.deepEqual(w.state, { sent: {}, seen: [] })
})

test('gözcü on dakikada bir bakar; hesap hatırlanır', async () => {
  let looks = 0
  const w = new Watcher({ input: async () => { looks++; return { ...fine(), accounts: [{ provider: 'chatgpt', connected: true }] } }, send: () => null })
  await w.tick(NOW); await w.tick(NOW + 20_000); await w.tick(NOW + WATCH_MS)
  assert.equal(looks, 2)
  assert.deepEqual(w.state.seen, ['chatgpt'])
})

test('uyarı e-postası: konu, bağlantı ve kaçışlı metin; adres herkese açık ayarda görünmez', async () => {
  const p = { title: 'Blog akışı durdu', detail: 'Neden <b>x</b>', url: 'https://studio.test/blog-akisi' }
  const m = renderMail('uyari', { problems: [p] })
  assert.equal(m.subject, 'Studio: Blog akışı durdu')
  assert.match(m.html, /Neden &lt;b&gt;x&lt;\/b&gt;/)
  assert.match(m.html + m.text, /href="https:\/\/studio\.test\/blog-akisi"[\s\S]*Sayfayı aç: https:\/\/studio\.test\/blog-akisi/)
  assert.equal(renderMail('uyari', { problems: [p, p] }).subject, 'Studio: 2 sorun var')
  const s = new SettingsStore({ gatewayUrl: '', gatewayKey: '', models: { e: '', d: '', g: '' }, budgetUsd: 1, maxSteps: 5 })
  await s.updateAlerts('kisi@ornek.test'); await s.update({ maxSteps: 6 })
  assert.equal(s.mail().alertTo, 'kisi@ornek.test')
  assert.doesNotMatch(JSON.stringify(s.public()), /kisi@/)
  await s.updateAlerts('')
  assert.equal(s.mail().alertTo, '')
})

test('sorun sohbete e-postadan bağımsız ve bir kez yazılır; işin kendi bildirdiği yinelenmez', async () => {
  const told: string[] = []
  let input = { ...fine(), blog: { enabled: false, pausedReason: 'Hata' }, schedules: [task()], status: async () => 'failed' as const }
  const w = new Watcher({ input: async () => input, send: () => null, tell: (p) => told.push(p.id) })
  await w.check(NOW)
  assert.deepEqual(told, [])
  await w.check(NOW); await w.check(NOW)
  assert.deepEqual(told, ['blog:durdu'])
  const back = input
  input = { ...fine(), blog: { enabled: true, pausedReason: null } } as unknown as typeof input
  await w.check(NOW)
  input = back; await w.check(NOW); await w.check(NOW)
  assert.deepEqual(told, ['blog:durdu', 'blog:durdu'])
})
