import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChatMessage, ModelClient } from '@setustu/agent'
import { BlogDossier, BlogDraft, BlogUpdate, type BlogItem, type BlogTopic, type JobEvent } from '@setustu/shared'
import type { Registry } from '@setustu/skills'
import { blogDossierProblems, blogDraftProblems, englishProblems, pagesOf, topicProblems } from './checks.ts'
import { pastOf, planBlog, planMail, usedSources, writeBlog, type BlogDeps } from './flow.ts'
import { BlogRunner, type BlogRunnerDeps } from './runner.ts'
import { BlogSite } from './site.ts'
import { BlogStore, due, newTopic, nextAt } from './store.ts'
import { Skipped } from '../news/step.ts'

// 2026-12-28 pazartesi; İstanbul 09:30.
const MON = Date.parse('2026-12-28T06:30:00Z')
const WEEK = '2026-12-28'
const DATES = ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']
const SITE = 'https://site.test'
const LLMS = `# Site
- [Çözümlerimiz](${SITE}/tr/cozumlerimiz): ajanlar
- [Yöntem](${SITE}/tr/hakkimizda): ekip
- [Talia Akarsu](${SITE}/tr/projeler/talia-akarsu): proje
- [Solutions](${SITE}/en/solutions): agents
- [About](${SITE}/en/about): team
`
const U1 = 'https://ornek.test/rehber', U2 = 'https://diger.test/belge'
const TEXT = 'Uydurma bir rehber metni. Deneme süresi 45 gün olarak önerilir.'

const topic = (p: Partial<BlogTopic> = {}): BlogTopic => ({ ...newTopic({ area: 'yazilim', title: 'Deneme formu nasıl hazırlanır', query: 'deneme formu hazırlama', why: 'Uydurma konu', date: DATES[0]! }), ...p })
const dossier = (p: Record<string, unknown> = {}) => BlogDossier.parse({
  ana_fikir: 'Kısa form daha kolay doldurulur.', iskelet: Array.from({ length: 4 }, (_, i) => ({ baslik: `Bölüm ${i + 1}`, gorev: 'Uydurma görev' })),
  iddialar: Array.from({ length: 8 }, (_, i) => ({ id: `C${i + 1}`, iddia: i ? `Uydurma iddia ${'abcdefgh'[i]}` : 'Deneme süresi 45 gündür', kaynaklar: [i % 2 ? 'K2' : 'K1'] })),
  kaynaklar: [{ id: 'K1', url: U1, baslik: 'Rehber', yayinci: 'Örnek Kurum', tur: 'birincil' }, { id: 'K2', url: U2, baslik: 'Belge', yayinci: 'Diğer Kurum', tur: 'ikincil' }], ...p,
})
const filler = (s: string, n: number) => Array.from({ length: n }, () => s).join(' ')
const draft = (p: Record<string, unknown> = {}) => BlogDraft.parse({
  baslik: 'Deneme formu hazırlama: ilk adımlar', adres: 'deneme-formu', etiketler: ['Form', 'Deneme'],
  ozet: 'Uydurma bir deneme formunun nasıl hazırlanacağını, hangi alanların gerekli olduğunu ve sık yapılan hataları anlatır.',
  govde: [
    { tur: 'paragraf', metin: `Deneme formu hazırlama işine en az alanla başlanır ve deneme süresi 45 gün tutulur [C1, C2]. Ayrıntı için [çözüm sayfasına](${SITE}/tr/cozumlerimiz) ve [ekip sayfasına](${SITE}/tr/hakkimizda) bakın.` },
    ...['Birinci', 'İkinci', 'Üçüncü', 'Dördüncü'].flatMap((h, i) => [{ tur: 'arabaslik', metin: `${h} bölüm neyi anlatır?` }, { tur: 'paragraf', metin: `${filler('Bu cümle yalnız uzunluk kuralını karşılamak için yazılmış uydurma bir metindir.', 22)} Sonuç uydurmadır [C${i + 3}].` }]),
  ], ...p,
})
const english = (p: Record<string, unknown> = {}) => BlogDraft.parse({
  baslik: 'How to prepare a sample form step by step', adres: 'sample-form', etiketler: ['Forms', 'Samples'],
  ozet: 'Explains how to prepare a made-up sample form, which fields it really needs and which mistakes people often make with it.',
  govde: [
    { tur: 'paragraf', metin: `Start a sample form with few fields and keep the trial at 45 days. See the [solutions page](${SITE}/en/solutions) and the [about page](${SITE}/en/about).` },
    ...['First', 'Second', 'Third', 'Fourth'].flatMap((h) => [{ tur: 'arabaslik', metin: `What does the ${h} part explain?` }, { tur: 'paragraf', metin: filler('This sentence is made up and only exists to satisfy the length rule.', 20) }]),
  ], ...p,
})
const topics = (n = 6) => ({ konular: [
  { alan: 'yapay-zeka', baslik: 'Küçük işletmede sohbet botu kurulumu', sorgu: 'sohbet botu kurulumu', neden: 'Uydurma neden' }, { alan: 'yazilim', baslik: 'Mobil uygulama bakım planı çıkarmak', sorgu: 'uygulama bakım planı', neden: 'Uydurma neden' },
  { alan: 'tasarim', baslik: 'Marka renkleri seçerken bakılacaklar', sorgu: 'marka rengi seçimi', neden: 'Uydurma neden' }, { alan: 'setustu', baslik: 'Uzman ajanlarımız işleri nasıl paylaşıyor', sorgu: 'yapay zeka ajan ekibi', neden: 'Uydurma neden' },
  { alan: 'yazilim', baslik: 'Site hızını ölçmenin yolları', sorgu: 'site hızı ölçme', neden: 'Uydurma neden' }, { alan: 'tasarim', baslik: 'Erişilebilir menü tasarımı ölçütleri', sorgu: 'erişilebilir menü tasarımı', neden: 'Uydurma neden' },
].slice(0, n) })
const links = (lang: 'tr' | 'en') => new Set(pagesOf(LLMS, lang, SITE).map((p) => p.url))
const pages = new Map([[U1, TEXT], [U2, 'Başka uydurma metin.']])
const trRules = { lang: 'tr' as const, links: links('tr'), own: false, min: 300, max: 1700, query: 'deneme formu hazırlama', pages, slugs: [] }

test('zamanlama: pazartesi konu, sonra e-posta, ertesi gün makale; kaçan gün telafi edilir', () => {
  const s = new BlogStore().data
  const on = { ...s, enabled: true, publish: true }
  assert.equal(due(s, MON), null)
  assert.equal(due(on, MON - 3_600_000), null)
  assert.deepEqual(due(on, MON), { kind: 'konu', week: WEEK, dates: DATES })
  const plan = { week: WEEK, topics: [topic({ date: DATES[1]! }), topic({ id: 'ilk' })], mailedAt: null, mailError: null }
  assert.deepEqual(due({ ...on, plan }, MON), { kind: 'posta' })
  const mailed = { ...on, plan: { ...plan, mailedAt: new Date(MON).toISOString() } }
  assert.equal(due(mailed, MON), null)
  const tue = Date.parse('2026-12-29T07:00:00Z')
  assert.equal((due(mailed, tue) as { topic: BlogTopic }).topic.id, 'ilk')
  assert.equal(due({ ...mailed, retryAt: new Date(tue + 1000).toISOString() }, tue), null)
  assert.equal(nextAt(mailed, MON), '2026-12-29T07:00:00.000Z')
  // Çarşamba açılırsa yalnız kalan günler planlanır.
  assert.deepEqual(due(on, Date.parse('2026-12-30T06:30:00Z')), { kind: 'konu', week: WEEK, dates: DATES.slice(2) })
})

test('zamanlama: pazartesi seçiliyse makale aynı gün, konu listesi gittikten en erken bir saat sonra başlar', async () => {
  const on = { ...new BlogStore().data, enabled: true, publish: true, days: [1, 2, 3, 4, 5] }
  assert.deepEqual(due(on, MON), { kind: 'konu', week: WEEK, dates: [WEEK, ...DATES] })
  // Yalnız pazartesi seçiliyken de hafta atlanmaz; salı günü pazartesi geriye dönük planlanmaz.
  assert.deepEqual(due({ ...on, days: [1] }, MON), { kind: 'konu', week: WEEK, dates: [WEEK] })
  assert.deepEqual(due(on, MON + 86_400_000), { kind: 'konu', week: WEEK, dates: DATES.slice(1) })
  const sent = (at: string) => ({ ...on, plan: { week: WEEK, topics: [topic({ id: 'pzt', date: WEEK })], mailedAt: at, mailError: null } })
  const T10 = Date.parse('2026-12-28T07:00:00Z')
  assert.equal(due(sent('2026-12-28T06:00:00Z'), T10 - 1), null)
  assert.equal((due(sent('2026-12-28T06:00:00Z'), T10) as { topic: BlogTopic }).topic.id, 'pzt')
  // Liste geç giderse makale de gecikir.
  assert.equal(due(sent('2026-12-28T06:40:00Z'), T10), null)
  assert.equal(nextAt(sent('2026-12-28T06:40:00Z'), T10), '2026-12-28T07:40:00.000Z')
  assert.equal((due(sent('2026-12-28T06:40:00Z'), T10 + 2_400_000) as { kind: string }).kind, 'makale')
  assert.deepEqual(BlogUpdate.parse({ days: [5, 1, 1] }), { days: [1, 5] })
  // Elle yenileme de pazartesiyi atlamaz.
  const store = new BlogStore()
  await store.patch(on)
  let asked: string[] = []
  const r = new BlogRunner(() => ({ store, mail: null, ownerExists: () => true, write: () => { throw new Error('yazılmamalı') }, plan: (o) => { asked = o.dates; return { jobId: 'k', result: Promise.resolve() } } }))
  const started = r.planNow(MON)
  if ('done' in started) await started.done
  assert.deepEqual(asked, [WEEK, ...DATES])
})

test('konular: çakışan, tek sözcüklük ve isim geçen konu geri çevrilir; müşteri projeleri ajana gösterilmez', () => {
  const o = { count: 6, perArea: 4, past: [] }
  assert.deepEqual(topicProblems(topics() as never, o), [])
  assert.match(topicProblems(topics() as never, { ...o, past: ['Site hızı ölçme rehberi'] }).join(' '), /çakışıyor/)
  const bad = topics(); bad.konular[0]!.sorgu = 'yazılım'; bad.konular[1]!.baslik = 'Talia Akarsu sitesi'
  assert.match(topicProblems(bad as never, o).join(' '), /tek sözcük/)
  assert.match(topicProblems(bad as never, o).join(' '), /kişi adı/)
  assert.doesNotMatch(JSON.stringify(pagesOf(LLMS, 'tr', SITE)), /Talia/i)
})

test('kapılar: uydurma sayı, açılmamış kaynak, yabancı bağlantı, olmayan deneyim ve eksik çeviri geçmez', () => {
  assert.deepEqual(blogDossierProblems(dossier(), pages, { own: false, site: SITE }), [])
  assert.match(blogDossierProblems(dossier(), new Map(), { own: false, site: SITE }).join(' '), /açmadın/)
  assert.match(blogDossierProblems(dossier(), pages, { own: true, site: SITE }).join(' '), /yalnız kendi sitemizden/)
  assert.deepEqual(blogDraftProblems(draft(), { ...trRules, dossier: dossier() }), [])
  const d = draft()
  ;(d.govde[2] as { metin: string }).metin += ` Müşterilerimiz yüzde 87 kazandı. [Bak](https://yabanci.test/x)`
  const why = blogDraftProblems(d, { ...trRules, dossier: dossier() }).join(' ')
  for (const x of [/87 sayısı/, /Listede olmayan bağlantı/, /deneyim ya da araştırma/]) assert.match(why, x)
  const enRules = { lang: 'en' as const, links: links('en'), own: false, min: 200, max: 2400 }
  assert.deepEqual(englishProblems(english(), draft(), enRules), [])
  const e = english(); (e.govde[0] as { metin: string }).metin = (e.govde[0] as { metin: string }).metin.replace('45', '54')
  assert.match(englishProblems(e, draft(), enRules).join(' '), /sayılar Türkçesiyle tutmuyor/)
})

const registry: Registry = { list: () => [], get: (name) => ({ name, group: 'g', description: '', dir: `/s/${name}` }), body: async (n) => `${n} talimatı` } as Registry
const jpg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==', 'base64')
function setup(o: { approve?: () => unknown; review?: () => unknown; post?: () => Response; state?: object; noImage?: boolean; taslak?: boolean } = {}) {
  const seen: { system: string; user: string }[] = []
  const call = (name: string, args: unknown) => ({ content: null, toolCalls: [{ id: crypto.randomUUID(), name, arguments: JSON.stringify(args) }], promptTokens: 1, completionTokens: 1, costUsd: null })
  const long = (d: BlogDraft): BlogDraft => ({ ...d, govde: d.govde.map((b, i) => (i && b.tur === 'paragraf' ? { ...b, metin: `${b.metin} ${b.metin}`.slice(0, 2990) } : b)) })
  const model: ModelClient = {
    async chat({ messages }: { messages: ChatMessage[] }) {
      const system = String(messages[0]!.content)
      seen.push({ system, user: messages.filter((m) => m.role === 'user').map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n') })
      const used = messages.filter((m) => m.role === 'tool').length
      const open = () => (used < 2 ? call('open_url', { url: [U1, U2][used] }) : null)
      if (system.includes('yayın yönetmenisin')) return call('teslim', topics())
      if (system.includes('araştırmacısısın')) return open() ?? call('teslim', dossier())
      if (system.includes('blogunun yazarısın')) return call('teslim', long(draft()))
      if (system.includes('denetçisisin') && system.includes('yayın öncesi')) return open() ?? call('teslim', o.review?.() ?? { karar: 'HAZIR', hassas: false })
      if (system.includes('English editor')) return call('teslim', long(english()))
      if (system.includes('You check the English')) return call('teslim', { karar: 'HAZIR', hassas: false })
      if (system.includes('görsel denetçisisin')) return call('teslim', { yazilar: [], gercek_kisi: false, logo_ya_da_marka: false, gercek_fotograf_gibi_olay: false, kusur: '', aciklama: 'Masada duran boş bir form', aciklama_en: 'A blank form on a desk' })
      if (system.includes('kapak yönetmenisin')) return call('teslim', { sahne: 'A blank form on a wooden desk' })
      if (system.includes('yayın onayından')) return call('teslim', o.approve?.() ?? { karar: 'YAYINLA', gerekce: 'Uydurma yazı uygun.' })
      throw new Error(`beklenmeyen adım: ${system.slice(0, 60)}`)
    },
  }
  const sent: { url: string; init: RequestInit }[] = []
  const f = (async (url: string, init: RequestInit) => {
    sent.push({ url, init })
    if (init.method === 'POST') return url.endsWith('/plan') ? Response.json({ ok: true }) : o.post?.() ?? Response.json({ url: `${SITE}/tr/blog/deneme-formu`, urlEn: `${SITE}/en/blog/sample-form` }, { status: 201 })
    return Response.json({ enabled: true, weeklyLimit: 7, remainingThisWeek: 7, posts: [], ...o.state })
  }) as typeof fetch
  const store = new BlogStore()
  let drawn = 0
  const deps: BlogDeps = {
    store, registry, model, patterns: [], siteUrl: SITE, siteText: async () => LLMS, wait: async () => {},
    get: async () => { throw new Error('HTTP 404') },
    open: async (url) => ({ url, finalUrl: url, status: 200, title: 'Sayfa', text: pages.get(url)!, links: [], frameable: true }),
    ...(o.noImage ? {} : { image: (async () => { drawn++; return { bytes: jpg } }) as unknown as NonNullable<BlogDeps['image']> }),
    ...(o.taslak ? {} : { site: new BlogSite(SITE, 'anahtar', f) }),
  }
  const ctx = async () => ({ jobId: 'is', jobDir: await mkdtemp(join(tmpdir(), 'blog-test-')), signal: new AbortController().signal, emit: (_: JobEvent) => {}, now: MON })
  return { deps, store, sent, seen, ctx, drawn: () => drawn }
}

test('konu planı: dört gün ve iki yedek kaydedilir, e-posta listesi güne göre hazırlanır', async () => {
  const t = setup()
  await planBlog(t.deps, await t.ctx(), { week: WEEK, dates: DATES })
  assert.deepEqual(t.store.data.plan!.topics.map((x) => x.date), [...DATES, null, null])
  const mail = planMail(t.store, 'https://studio.test/blog-akisi')
  assert.deepEqual([mail.topics.length, mail.topics[0]!.day, mail.topics[5]!.day], [6, '29 Aralık Salı', 'Yedek konu'])
  assert.match(mail.week, /28 Aralık/)
})

test('makale: iki dilde kapakla yayımlanır; yazar kaynak metnini ve adresini görmez', async () => {
  const t = setup()
  const c = await t.ctx()
  const item = await writeBlog(t.deps, c, topic())
  assert.deepEqual([item.url, item.urlEn], [`${SITE}/tr/blog/deneme-formu`, `${SITE}/en/blog/sample-form`])
  const form = t.sent.find((x) => x.init.method === 'POST')!.init.body as FormData
  assert.ok(form.get('kapak') instanceof File)
  const a = JSON.parse(String(form.get('makale'))) as { tr: { coverAlt: string; body: { text?: string }[] }; en: { coverAlt: string } }
  assert.deepEqual([a.tr.coverAlt, a.en.coverAlt], ['Masada duran boş bir form', 'A blank form on a desk'])
  assert.doesNotMatch(JSON.stringify(a), /\[C\d/)
  const writer = t.seen.find((x) => x.system.includes('blogunun yazarısın'))!
  assert.doesNotMatch(writer.user, /ornek\.test|Uydurma bir rehber metni/)
  assert.match(await readFile(join(c.jobDir, 'makale-en.md'), 'utf8'), /^# How to prepare/)
})

test('makale: onay reddi, bilgi hatası, dolu sınır ve görselsiz yayın engellenir; kapak reddinde yeniden çizilir', async () => {
  const posts = (t: ReturnType<typeof setup>) => t.sent.filter((x) => x.init.method === 'POST').length
  const no = setup({ approve: () => ({ karar: 'REDDET', gerekce: 'Eski yazının tekrarı.' }) })
  await assert.rejects(writeBlog(no.deps, await no.ctx(), topic()), /Eski yazının tekrarı/)
  const bad = setup({ review: () => ({ karar: 'DUZELT', hassas: false, bulgular: [{ yer: '2', sorun: 'Kaynakta olmayan bilgi.', agir: true, oneri: 'Çıkar.' }] }) })
  await assert.rejects(writeBlog(bad.deps, await bad.ctx(), topic()), /giderilemedi/)
  const full = setup({ state: { remainingThisWeek: 0 } })
  await assert.rejects(writeBlog(full.deps, await full.ctx(), topic()), Skipped)
  const blind = setup({ noImage: true })
  await assert.rejects(writeBlog(blind.deps, await blind.ctx(), topic()), /Kapaksız makale yayımlanmaz/)
  assert.deepEqual([no, bad, full, blind].map(posts), [0, 0, 0, 0])
  let n = 0
  const again = setup({ approve: () => (++n === 1 ? { karar: 'KAPAK', gerekce: 'Kapak konuyla ilgisiz.' } : { karar: 'YAYINLA', gerekce: 'Şimdi uygun oldu.' }) })
  await writeBlog(again.deps, await again.ctx(), topic())
  assert.deepEqual([again.drawn(), posts(again)], [2, 1])
  const local = setup({ taslak: true })
  assert.equal((await writeBlog(local.deps, await local.ctx(), topic())).url, null)
})

function runner(o: Partial<BlogRunnerDeps> = {}) {
  const store = new BlogStore()
  const item: BlogItem = { at: '', title: 'Uydurma', query: 'q', area: 'yazilim', jobId: 'm', url: 'u', urlEn: null }
  const d: BlogRunnerDeps = { store, plan: () => ({ jobId: 'k', result: Promise.resolve() }), write: () => ({ jobId: 'm', result: Promise.resolve(item) }), mail: async () => {}, ownerExists: () => true, ...o }
  return { store, r: new BlogRunner(() => d) }
}
const planned = () => ({ week: WEEK, topics: [topic({ id: 'a' }), topic({ id: 'b', date: null })], mailedAt: null, mailError: null })

test('çalıştırıcı: elenen konunun günü yedeğe geçer; servis hatasında konu bekler ve üçüncüde akış durur', async () => {
  const lost = runner({ write: () => ({ jobId: 'm', result: Promise.reject(new Skipped('Onay verilmedi.')) }) })
  await lost.store.patch({ enabled: true, plan: planned() })
  await (await lost.r.writeNow('a') as { done: Promise<void> }).done
  assert.deepEqual(lost.store.data.plan!.topics.map((t) => [t.status, t.date]), [['elendi', DATES[0]], ['bekliyor', DATES[0]]])
  const down = runner({ write: () => ({ jobId: 'm', result: Promise.reject(new Error('Siteye ulaşılamadı.')) }) })
  await down.store.patch({ enabled: true, plan: planned() })
  for (let i = 0; i < 3; i++) await (await down.r.writeNow('a') as { done: Promise<void> }).done
  assert.equal(down.store.topic('a')!.status, 'bekliyor')
  assert.equal(down.store.data.enabled, false)
  assert.match(down.store.data.pausedReason!, /Siteye ulaşılamadı/)
  const fine = runner()
  await fine.store.patch({ plan: planned() })
  await (await fine.r.writeNow('a') as { done: Promise<void> }).done
  assert.deepEqual([fine.store.topic('a')!.status, fine.store.data.items.length, fine.r.running], ['bitti', 1, null])
  assert.ok('error' in await fine.r.writeNow('a'))
})

test('çalıştırıcı: e-posta gitmezse makale başlamaz, yarım saat sonra yeniden denenir', async () => {
  let tries = 0
  const t = runner({ mail: async () => { if (++tries === 1) throw new Error('SMTP yanıt vermedi') } })
  await t.store.patch({ enabled: true, publish: true, plan: planned() })
  const tue = Date.parse('2026-12-29T08:00:00Z')
  await t.r.tick(tue)
  assert.deepEqual([t.store.data.plan!.mailedAt, t.store.data.plan!.mailError, t.store.data.runs.length], [null, 'SMTP yanıt vermedi', 0])
  await t.r.tick(tue + 60_000)
  assert.equal(tries, 1)
  await t.r.tick(tue + 31 * 60_000)
  assert.ok(t.store.data.plan!.mailedAt)
  assert.equal(t.store.data.plan!.mailError, null)
})

test('müdahale: konu değişir, silinince yedek geçer; başlayan konu değişmez; anahtarsız yayın açılmaz', async () => {
  const s = new BlogStore()
  await s.patch({ plan: planned() })
  const input = { area: 'tasarim' as const, title: 'Başka bir konu', query: 'başka konu', date: DATES[1]! }
  assert.equal(await s.edit('a', input), null)
  assert.deepEqual([s.topic('a')!.title, s.topic('a')!.date], ['Başka bir konu', DATES[1]])
  assert.equal(await s.edit('a', null), null)
  assert.equal(s.topic('b')!.date, DATES[1])
  await s.mark('b', { status: 'yaziliyor' })
  assert.match((await s.edit('b', null))!, /artık değiştirilemez/)
  assert.match((await s.update({ publish: true }, null, { key: false, mail: true }))!, /site anahtarını/)
  assert.match((await s.update({ publish: true }, null, { key: true, mail: false }))!, /Ayarlar > E-posta/)
  assert.match((await s.update({ publish: true }, null, { key: true, mail: true }))!, /adresini yazın/)
  assert.equal(await s.update({ publish: true, mailTo: 'kisi@ornek.test' }, null, { key: true, mail: true }), null)
})

test('kaynak listesinde yalnız metinde dayanılan kaynaklar durur', () => {
  const d = dossier()
  assert.deepEqual(usedSources(draft({ govde: [{ tur: 'paragraf', metin: 'Tek iddia [C1].' }, ...draft().govde.slice(1).map((b) => (b.tur === 'liste' ? b : { ...b, metin: b.metin.replace(/\s*\[C[^\]]*\]/g, '') }))] }), d).map((k) => k.id), ['K1'])
  assert.deepEqual(usedSources(draft(), d).map((k) => k.id), ['K1', 'K2'])
})

test('yayımlanmamış taslak, siteye yayın açıkken konuyu engellemez', () => {
  const store = new BlogStore()
  const item = (title: string, url: string | null): BlogItem => ({ at: 'x', title, query: `${title} arama`, area: 'yazilim', jobId: 'j', url, urlEn: null })
  store.data.items = [item('Taslak', null), item('Yayında', 'https://site.test/tr/blog/y')]
  assert.deepEqual(pastOf({ store, site: {} } as unknown as BlogDeps, null), ['Yayında', 'Yayında arama'])
  assert.equal(pastOf({ store } as unknown as BlogDeps, null).length, 4)
})
