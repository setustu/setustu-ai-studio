import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChatMessage, ModelClient, Sandbox, ToolSpec } from '@setustu/agent'
import { NewsDossier, NewsDraft, type JobEvent } from '@setustu/shared'
import type { Registry } from '@setustu/skills'
import { barProblems, carriedAttribution, chartProblems, copied, dossierProblems, draftProblems, haberMd, trValue, untag } from './checks.ts'
import { harvest, newsKey, parseFeed, parsePage, robotsAllow, robotsRules } from './feeds.ts'
import { runNews, type FlowDeps } from './flow.ts'
import { NewsRunner, quota } from './runner.ts'
import { NewsSite } from './site.ts'
import type { NewsSource } from './sources.ts'
import { NewsStore, runsLeft } from './store.ts'

const NOW = Date.parse('2026-12-24T09:00:00Z')
const SRC: NewsSource = { name: 'Örnek', url: 'https://ornek.test/rss', kind: 'rss', topic: 'firma' }
const feed = (n = 1) => `<rss><channel>${Array.from({ length: n }, (_, i) => `<item><title><![CDATA[Örnek Lab announces model ${i + 1} &amp; tools]]></title><link>https://www.ornek.test/haber-${i + 1}/?utm_source=x</link><pubDate>Thu, 24 Dec 2026 06:0${i}:00 GMT</pubDate><description>&lt;p&gt;AI model&lt;/p&gt;</description></item>`).join('')}</channel></rss>`

test('akış: RSS, Atom ve duyuru sayfası okunur', () => {
  const [a] = parseFeed(feed(), SRC)
  assert.deepEqual([a!.title, a!.key, a!.summary, a!.date], ['Örnek Lab announces model 1 & tools', 'ornek.test/haber-1', 'AI model', '2026-12-24T06:00:00.000Z'])
  const [b] = parseFeed('<feed><entry><title>Bir</title><link rel="self" href="https://ornek.test/x"/><link rel="alternate" href="/yazi"/><updated>2026-12-24T01:00:00Z</updated></entry></feed>', SRC)
  assert.equal(b!.url, 'https://ornek.test/yazi')
  const page = parsePage('<a href="/news/yeni-model"><h3>Yeni model</h3></a><a href="/hakkinda">x</a><a href="https://baska.test/news/a">y</a>', { ...SRC, kind: 'page', url: 'https://ornek.test/news' })
  assert.deepEqual(page.map((p) => p.title), ['Yeni model'])
  assert.equal(newsKey('https://www.ornek.test/a/?utm_x=1&b=2'), 'ornek.test/a?b=2')
})

test('tarama: eski, görülmüş ve konu dışı kayıt elenir; sayfa kaynağının ilk taraması haber sayılmaz', async () => {
  const get = async (u: string) => {
    if (u.includes('bozuk')) throw new Error('HTTP 500')
    if (u.includes('/news')) return Buffer.from('<a href="/news/a">A haberi</a>')
    return Buffer.from(`${feed(2)}<item><title>AI old</title><link>https://ornek.test/eski</link><pubDate>Mon, 01 Dec 2025 00:00:00 GMT</pubDate></item><item><title>Spor sonuçları</title><link>https://ornek.test/spor</link><pubDate>Thu, 24 Dec 2026 06:00:00 GMT</pubDate></item>`)
  }
  const list: NewsSource[] = [{ ...SRC, filter: true }, { ...SRC, name: 'Sayfa', kind: 'page', url: 'https://ornek.test/news' }, { ...SRC, name: 'Bozuk', url: 'https://bozuk.test/rss' }]
  const h = await harvest(list, { get, now: NOW, maxAgeMs: 48 * 3_600_000, seen: (k) => k === 'ornek.test/haber-1', known: () => false })
  assert.deepEqual(h.items.map((i) => i.key), ['ornek.test/haber-2'])
  assert.deepEqual([h.baseline, Object.keys(h.errors)], [['ornek.test/news/a'], ['Bozuk']])
})

test('robots.txt: bota özel grup, en uzun kural ve joker', () => {
  const txt = 'User-agent: *\nDisallow: /ozel\nAllow: /ozel/acik\nDisallow: /*.pdf$\n\nUser-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /'
  assert.equal(robotsAllow(robotsRules(txt, 'ClaudeBot'), '/haber'), false)
  const all = robotsRules(txt, 'SetustuStudio')
  assert.deepEqual(['/haber', '/ozel/x', '/ozel/acik/1', '/a.pdf', '/a.pdf?x'].map((p) => robotsAllow(all, p)), [true, false, true, false, true])
})

const URL1 = 'https://www.ornek.test/haber-1/'
const PAGE = 'Örnek Lab today released Ornek 3, a language model with a context window of 256,000 tokens. “We built it for small teams,” said Ada Deneme, head of product. Price: 40 percent lower. Ornek 2 scored 61 and Ornek 3 scored 74.'
const dossier = (p: Record<string, unknown> = {}) => NewsDossier.parse({
  konu: 'Örnek Lab yeni modelini çıkardı', kategori: 'modeller',
  besn1k: {
    kim: { cevap: 'Örnek Lab', iddialar: ['C1'] }, ne: { cevap: 'Yeni model', iddialar: ['C1'] }, nerede: { cevap: 'BİLİNMİYOR' }, ne_zaman: { cevap: '24 Aralık 2026', iddialar: ['C1'] },
    neden: { cevap: 'Küçük ekipler için', iddialar: ['C3'] }, nasil: { cevap: 'BİLİNMİYOR' },
  },
  iddialar: [
    { id: 'C1', iddia: 'Örnek Lab, Ornek 3 modelini 24 Aralık 2026 tarihinde yayımladı', durum: 'TEYİTLİ', kaynaklar: ['K1'] },
    { id: 'C2', iddia: 'Ornek 3 tek seferde 256.000 belirteç okuyabiliyor', durum: 'TEYİTLİ', kaynaklar: ['K1'] },
    { id: 'C3', iddia: 'Şirket modeli küçük ekipler için geliştirdiğini söyledi', durum: 'TEK KAYNAK', kaynaklar: ['K1'], alinti: { kisi: 'Ada Deneme', asil: 'We built it for small teams', ceviri: 'Bunu küçük ekipler için yaptık' } },
    { id: 'C4', iddia: 'Şirkete göre fiyat yüzde 40 düştü', durum: 'TEK KAYNAK', kaynaklar: ['K1'] },
  ],
  kaynaklar: [{ id: 'K1', url: URL1, baslik: 'Ornek 3', yayinci: 'Örnek Lab', tur: 'birincil', koken: 'Örnek Lab', tarih: '2026-12-24' }],
  veri: [{ baslik: 'Ölçüm puanı', kaynak: 'K1', satirlar: [{ etiket: 'Ornek 2', deger: '61' }, { etiket: 'Ornek 3', deger: '74' }] }], ...p,
})
const pages = new Map([[URL1, PAGE]])
const para = 'Şirketin açıklamasına göre yeni model uzun belgeleri parçalara bölmeden okuyabiliyor ve bu sayede sözleşme ya da rapor gibi metinlerle çalışan ekiplerin işini kolaylaştırabiliyor [C2].'
const draft = () => NewsDraft.parse({
  baslik: 'Örnek Lab, uzun belgeler için Ornek 3 modelini yayımladı [C1]', spot: 'Şirket, küçük ekipler için geliştirdiğini söylediği modeli 24 Aralık 2026 tarihinde kullanıma açtı [C1, C3].', etiketler: ['Örnek Lab'],
  govde: [...Array.from({ length: 5 }, () => ({ tur: 'paragraf', metin: para })), { tur: 'arabaslik', metin: 'Şirketin açıkladığı fiyat düştü [C4]' }, ...Array.from({ length: 4 }, () => ({ tur: 'paragraf', metin: para }))],
})

test('bilgi notu kapısı: açılmamış kaynak, uydurma sayı ve alıntı geçmez', () => {
  assert.deepEqual(dossierProblems(dossier(), pages, NOW), [])
  assert.match(dossierProblems(dossier(), new Map(), NOW).join(' '), /açmadın/)
  const d = dossier()
  d.iddialar[1]!.iddia = 'Ornek 3 tek seferde 512.000 belirteç okuyabiliyor'
  d.iddialar[2]!.alinti!.asil = 'We built it for everyone'
  d.veri[0]!.satirlar[1]!.deger = '75'
  assert.match(dossierProblems(d, pages, NOW).join(' '), /512000.*harfi harfine yok.*75/)
  assert.match(dossierProblems(dossier(), pages, NOW + 6 * 86_400_000).join(' '), /Olay eski/)
  const second = dossier()
  second.kaynaklar[0]!.tur = 'ikincil'
  assert.match(dossierProblems(second, pages, NOW).join(' '), /TEYİTLİ için.*iki farklı siteden/)
})

test('metin kapısı: işaretler silinir, uzunluk ve kopya denetlenir', () => {
  assert.equal(untag('Model çıktı [C1, C2]. Fiyat açıklanmadı [BİLİNMİYOR].'), 'Model çıktı. Fiyat açıklanmadı.')
  assert.deepEqual(draftProblems(draft(), dossier(), pages), [])
  assert.deepEqual(copied('Bugün a language model with a context window of 256,000 tokens çıktı', [PAGE]).length, 1)
  assert.deepEqual(copied('“a language model with a context window of 256,000 tokens”', [PAGE]), [])
  const short = draft(); short.govde = short.govde.slice(0, 3)
  assert.match(draftProblems(short, dossier(), pages).join(' '), /sözcük/)
  const rows = dossier().veri[0]!.satirlar
  assert.deepEqual(chartProblems(rows, [{ etiket: 'ORNEK 2', deger: '61' }, { etiket: 'Ornek 3', deger: '74' }]), [])
  assert.equal(chartProblems(rows, [{ etiket: 'Ornek 2', deger: '61' }, { etiket: 'Ornek 3', deger: '47' }]).length, 1)
})

test('günlük sayı: hedef 8, eksik sonraki tura eklenir, son turlarda en az 4 için arama genişler', () => {
  const times = ['09:00', '12:00', '15:00', '18:00']
  const item = (i: number) => ({ at: new Date(NOW).toISOString(), title: `${i}`, category: 'gundem' as const, jobId: 'x', url: null, keys: [] })
  const q = (done: number, utc: string) => quota({ daily: 8, min: 4, times, publish: false, items: Array.from({ length: done }, (_, i) => item(i)) }, Date.parse(`2026-12-24T${utc}:00Z`))
  assert.equal(runsLeft(times, Date.parse('2026-12-24T06:00:00Z')), 3)
  assert.deepEqual(q(0, '06:00'), { count: 2, stretch: false })
  assert.deepEqual(q(1, '09:00'), { count: 3, stretch: false })
  assert.deepEqual(q(2, '12:00'), { count: 3, stretch: true })
  assert.deepEqual(q(5, '15:00'), { count: 3, stretch: false })
  assert.deepEqual(q(3, '15:00'), { count: 4, stretch: true })
  assert.deepEqual(q(8, '15:00'), { count: 0, stretch: false })
})

/** Uydurma model: her adımın görevini tanır ve teslim aracını çağırır. */
function fakeModel(o: { review?: () => unknown; draft?: () => unknown; imageFlaw?: string; approve?: () => unknown } = {}) {
  const seen: { system: string; user: string }[] = []
  const call = (name: string, args: unknown) => ({ content: null, toolCalls: [{ id: crypto.randomUUID(), name, arguments: JSON.stringify(args) }], promptTokens: 1, completionTokens: 1, costUsd: null })
  const model: ModelClient = {
    async chat({ messages, tools }: { messages: ChatMessage[]; tools: ToolSpec[] }) {
      const system = String(messages[0]!.content)
      const user = messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n')
      seen.push({ system, user })
      const used = messages.filter((m) => m.role === 'tool').length
      if (system.includes('gündem editörüsün')) return call('teslim', { adaylar: [{ konu: 'Örnek Lab yeni modeli', kategori: 'modeller', kayitlar: [1], neden: 'yeni model' }] })
      if (system.includes('araştırmacısın')) return used ? call('teslim', dossier()) : call('open_url', { url: URL1 })
      if (system.includes('haber yazarısın')) return call('teslim', o.draft?.() ?? draft())
      if (system.includes('denetçisisin') && tools.some((t) => t.name === 'open_url')) return used ? call('teslim', o.review?.() ?? { karar: 'HAZIR', hassas: false }) : call('open_url', { url: URL1 })
      if (system.includes('görsel denetçisisin')) return call('teslim', { yazilar: [], gercek_kisi: false, logo_ya_da_marka: false, gercek_fotograf_gibi_olay: false, kusur: o.imageFlaw ?? '', aciklama: 'Masanın üstünde duran asma kilit', aciklama_en: 'A padlock on a desk' })
      if (system.includes('kapak yönetmenisin')) return call('teslim', { sahne: 'A padlock resting on a wooden desk' })
      // Çizmekten kaçan ajan: iç görsel üretmeden teslim eder; kapak buna bağlı değildir.
      if (system.includes('görsel yönetmenisin')) return call('teslim', { gorseller: [] })
      if (system.includes('yayın onayından')) return call('teslim', o.approve?.() ?? { karar: 'YAYINLA', gerekce: 'Kapak ve metin uyumlu.' })
      throw new Error('beklenmeyen adım')
    },
  }
  return { model, seen }
}
const registry: Registry = { list: () => [], get: (name) => ({ name, group: 'g', description: '', dir: `/skills/${name}` }), body: async (n) => `${n} talimatı` } as Registry
const okBox: Sandbox = { run: async () => ({ exitCode: 0, stdout: '{"errors":[],"warnings":["Başlık 92 karakter (öneri: en çok 90)"]}', stderr: '' }) }

const jpg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==', 'base64')
const painter = (fail?: (n: number) => string | undefined) => {
  const p = { drawn: 0, image: (async () => { p.drawn++; const e = fail?.(p.drawn); if (e) throw new Error(e); return { bytes: jpg } }) as unknown as NonNullable<FlowDeps['image']> }
  return p
}
async function trial(o: { deps?: Partial<FlowDeps>; review?: () => unknown; draft?: () => unknown; imageFlaw?: string; approve?: () => unknown } = {}) {
  const { model, seen } = fakeModel(o)
  const store = o.deps?.store ?? new NewsStore()
  const events: JobEvent[] = []
  const jobDir = await mkdtemp(join(tmpdir(), 'haber-test-'))
  const get = async (u: string) => { if (u.endsWith('/robots.txt')) throw new Error('HTTP 404'); return Buffer.from(feed()) }
  const run = () => runNews({
    store, registry, model, sandbox: okBox, patterns: [], sources: [SRC], get,
    image: painter().image, wait: async () => {},
    open: async (url) => ({ url, finalUrl: url, status: 200, title: 'Ornek 3', text: PAGE, links: [], frameable: true }), ...o.deps,
  }, { jobId: 'is-1', jobDir, signal: new AbortController().signal, emit: (e) => events.push(e), now: NOW, count: 1, stretch: false })
  return { run, store, events, jobDir, seen }
}
const fakeSite = (post: () => Response) => {
  const sent: { url: string; init: RequestInit }[] = []
  const f = (async (url: string, init: RequestInit) => {
    sent.push({ url, init })
    return init.method === 'POST' && url.endsWith('/api/haber') ? post() : Response.json({ enabled: true, remainingToday: 8, publishedToday: 0, recent: [] })
  }) as typeof fetch
  return { site: new NewsSite('https://site.test', 'anahtar', f), sent }
}

test('tur: taslakta siteye gidilmez; yazar kaynak metnini ve adresini görmez', async () => {
  const t = await trial()
  const r = await t.run()
  assert.equal(r.done[0]!.title, 'Örnek Lab, uzun belgeler için Ornek 3 modelini yayımladı')
  assert.equal(r.done[0]!.url, null)
  const writer = t.seen.find((s) => s.system.includes('haber yazarısın'))!
  assert.doesNotMatch(writer.user, /ornek\.test|We built it|context window/)
  assert.match(writer.system, /ses profili/)
  const story = JSON.parse(await readFile(join(t.jobDir, '1-ornek-lab-yeni-modeli', 'haber.json'), 'utf8')) as { body: { text: string }[] }
  assert.doesNotMatch(JSON.stringify(story), /\[C\d/)
  // Aynı kayıt ikinci turda aday olmaz.
  assert.deepEqual(await t.run(), { done: [], skipped: [] })
})

test('tur: yayında site yanıtı işlenir, 409 haberi eler', async () => {
  const ok = fakeSite(() => Response.json({ url: 'https://site.test/tr/haberler/a' }, { status: 201 }))
  const a = await trial({ deps: { site: ok.site } })
  assert.equal((await a.run()).done[0]!.url, 'https://site.test/tr/haberler/a')
  assert.ok(ok.sent.every((s) => s.init.redirect === 'error' && s.url.startsWith('https://site.test/')))
  const dup = fakeSite(() => Response.json({ error: 'Aynı olay var.' }, { status: 409 }))
  const b = await trial({ deps: { site: dup.site } })
  const r = await b.run()
  assert.deepEqual([r.done.length, r.skipped[0]!.reason], [0, 'Site kabul etmedi: Aynı olay var.'])
  assert.ok(dup.sent.some((s) => s.url.endsWith('/gunluk')))
})

const posts = (sent: { url: string; init: RequestInit }[]) => sent.filter((x) => x.init.method === 'POST' && x.url.endsWith('/api/haber'))
test('kapak: ajan görsel aracını hiç çağırmasa da kod çizdirir; denetimden geçmezse haber yayımlanmaz', async () => {
  const ok = fakeSite(() => Response.json({ url: 'https://site.test/a' }, { status: 201 }))
  const one = painter()
  assert.equal((await (await trial({ deps: { site: ok.site, image: one.image } })).run()).done.length, 1)
  assert.equal(one.drawn, 1)
  const form = posts(ok.sent)[0]!.init.body as FormData
  assert.ok(form.get('kapak') instanceof File)
  assert.equal((JSON.parse(String(form.get('haber'))) as { coverAlt: string }).coverAlt, 'Masanın üstünde duran asma kilit')
  const bad = fakeSite(() => Response.json({ url: 'x' }, { status: 201 }))
  const five = painter()
  const r = await (await trial({ imageFlaw: 'Kesilmiş öğe', deps: { site: bad.site, image: five.image } })).run()
  assert.deepEqual([r.done.length, five.drawn, posts(bad.sent).length], [0, 5, 0])
  assert.match(r.skipped[0]!.reason, /görselsiz yayımlanmaz/)
})

test('kapak: sınır dolunca beklenir; servis çalışmıyorsa tur durur ve konu elenmiş sayılmaz', async () => {
  const site = fakeSite(() => Response.json({ url: 'https://site.test/a' }, { status: 201 }))
  const busy = painter((n) => (n < 3 ? 'HTTP 429' : undefined))
  assert.equal((await (await trial({ deps: { site: site.site, image: busy.image } })).run()).done.length, 1)
  for (const why of ['HTTP 429', 'HTTP 500']) {
    const t = await trial({ deps: { site: site.site, image: painter(() => why).image } })
    await assert.rejects(t.run, /Görsel (sınırı dolu|servisi yanıt vermiyor)/)
    assert.equal(t.store.data.seen['ornek.test/haber-1'], undefined)
  }
  const none = await trial({ deps: { site: site.site } })
  await assert.rejects(() => runNews({ store: none.store, registry, model: fakeModel().model, sandbox: okBox, patterns: [], sources: [SRC], site: site.site }, { jobId: 'x', jobDir: none.jobDir, signal: new AbortController().signal, emit: () => {}, now: NOW, count: 1, stretch: false }), /Kapaksız haber yayımlanmaz/)
})

test('onay ajanı: kapağı geri çevirirse yeniden çizilir, haberi reddederse yayımlanmaz', async () => {
  const site = fakeSite(() => Response.json({ url: 'https://site.test/a' }, { status: 201 }))
  let n = 0
  const p = painter()
  const t = await trial({ approve: () => (++n === 1 ? { karar: 'KAPAK', gerekce: 'Kapak konuyla ilgisiz.' } : { karar: 'YAYINLA', gerekce: 'Şimdi uygun oldu.' }), deps: { site: site.site, image: p.image } })
  assert.equal((await t.run()).done.length, 1)
  assert.equal(p.drawn, 2)
  assert.ok(t.seen.some((x) => x.system.includes('kapak yönetmenisin') && x.user.includes('Kapak konuyla ilgisiz.')))
  const before = posts(site.sent).length
  const no = await (await trial({ approve: () => ({ karar: 'REDDET', gerekce: 'Son bölüm yarım kalmış.' }), deps: { site: site.site } })).run()
  assert.match(no.skipped[0]!.reason, /yarım kalmış/)
  assert.equal(posts(site.sent).length, before)
})

test('kapağı eksik kalan haber, günün sınırı dolu olsa da turun başında tamamlanır', async () => {
  const sent: { url: string; body: unknown }[] = []
  const f = (async (url: string, init: RequestInit) => {
    sent.push({ url, body: init.body })
    return Response.json({ enabled: true, remainingToday: 0, publishedToday: 8, recent: [], missingCovers: [{ locale: 'tr', slug: 'eski', title: 'Eski haber', excerpt: 'Kapaksız çıkmış.' }] })
  }) as typeof fetch
  await (await trial({ deps: { site: new NewsSite('https://site.test', 'anahtar', f) } })).run()
  const form = sent.find((x) => x.url.endsWith('/api/haber/kapak'))!.body as FormData
  assert.deepEqual([form.get('slug'), form.get('alt'), form.get('kapak') instanceof File], ['eski', 'Masanın üstünde duran asma kilit', true])
})

test('tur: denetçinin reddi, hassas konu ve düzelmeyen metin yayımlanmaz', async () => {
  const site = fakeSite(() => Response.json({ url: 'x' }, { status: 201 }))
  const bulgular = [{ yer: 'Başlık', sorun: 'Sayı yanlış' }]
  for (const review of [{ karar: 'RED', hassas: false, bulgular }, { karar: 'HAZIR', hassas: true }, { karar: 'DUZELT', hassas: false, bulgular }]) {
    const r = await (await trial({ review: () => review, deps: { site: site.site } })).run()
    assert.deepEqual([r.done.length, r.skipped.length], [0, 1])
  }
  const bad = await (await trial({ deps: { site: site.site, sandbox: { run: async () => ({ exitCode: 1, stdout: '{"errors":["Başlık dayanaksız"],"warnings":[]}', stderr: '' }) } } })).run()
  assert.match(bad.skipped[0]!.reason, /Başlık dayanaksız/)
  assert.ok(!site.sent.some((s) => s.init.method === 'POST' && s.url.endsWith('/api/haber')))
  // Denetim betiği hiç çalışmıyorsa tur hata verir, haber geçmiş sayılmaz.
  await assert.rejects(async () => (await trial({ deps: { sandbox: { run: async () => ({ exitCode: 127, stdout: '', stderr: 'yok' }) } } })).run(), /betiği çalışmadı/)
})

test('denetim: yalnız dil önerisi kalan düzeltilmiş metin geçer, bilgi hatası geçmez', async () => {
  for (const [agir, done] of [[false, 1], [true, 0]] as const) {
    const t = await trial({ review: () => ({ karar: 'DUZELT', hassas: false, bulgular: [{ agir, yer: '[1]', sorun: 'Düzeltilmeli' }] }) })
    assert.equal((await t.run()).done.length, done)
    assert.ok(t.seen.filter((x) => x.system.includes('haber yazarısın')).length >= 2)
  }
})

test('ayarlar: anahtar istemciye gitmez, dosya yalnız sahibine açık, site değişince anahtar silinir', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'haber-ayar-')), 'news.json')
  const s = new NewsStore(file)
  assert.match((await s.update({ publish: true }, 'a'))!, /anahtarı girin/)
  assert.equal(await s.update({ key: 'gizli-anahtar', publish: true, enabled: true }, 'a@ornek.test', NOW), null)
  assert.equal(s.data.nextRunAt, '2026-12-24T12:00:00.000Z')
  assert.doesNotMatch(JSON.stringify(s.view(null)), /gizli-anahtar|a@ornek/)
  assert.equal((await stat(file)).mode & 0o777, 0o600)
  await s.patch({ runs: [{ at: new Date(NOW).toISOString(), jobId: 'x', note: null, done: 0, skipped: 0 }] })
  assert.equal((await NewsStore.load(file)).data.key, 'gizli-anahtar')
  assert.match((await NewsStore.load(file)).data.runs[0]!.note!, /yarım kaldı/)
  assert.match((await s.update({ siteUrl: 'https://baska.test' }, 'a'))!, /anahtarı girin/)
  assert.match((await s.update({ min: 9 }, 'a'))!, /büyük olamaz/)
})

test('zamanlama: iki başarısız tur akışı durdurur; geç kalan tur atlanır', async () => {
  const store = new NewsStore()
  await store.update({ enabled: true }, null, Date.parse('2026-12-24T05:00:00Z'))
  let n = 0
  const r = new NewsRunner({ store, ownerExists: () => true, start: () => ({ jobId: `is-${++n}`, result: Promise.reject(new Error('Kaynaklar okunamadı')) }) })
  const settle = async () => { while (r.running) await new Promise((f) => setTimeout(f, 5)) }
  await r.tick(Date.parse('2026-12-24T06:00:05Z')); await settle()
  assert.equal(store.data.enabled, true)
  await r.tick(Date.parse('2026-12-24T14:00:00Z')); await settle()
  assert.match(store.data.runs[0]!.note!, /atlandı/)
  await r.tick(Date.parse('2026-12-24T15:00:05Z')); await settle()
  assert.equal(store.data.enabled, false)
  assert.match(store.data.pausedReason!, /Üst üste 2 tur/)
})

test('haber.md biçimi: tablo hücresindeki dikey çizgi kaçırılır', () => {
  const d = dossier(); d.kaynaklar[0]!.baslik = 'A | B'
  assert.match(haberMd(draft(), d, '2026-12-24'), /Örnek Lab: A \\\| B/)
})

test('atıf paragraf boyunca taşınır; ilk anmada ve başlıkta aranır', () => {
  const d = dossier()
  const n = draft()
  n.govde[0] = { tur: 'paragraf', metin: 'Örnek Lab modeli küçük ekipler için geliştirdiğini söyledi [C3]. Fiyat yüzde 40 düştü [C4].' }
  n.govde[1] = { tur: 'paragraf', metin: 'Fiyat eskisinden yüzde 40 daha düşük oldu [C4]. Örnek Lab bunu açıkladı [C4].' }
  const f = (where: string, s: string) => `${where}: "${s}": C4 TEK KAYNAK; kaynağı cümlede söyle (… göre, … açıkladı)`
  assert.equal(carriedAttribution(f('Haber', 'Fiyat yüzde 40 düştü .'), n, d), true)
  assert.equal(carriedAttribution(f('Haber', 'Fiyat eskisinden yüzde 40 daha düşük oldu .'), n, d), false)
  assert.equal(carriedAttribution(f('Başlık', 'Fiyat yüzde 40 düştü'), n, d), false)
})

test('grafik değeri Türkçe biçime çevrilir', () => {
  assert.deepEqual(['82.7%', '%63,5', '1,234.5', '1.234', '61', '1.50 dolar', '100 %'].map(trValue), ['%82,7', '%63,5', '1.234,5', '1.234', '61', '1,50 dolar', '%100'])
})

test('grafik çubukları ortak başlangıçtan ve değerle orantılı olmalı', () => {
  const data = [{ etiket: 'A', deger: '%82,7' }, { etiket: 'B', deger: '%36,5' }]
  const bars = (b: [number, number], a: [number, number] = [30, 86]) => [{ etiket: 'A', bas: a[0], son: a[1] }, { etiket: 'B', bas: b[0], son: b[1] }]
  assert.deepEqual(barProblems(data, bars([30, 55])), [])
  assert.equal(barProblems(data, bars([27, 43], [32, 81])).length, 2)
  assert.deepEqual(barProblems(data, [{ etiket: 'A' }, { etiket: 'B' }]), ['çubuklar ölçülemedi'])
})
