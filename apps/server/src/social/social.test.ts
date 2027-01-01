import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChatMessage, ModelClient, ToolSpec } from '@setustu/agent'
import { SocialAccountInput, socialTimes, type JobEvent, type NewsItem, type SocialAccountRecord, type SocialDraft, type SocialItem, type SocialState } from '@setustu/shared'
import type { Registry } from '@setustu/skills'
import { createApp } from '../app.ts'
import { AuthStore, COOKIE } from '../auth.ts'
import { draftProblems, hasMoney, hasName, imageProblems, sections, similar, TEXT_RULES } from './checks.ts'
import { draftFile, nextKind, runSocial, type SocialDeps } from './flow.ts'
import { Instagram } from './instagram.ts'
import { nextRun, ScheduleStore } from '../schedules.ts'
import { SocialStore, syncSchedule } from './store.ts'

const NOW = Date.parse('2026-12-28T08:00:00Z')
const account = (p: Partial<SocialAccountRecord> = {}): SocialAccountRecord => ({ id: 'h1', platform: 'instagram', handle: 'ornekhesap', url: '', brand: null, language: 'tr', perDay: 3, from: '09:00', to: '18:00', method: 'chrome', guidance: 'Yönlendirme metni', ...p })
const item = (p: Partial<SocialItem> = {}): SocialItem => ({ accountId: 'h1', at: new Date(NOW).toISOString(), kind: 'bilgi', title: 'Yedek çalışıyor mu', topic: 'Yedekten geri dönme denemesi', jobId: 'x', source: null, posts: [{ platform: 'instagram', url: null }], ...p })
const draft = (p: Partial<SocialDraft> = {}): SocialDraft => ({
  baslik: 'Alan adınız kimin adına?', etiketler: ['#alanadı', '#websitesi'], sahne: 'A single brass key hanging on a hook in a studio',
  metin: 'Sitenizi yapan kişi alan adını kendi hesabından almış olabilir. Ayrıldığınızda alan adı da onda kalır.\n\nKayıt firmasının paneline kendi e-postanızla girebiliyor musunuz, bir deneyin. Giremiyorsanız devri şimdi isteyin.', ...p,
})

test('kapılar: para, müşteri adı, adres, emoji ve kaynakta olmayan sayı geçmez', () => {
  const p = (metin: string, source: string | null = null) => draftProblems(draft({ metin }), { source, items: [] }).join(' ')
  assert.deepEqual(draftProblems(draft(), { source: null, items: [] }), [])
  for (const s of ['Fiyatı düşük', 'ÜCRETSİZ deneyin', '500 TL', '₺500', 'on dolarlık', 'İndirim var']) assert.equal(hasMoney(s), true, s)
  for (const s of ['Stlye', 'eurythmics', 'bitler', 'Likidite', 'atlas']) assert.equal(hasMoney(s), false, s)
  assert.match(p('Talia Akarsu için yaptık'), /adı yazılamaz/)
  assert.match(p('https://setustu.com'), /adres/)
  assert.match(p('Harika 🚀'), /Emoji/)
  assert.match(p('İşletmelerin yüzde 60 kadarı'), /Kaynaksız/)
  assert.equal(p('Bu yüzden takvime yazın. '.repeat(8)), '')
  assert.match(p('Ücretsiz deneyin'), /"ücretsiz"/)
  assert.match(p('Tam 14 modül var', 'On üç modül: 13'), /14 kaynakta geçmiyor/)
  assert.match(draftProblems(draft(), { source: null, items: [item({ title: 'Alan Adınız Kimin Adına' })] }).join(), /daha önce/)
  assert.equal(similar('Yedekten geri dönme denemesi', 'Yedekten geri dönmeyi deneyin'), true)
  assert.equal(similar('Alan adının sahibi', 'Yedekten geri dönme denemesi'), false)
})

const seen = (p = {}) => ({ yazilar: ['Alan adınız', 'kimin adına?'], gercek_kisi: false, baska_logo: false, uygulama_ekrani: false, para: false, gercek_fotograf_gibi: false, amblem_gorunuyor: true, kusur: '', aciklama: 'Lacivert zeminde askıda duran pirinç anahtar.', ...p })
test('görsel kapısı: başlık harfi harfine, fazladan yazı ve gizlenen amblem yok', () => {
  assert.deepEqual(imageProblems(seen(), 'Alan adınız kimin adına?'), [])
  assert.equal(imageProblems(seen({ yazilar: ['Alan adiniz kimin adına?'] }), 'Alan adınız kimin adına?').length, 1)
  assert.equal(imageProblems(seen({ yazilar: ['Alan adınız kimin adına?', 'SetTrade'], amblem_gorunuyor: false }), 'Alan adınız kimin adına?').length, 2)
})

const long = 'Bu bölüm ürünün ne işe yaradığını anlatır. '.repeat(8)
const SITE = `# Setüstü — Türkçe\n\n## SetWallet\n${long}\n- Fiyat listesi: gizli satır\n\n## Talia Akarsu · Online Terapi\n${long}\n\n## Uzman AI ajanları (kurgusal karakterler)\n\nGiriş\n\n### Turin — Algoritmalar\n${long}\n\n# Setüstü — English\n\n## SetTrade\n${long}`
test('site dökümü: müşteri projesi, para satırı ve İngilizce bölüm ajana gitmez', () => {
  const s = sections(SITE)
  assert.deepEqual(s.map((x) => x.title), ['SetWallet', 'Karakter: Turin — Algoritmalar'])
  assert.doesNotMatch(JSON.stringify(s), /Fiyat|Talia|English/)
})

test('sıra: günde bir bilgi, bir tanıtım, bir haber; üçten sonra durur', () => {
  assert.equal(nextKind([], NOW, true), 'bilgi')
  assert.equal(nextKind([item()], NOW, true), 'tanitim')
  assert.equal(nextKind([item(), item({ kind: 'tanitim' })], NOW, true), 'haber')
  assert.equal(nextKind([item(), item(), item({ kind: 'tanitim' })], NOW, true), null)
  assert.equal(nextKind([item({ posts: [] })], NOW, true), 'bilgi', 'taslak yayın sayısından düşmez')
  assert.equal(nextKind([item({ at: '2026-12-27T10:00:00Z' })], NOW, true), 'bilgi')
})

/** SOF0 başlıklı en küçük JPEG: ölçü okunabilsin yeter. */
const jpeg = (w: number, h: number) => Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0xff, 0xd9])
const registry: Registry = { list: () => [], get: (name) => ({ name, group: 'g', description: '', dir: `/skills/${name}` }), body: async (n) => `${n} talimatı` } as Registry
type Answers = Partial<Record<'fikir' | 'metin' | 'kalite' | 'gorsel' | 'onay', (n: number) => unknown>>
function fakeModel(o: Answers = {}) {
  const calls: { step: string; user: string }[] = []
  const reply = (name: string, args: unknown) => ({ content: null, toolCalls: [{ id: crypto.randomUUID(), name, arguments: JSON.stringify(args) }], promptTokens: 1, completionTokens: 1, costUsd: null })
  const model: ModelClient = { async chat({ messages }: { messages: ChatMessage[]; tools: ToolSpec[] }) {
    const system = String(messages[0]!.content)
    const user = messages.filter((m) => m.role === 'user').map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n')
    const hit = (step: string) => { calls.push({ step, user }); return calls.filter((c) => c.step === step).length }
    const get = (step: keyof Answers) => { const n = hit(step); return o[step]?.(n) }
    if (system.includes('içerik editörüsün')) return reply('teslim', get('fikir') ?? { adaylar: [{ konu: 'Alan adının sahibi kim', aci: 'Alan adı kaydını kontrol etmek', kaynak: 0 }] })
    if (system.includes(' yazarısın')) return reply('teslim', get('metin') ?? draft())
    if (system.includes('kalite kontrol sorumlususun')) return reply('teslim', get('kalite') ?? { karar: 'HAZIR' })
    if (system.includes('görsel yönetmenisin')) {
      const last = String(messages.at(-1)!.content)
      return last.includes('Görsel geçti') ? reply('teslim', { tamam: true }) : hit('cizim') > 3 ? reply('atla', { neden: 'Üç deneme doldu' }) : reply('generate_image', { sahne: 'a key' })
    }
    if (system.includes('yayın öncesi denetçisisin')) return reply('teslim', get('gorsel') ?? seen())
    if (system.includes('onay yetkilisisin')) return reply('teslim', get('onay') ?? { karar: 'YAYINLA', gerekce: 'Metin ve görsel uyumlu.' })
    throw new Error('beklenmeyen adım')
  } }
  return { model, calls }
}

/** Sahte Instagram: istekleri kaydeder; görsel adresini yayın sırasında gerçekten çözmeye çalışır. */
function fakeInstagram(o: { publish?: () => Response | Promise<Response>; status?: string[]; captions?: string[] } = {}) {
  const sent: { url: string; method: string; body: string }[] = []
  const states = [...(o.status ?? ['IN_PROGRESS', 'FINISHED'])]
  const f = (async (url: string, init: RequestInit) => {
    const u = new URL(url)
    sent.push({ url, method: init.method!, body: String(init.body ?? '') })
    assert.equal(u.host, 'graph.instagram.com')
    if (u.pathname.endsWith('/me')) return Response.json({ data: [{ user_id: '17', username: 'ornekhesap' }] })
    if (u.pathname === '/refresh_access_token') return Response.json({ access_token: 'yeni-anahtar', token_type: 'bearer', expires_in: 5_184_000 })
    if (u.pathname.endsWith('/17/media') && init.method === 'GET') return Response.json({ data: (o.captions ?? []).map((caption) => ({ id: '1', caption })) })
    if (u.pathname.endsWith('/17/media')) return Response.json({ id: 'kap' })
    if (u.pathname.endsWith('/kap')) return Response.json({ status_code: states.length > 1 ? states.shift() : states[0] })
    if (u.pathname.endsWith('/media_publish')) return await (o.publish?.() ?? Response.json({ id: 'gonderi' }))
    if (u.pathname.endsWith('/gonderi')) return Response.json({ permalink: 'https://www.instagram.com/p/abc/' })
    return Response.json({ error: { message: 'bilinmeyen yol' } }, { status: 400 })
  }) as typeof fetch
  return { f, sent, api: new Instagram('gizli-anahtar', f, async () => {}) }
}

async function trial(o: { answers?: Answers; deps?: Partial<SocialDeps>; account?: Partial<SocialAccountRecord>; store?: SocialStore; size?: [number, number] } = {}) {
  const { model, calls } = fakeModel(o.answers)
  const store = o.store ?? new SocialStore()
  const events: JobEvent[] = []
  const jobDir = await mkdtemp(join(tmpdir(), 'ig-test-'))
  const prompts: string[] = []
  const run = () => runSocial({
    store, account: account(o.account), registry, model, patterns: [], news: [], siteUrl: 'https://site.test', siteText: async () => SITE, wait: async () => {}, page: async () => 'Haber metni',
    image: async (j) => { prompts.push(j.prompt); return { bytes: jpeg(1024, 1536) } }, finish: async (j) => { if (o.account?.brand) assert.equal(j.logo, undefined); else { assert.match(Buffer.from(j.logo!).toString(), /<svg/); assert.equal(j.logoPosition, 'alt-sol') } return jpeg(...(o.size ?? [1080, 1350])) }, ...o.deps,
  }, { jobId: 'is-1', jobDir, signal: new AbortController().signal, emit: (e) => events.push(e), now: NOW })
  return { run, store, calls, events, prompts }
}

test('akış: bağlantı yokken taslak kalır; başlık isteme birebir girer', async () => {
  const t = await trial()
  const r = await t.run()
  assert.deepEqual([r!.posts.length, r!.kind, r!.title], [0, 'bilgi', 'Alan adınız kimin adına?'])
  assert.match(t.prompts[0]!, /"Alan adınız kimin adına\?"/)
  assert.match(t.calls[0]!.user, /Yönlendirme metni/)
  assert.equal(t.store.data.items.length, 1)
})

test('akış: yayında görsel yalnız yayın süresince açık; metin, alt metin ve adres doğru', async () => {
  const ig = fakeInstagram({ captions: ['Elle paylaşılan gönderi'] })
  let open = 0
  const t = await trial({ deps: { publish: { target: { api: ig.api, accountId: '17' }, host: () => { open++; return { url: 'https://studio.test/sosyal-gorsel/a.jpg', close: () => { open-- } } } } } })
  const r = await t.run()
  assert.deepEqual([r!.posts, open], [[{ platform: 'instagram', url: 'https://www.instagram.com/p/abc/' }], 0])
  assert.match(t.calls[0]!.user, /Elle paylaşılan gönderi/)
  const made = new URLSearchParams(ig.sent.find((s) => s.method === 'POST')!.body)
  assert.equal(made.get('image_url'), 'https://studio.test/sosyal-gorsel/a.jpg')
  assert.match(made.get('caption')!, /#alanadı #websitesi$/)
  assert.equal(made.get('is_ai_generated'), null)
  assert.ok(ig.sent.every((s) => !s.url.includes('gizli-anahtar')))
})

test('akış: yayın hata verirse iş başarısız olur ve gönderi geçmişe girmez', async () => {
  const bad = { me: assert.fail, refresh: assert.fail, recent: async () => [], publish: async () => { throw new Error('kota doldu') } }
  const t = await trial({ deps: { publish: { target: { api: bad, accountId: '9' }, host: () => ({ url: 'https://studio.test/a.jpg', close: () => {} }) } } })
  await assert.rejects(t.run, /Instagram: kota doldu/)
  assert.equal(t.store.data.items.length, 0)
})

test('akış: başka marka kendi tanıtımıyla, amblemsiz, haber türü olmadan ve platformun ölçüsünde hazırlanır', async () => {
  const brand = { name: 'Örnek Fırın', about: 'Mahalle fırını. Ekşi mayalı ekmek yapar ve sabah yedide açılır.' }
  const store = new SocialStore()
  // Öbür hesabın gönderisi bu hesabın sırasını ve tekrar denetimini etkilemez.
  store.data.items = [item({ accountId: 'baska', kind: 'tanitim', posts: [], topic: 'Ekşi mayanın bakımı' }), item({ posts: [] })]
  const short = draft({ metin: 'Yarın sabah yedide fırındayız. Ekşi mayalı ekmek ilk tepside çıkıyor.', etiketler: ['#ekmek'] })
  const t = await trial({ store, account: { brand, platform: 'x', handle: 'ornekfirin' }, answers: {
    fikir: () => ({ adaylar: [{ konu: 'Ekşi mayanın bakımı', aci: 'Ekmeğin nasıl yapıldığı', kaynak: 1 }] }), metin: () => short, gorsel: () => seen({ amblem_gorunuyor: false }) } })
  const r = await t.run()
  assert.deepEqual([r!.kind, r!.accountId], ['tanitim', 'h1'])
  assert.match(t.calls[0]!.user, /Mahalle fırını/)
  assert.doesNotMatch(t.prompts[0]!, /Setüstü|emblem is added/)
  store.data.items = store.data.items.map((i) => ({ ...i }))
  assert.equal(nextKind(store.data.items.filter((i) => i.accountId === 'h1'), NOW, false, 2, ['bilgi', 'tanitim']), null, 'hesabın günlük sayısı')
})

test('metin sınırları: X 280 karakter; markanın kendi adı kendi hesabında yazılabilir', () => {
  const p = (d: SocialDraft, platform: 'x' | 'linkedin') => draftProblems(d, { source: null, items: [], rule: TEXT_RULES[platform] }).join(' ')
  assert.match(p(draft({ metin: 'Uzun cümle. '.repeat(30) }), 'x'), /en çok 280/)
  assert.equal(p(draft({ metin: 'Alan adınızın kaydı kimin üstünde? Kayıt firmasının paneline kendi e-postanızla girmeyi deneyin.' }), 'x'), '')
  assert.match(p(draft({ metin: 'Kısa bir metin, altmış karakteri ancak geçen bir metin olsun.' }), 'linkedin'), /çok kısa/)
  assert.deepEqual([hasName('Esen Soğutma servisi'), hasName('Esen Soğutma servisi', 'Esen Soğutma'), hasName('Talia Hanım', 'Esen Soğutma')], [true, false, true])
  assert.equal(hasMoney('New PRICING'), true)
})

test('saatler: aralığa dağılır, paylaşmaya vakit kalır; dar aralık kabul edilmez', () => {
  assert.deepEqual(socialTimes(3, '09:00', '18:00'), ['09:00', '13:00', '17:00'])
  assert.deepEqual(socialTimes(1, '10:30', '18:00'), ['10:30'])
  assert.deepEqual(socialTimes(3, '09:00', '11:00'), [])
  assert.deepEqual(socialTimes(1, '18:00', '09:00'), [])
  const { id: _, ...input } = account()
  assert.equal(SocialAccountInput.parse({ ...input, handle: '@ornek' }).handle, 'ornek')
  for (const bad of [{ to: '10:00' }, { url: 'javascript:alert(1)' }, { url: 'http://x.test' }, { handle: '@' }, { brand: { name: 'A', about: 'kısa' } }]) assert.equal(SocialAccountInput.safeParse({ ...input, ...bad }).success, false, JSON.stringify(bad))
  const at = (ms: number) => new Date(nextRun({ kind: 'days', days: [1, 2, 3, 4, 5, 6, 7], everyHours: null, times: ['13:00', '17:00'] }, '09:00', 'Europe/Istanbul', ms)!).toISOString()
  assert.deepEqual([at(Date.parse('2026-12-28T06:00:00Z')), at(Date.parse('2026-12-28T14:00:00Z'))], ['2026-12-28T10:00:00.000Z', '2026-12-29T06:00:00.000Z'])
})

test('eski kurulum: üç görev ve geçmiş @setustucom hesabına bağlanır, saatler değişmez; ikinci açılış bir şey yapmaz', async () => {
  const schedules = ScheduleStore.memory()
  for (const time of ['09:00', '13:00', '17:00']) await schedules.create({ name: time, task: 'Çeşitli konular', skill: null, projectId: null, tier: 'd', permission: 'auto', flow: 'social', time, timeZone: 'Europe/Istanbul', repeat: { kind: 'days', days: [1, 2, 3, 4, 5, 6, 7], everyHours: null } }, 'a@ornek.test', NOW)
  const s = new SocialStore()
  s.data.items = [item({ accountId: null })]
  await s.adopt(schedules); await s.adopt(schedules)
  const [a] = s.data.accounts
  assert.deepEqual([s.data.accounts.length, a!.handle, a!.method, a!.guidance, s.data.items[0]!.accountId], [1, 'setustucom', 'chrome', 'Çeşitli konular', a!.id])
  assert.deepEqual(schedules.list().map((x) => [x.time, x.enabled, x.accountId]), ['09:00', '13:00', '17:00'].map((t) => [t, true, a!.id]))
  await syncSchedule(schedules, a!, true, 'a@ornek.test', NOW)
  assert.equal(schedules.list().length, 3, 'saat değişmediyse görevler yerinde kalır')
  await syncSchedule(schedules, a!, false, 'a@ornek.test', NOW)
  assert.equal(s.view(schedules.list()).accounts[0]!.active, false)
  await syncSchedule(schedules, { ...a!, perDay: 2 }, true, 'a@ornek.test', NOW)
  const [one, ...others] = schedules.list()
  assert.deepEqual([others.length, one!.time, one!.repeat.kind === 'days' && one!.repeat.times, one!.enabled], [0, '09:00', ['17:00'], true])
  // Sahibinin yöneticiliği alındığı için duran görevi açan yönetici sahibi olur.
  await schedules.patch(one!.id, { enabled: false, pausedReason: 'Zamanlanmış görevleri yalnız yönetici çalıştırabilir.' })
  await syncSchedule(schedules, { ...a!, perDay: 2 }, true, 'b@ornek.test', NOW)
  assert.deepEqual(schedules.list().map((x) => [x.ownerId, x.enabled, x.pausedReason]), [['b@ornek.test', true, null]])
})

test('akış: görsel sınırı dolduysa başka fikir denenmez', async () => {
  let tries = 0
  const two = () => ({ adaylar: ['Alan adının sahibi kim', 'Sözleşmeyi saklama yeri'].map((konu) => ({ konu, aci: 'Kaydı kontrol etmek', kaynak: 0 })) })
  const t = await trial({ answers: { fikir: two }, deps: { image: async () => { tries++; throw new Error('Görsel üretilemedi (HTTP 429): sınır doldu') } } })
  await assert.rejects(t.run, /HTTP 429.*Sınır açılınca/)
  assert.equal(tries, 3, 'geçici sınır için iki kez beklenip yeniden denenir')
  assert.equal(t.calls.filter((c) => c.step === 'metin').length, 1)
})

test('akış: kalite kontrol düzelttirir; onay ajanı reddederse sıradaki aday denenir, hepsi elenirse iş başarısız olur', async () => {
  const a = await trial({ answers: { kalite: (n) => (n === 1 ? { karar: 'DUZELT', bulgular: [{ onemli: false, yer: 'Metin', sorun: 'Belirsiz cümle' }] } : { karar: 'HAZIR' }) } })
  assert.ok(await a.run())
  assert.match(a.calls.filter((c) => c.step === 'metin')[1]!.user, /Belirsiz cümle/)
  const always = (onemli: boolean) => trial({ answers: { kalite: () => ({ karar: 'DUZELT', bulgular: [{ onemli, yer: 'Metin', sorun: 'Aynı sorun sürüyor' }] }) } })
  const style = await always(false)
  assert.ok(await style.run(), 'yalnız dil önerisi gönderiyi düşürmez')
  assert.equal(style.calls.filter((c) => c.step === 'metin').length, 3)
  assert.match(style.calls.filter((c) => c.step === 'kalite')[1]!.user, /Önceki bulguların/)
  await assert.rejects((await always(true)).run, /giderilemedi/)
  const two = () => ({ adaylar: ['Alan adının sahibi kim', 'Sözleşmeyi saklama yeri'].map((konu) => ({ konu, aci: 'Kaydı kontrol etmek', kaynak: 0 })) })
  const b = await trial({ answers: { fikir: two, onay: (n) => (n === 1 ? { karar: 'REDDET', gerekce: 'Görsel konuyu anlatmıyor.' } : { karar: 'YAYINLA', gerekce: 'Sorun görmedim.' }) } })
  assert.equal((await b.run())!.topic, 'Sözleşmeyi saklama yeri')
  const ig = fakeInstagram()
  const c = await trial({ answers: { onay: () => ({ karar: 'REDDET', gerekce: 'Yanlış bilgi olabilir.' }) }, deps: { publish: { target: { api: ig.api, accountId: '17' }, host: () => assert.fail() } } })
  await assert.rejects(c.run, /Onay verilmedi: Yanlış bilgi/)
  assert.ok(!ig.sent.some((s) => s.method === 'POST'))
})

test('akış: geçmeyen görsel ve amblemsiz (ölçüye gelmemiş) görsel yayımlanmaz', async () => {
  const a = await trial({ answers: { gorsel: () => seen({ yazilar: ['Alan adnız'] }) } })
  await assert.rejects(a.run, /Üç deneme doldu/)
  assert.equal(a.prompts.length, 3)
  const b = await trial({ size: [1024, 1536] })
  await assert.rejects(b.run, /Üç deneme/)
  assert.equal(b.calls.some((c) => c.step === 'gorsel'), false)
})

test('akış: haber yoksa bilgi gönderisi çıkar; varsa yayımlanmış ve parasız haberden seçilir', async () => {
  const before = () => { const s = new SocialStore(); s.data.items = [item({ posts: [] }), item({ kind: 'tanitim', title: 'Kasa', topic: 'Parola kasası', posts: [] })]; return s }
  assert.equal((await (await trial({ store: before() })).run())!.kind, 'bilgi')
  const news = (title: string, url: string | null): NewsItem => ({ at: new Date(NOW - 3_600_000).toISOString(), title, category: 'gundem', jobId: 'h', url, keys: [] })
  const t = await trial({ store: before(), answers: { fikir: () => ({ adaylar: [{ konu: 'Yeni denetim kuralları', aci: 'Kuralların işletmeye etkisi', kaynak: 1 }] }) }, deps: { news: [news('10 milyar dolarlık yatırım', 'https://site.test/a'), news('Taslak haber', null), news('Denetim kuralları yayımlandı', 'https://site.test/b')] } })
  const r = await t.run()
  assert.deepEqual([r!.kind, r!.source], ['haber', 'https://site.test/b'])
  assert.doesNotMatch(t.calls[0]!.user, /milyar|Taslak haber/)
})

test('Instagram: yanıtsız kalan yayın yinelenmez, sonuç kabın durumundan okunur; hata anahtarı sızdırmaz', async () => {
  const post = { imageUrl: 'https://studio.test/a.jpg', caption: 'x', alt: 'y', ai: true }
  const lost = fakeInstagram({ status: ['FINISHED', 'PUBLISHED'], publish: () => { throw new Error('bağlantı koptu') } })
  assert.equal(await lost.api.publish('17', post), null)
  assert.equal(lost.sent.filter((s) => s.url.endsWith('media_publish')).length, 1)
  assert.match(lost.sent[0]!.body, /is_ai_generated=true/)
  const no = fakeInstagram({ status: ['FINISHED'], publish: () => Response.json({ error: { message: 'Kota doldu gizli-anahtar', code: 9 } }, { status: 400 }) })
  await assert.rejects(no.api.publish('17', post), (e: Error) => /Kota doldu …/.test(e.message) && !e.message.includes('gizli'))
  await assert.rejects(fakeInstagram({ status: ['ERROR'] }).api.publish('17', post), /işleyemedi \(ERROR\)/)
})

test('bağlantı: anahtar istemciye gitmez, dosya sahibine açık, haftalık yenilenir; aksarsa eldekiyle sürer', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'ig-ayar-')), 'social.json')
  const s = new SocialStore(file)
  const ig = fakeInstagram()
  const { id: _, ...input } = account()
  await assert.rejects(s.save({ ...input, method: 'otomatik' }), /platform bağlantısını kurun/)
  const tik = await s.save({ ...input, platform: 'tiktok' })
  await assert.rejects(s.connect(tik, 'x', ig.f), /TikTok bağlantısı henüz yok/)
  const other = await s.save({ ...input, handle: 'baskahesap' })
  await assert.rejects(s.connect(other, 'gizli-anahtar', ig.f), /@ornekhesap hesabına ait/)
  const a = await s.save(input)
  await assert.rejects(s.save({ ...input, handle: 'OrnekHesap' }), /zaten kayıtlı/)
  await s.connect(a, 'gizli-anahtar', ig.f, NOW)
  const seenBy = () => s.view([]).accounts.find((x) => x.id === a.id)!
  assert.equal(seenBy().connected, 'ornekhesap')
  assert.doesNotMatch(JSON.stringify(s.view([])), /gizli/)
  assert.equal((await stat(file)).mode & 0o777, 0o600)
  assert.equal(await s.target(a, ig.f, NOW), null, 'otomatik değilken hedef yok')
  const auto = await s.save({ ...input, method: 'otomatik' }, a.id)
  assert.ok(await s.target(auto, ig.f, NOW + 3_600_000))
  assert.equal(s.data.links[a.id]!.token, 'gizli-anahtar')
  const bad = (async () => Response.json({ error: { message: 'olmadı' } }, { status: 400 })) as unknown as typeof fetch
  assert.ok(await s.target(auto, bad, NOW + 2 * 86_400_000))
  assert.match(seenBy().problem!, /olmadı/)
  await s.target(auto, ig.f, NOW + 2 * 86_400_000)
  assert.deepEqual([(await SocialStore.load(file)).data.links[a.id]!.token, seenBy().problem], ['yeni-anahtar', null])
  // Hesap adı değişince eski anahtar düşer; anahtar silinince otomatik kapanır.
  await assert.rejects(s.save({ ...input, handle: 'yeniad', method: 'otomatik' }, a.id), /platform bağlantısını/)
  await s.connect(auto, '')
  assert.deepEqual([s.data.links, seenBy().connected, seenBy().method], [{}, null, 'elle'])
  await s.connect(a, 'gizli-anahtar', ig.f, NOW)
  await s.save({ ...input, handle: 'yeniad' }, a.id)
  assert.equal(seenBy().connected, null)
})

test('API: hesaplar yalnız yöneticiye açık; eklenen hesap kapalı başlar, açılınca görevi kurulur', async () => {
  const auth = AuthStore.memory()
  await auth.setUser('a@ornek.test', 'gizli-parola-1234'); await auth.setUser('b@ornek.test', 'gizli-parola-5678')
  const ig = fakeInstagram()
  const { app } = createApp({ registry, model: fakeModel().model, sandbox: { run: async () => ({ exitCode: 0, stdout: '', stderr: '' }) }, jobsDir: await mkdtemp(join(tmpdir(), 'jobs-')), allowedOrigins: [], auth: { store: auth }, fetchImpl: ig.f })
  const login = async (email: string, password: string) => {
    const r = await app.request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) })
    return `${COOKIE}=${/studio_oturum=([^;]+)/.exec(r.headers.get('set-cookie') ?? '')![1]}`
  }
  const [a, b] = [await login('a@ornek.test', 'gizli-parola-1234'), await login('b@ornek.test', 'gizli-parola-5678')]
  const req = (cookie: string, method: string, path: string, body?: unknown) => app.request(path, { method, headers: { 'content-type': 'application/json', cookie }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  const { id: _, ...input } = account()
  for (const [m, p, x] of [['GET', '/api/social'], ['POST', '/api/social/accounts', input], ['PATCH', '/api/social/accounts/x', { active: true }], ['DELETE', '/api/social/accounts/x'], ['POST', '/api/social/accounts/x/run', {}]] as const) assert.equal((await req(b, m, p, x)).status, 403, `${m} ${p}`)
  const made = await req(a, 'POST', '/api/social/accounts', input)
  assert.equal(made.status, 201)
  const one = ((await made.json()) as SocialState).accounts[0]!
  assert.deepEqual([one.active, one.connected], [false, null])
  type Row = { id: string; accountId: string | null; time: string; enabled: boolean }
  const schedules = async () => (await (await req(a, 'GET', '/api/schedules')).json()) as Row[]
  assert.equal((await schedules()).length, 0)
  const on = (await (await req(a, 'PATCH', `/api/social/accounts/${one.id}`, { active: true })).json()) as SocialState
  assert.equal(on.accounts[0]!.active, true)
  const [s] = await schedules()
  assert.deepEqual([s!.accountId, s!.time, s!.enabled], [one.id, '09:00', true])
  // Bağlı görev elle düzenlenemez ve silinemez; akış görevi doğrudan kurulamaz.
  const task = { name: 'X', task: 'Y', skill: null, projectId: null, tier: 'd', permission: 'auto', flow: null, repeat: { kind: 'monthly', day: 1 }, time: '10:00', timeZone: 'Europe/Istanbul' }
  assert.equal((await req(a, 'PATCH', `/api/schedules/${s!.id}`, task)).status, 400)
  assert.equal((await req(a, 'DELETE', `/api/schedules/${s!.id}`)).status, 400)
  assert.equal((await req(a, 'POST', '/api/schedules', { ...task, flow: 'social' })).status, 400)
  const linked = await (await req(a, 'PATCH', `/api/social/accounts/${one.id}`, { token: 'gizli-anahtar' })).text()
  assert.match(linked, /"connected":"ornekhesap"/)
  assert.doesNotMatch(linked, /gizli-anahtar/)
  const video = ((await (await req(a, 'POST', '/api/social/accounts', { ...input, platform: 'youtube' })).json()) as SocialState).accounts[1]!
  assert.match(await (await req(a, 'PATCH', `/api/social/accounts/${video.id}`, { active: true })).text(), /video üretmiyor/)
  assert.equal((await req(a, 'DELETE', `/api/social/accounts/${one.id}`)).status, 200)
  assert.equal((await schedules()).length, 0)
  assert.equal((await app.request('/sosyal-gorsel/yok.jpg')).status, 404)
})

test('taslak adı: yalnız @setustucom Instagram taslağı gonderi.md olur', () => {
  assert.equal(draftFile({ platform: 'instagram', handle: 'setustucom' }), 'gonderi.md')
  assert.equal(draftFile({ platform: 'linkedin', handle: 'setustucom' }), 'taslak-linkedin-setustucom.md')
  assert.equal(draftFile({ platform: 'instagram', handle: 'a/../b' }), 'taslak-instagram-a-..-b.md')
})
