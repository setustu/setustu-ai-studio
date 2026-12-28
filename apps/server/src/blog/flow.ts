// Blog akışı: haftanın konularını belirler ve her makaleyi araştırır, yazar, denetletir, İngilizceye çevirir, kapağını
// çizdirir, onaylatır ve yayımlar. Sırayı ve yayın kararını kod yönetir; ajanlar yalnız kendi adımını yapar.
import { downloadFile, proseCheck, visit, writeVersioned, type ImageGenerator, type ModelClient, type PageVisit, type ProsePattern } from '@setustu/agent'
import { BLOG_AREA_LABEL, BlogDossier, BlogDraft, BlogTopics, NewsApproval, NewsReview, type BlogItem, type BlogTopic, type JobEvent, type PlanItem, type Usage } from '@setustu/shared'
import type { BlogTopicsMail } from '../mail/mailer.ts'
import type { Registry } from '@setustu/skills'
import { untag } from '../news/checks.ts'
import { makeCover, type Wait } from '../news/cover.ts'
import { Robots, type Download } from '../news/feeds.ts'
import { pageOpener } from '../news/opener.ts'
import { Skipped, step, type StepDeps } from '../news/step.ts'
import { dayOf } from '../news/store.ts'
import { blockTexts, blogDossierProblems, blogDraftProblems, blogMd, englishProblems, pagesOf, plainBlog, topicProblems, wordsOf } from './checks.ts'
import * as P from './prompts.ts'
import type { BlogSite, BlogSiteState, SiteVersion } from './site.ts'
import { newTopic, type BlogStore } from './store.ts'

export interface BlogDeps {
  store: BlogStore; registry: Registry; model: ModelClient; patterns: ProsePattern[]
  siteUrl: string
  /** Verilmezse yazı taslak kalır. */
  site?: BlogSite
  image?: ImageGenerator; preview?: (b: Uint8Array) => Promise<Uint8Array>
  /** Testte ağa çıkmamak için. */
  get?: Download; open?: (url: string) => Promise<PageVisit>; siteText?: () => Promise<string>; wait?: Wait
}
export interface BlogContext { jobId: string; jobDir: string; signal: AbortSignal; emit(e: JobEvent): void; now: number }

const SPARES = 2
const WORDS = { min: 850, max: 1700 }
const EN_WORDS = { min: 850, max: 2400 }
const MAX_ROUNDS = 4

function tools(d: BlogDeps, c: BlogContext, names: string[]) {
  const total: Usage = { promptTokens: 0, completionTokens: 0, costUsd: null }
  const plan: PlanItem[] = names.map((content) => ({ content, status: 'pending' }))
  return {
    deps: {
      model: d.model, signal: c.signal, onEvent: c.emit,
      onUsage: (u) => { total.promptTokens += u.promptTokens; total.completionTokens += u.completionTokens; c.emit({ type: 'usage', usage: { ...total } }) },
    } satisfies StepDeps,
    say: (content: string) => c.emit({ type: 'message', role: 'assistant', content }),
    /** i, adım sayısına eşitse hepsi bitmiştir. */
    at: (i: number) => { plan.forEach((p, k) => { p.status = k < i ? 'completed' : k === i ? 'in_progress' : 'pending' }); c.emit({ type: 'plan', items: plan.map((p) => ({ ...p })) }) },
  }
}
async function skills<K extends string>(r: Registry, names: readonly K[]): Promise<Record<K, string>> {
  const missing = names.filter((n) => !r.get(n))
  if (missing.length) throw new Error(`Blog akışının skill'leri bulunamadı: ${missing.join(', ')}`)
  return Object.fromEntries(await Promise.all(names.map(async (n) => [n, await r.body(n)]))) as Record<K, string>
}
const siteText = (d: BlogDeps) => (d.siteText ?? (async () => Buffer.from(await downloadFile(`${d.siteUrl}/llms.txt`)).toString('utf8')))()
/** Sitede ve burada bugüne dek yazılanlar: aynı aramaya ikinci yazı çıkmaz. */
/** Daha önce yazılanlar. Siteye yayın açıkken yalnız yayımlananlar sayılır; taslak kalan konu yeniden yazılabilir. */
export const pastOf = (d: BlogDeps, s: BlogSiteState | null) => [...new Set([...(s?.posts.map((p) => p.title) ?? []), ...d.store.data.items.filter((i) => !d.site || i.url).flatMap((i) => [i.title, i.query])])]
async function ready(d: BlogDeps): Promise<BlogSiteState | null> {
  if (!d.site) return null
  const s = await d.site.state()
  if (!s.enabled) throw new Error('Sitede otomatik blog yayını kapalı. Site panelinde Blog bölümünden açın ya da burada "Siteye gönder"i kapatın.')
  return s
}

/** Haftanın konularını belirler ve kaydeder. Bitmiş ya da yazılmakta olan konular korunur. */
export async function planBlog(d: BlogDeps, c: BlogContext, o: { week: string; dates: string[] }): Promise<void> {
  const { deps, say, at } = tools(d, c, ['Eski yazıları oku', 'Konuları seç'])
  at(0)
  const { 'seo-geo-content': seo } = await skills(d.registry, ['seo-geo-content'])
  const state = await ready(d)
  const pages = pagesOf(await siteText(d), 'tr', d.siteUrl)
  const before = d.store.data.plan
  const kept = before?.week === o.week ? before.topics.filter((t) => t.status !== 'bekliyor') : []
  const dates = o.dates.filter((x) => !kept.some((t) => t.date === x && t.status !== 'elendi'))
  if (!dates.length) { say('Bu haftanın bütün günleri dolu; yeni konu gerekmiyor.'); at(2); return }
  const past = [...pastOf(d, state), ...kept.flatMap((t) => [t.title, t.query])]
  at(1)
  const count = dates.length + SPARES
  const { konular } = await step(deps, {
    name: 'Konu seçimi', tier: 'g', system: P.topicSystem(seo), schema: BlogTopics, maxSteps: 8, maxRejects: 6,
    task: `Bugün ${dayOf(c.now)}. Tam ${count} konu ver. İlk ${dates.length} tanesi bu hafta yazılacak${dates.length > 4 ? ' ve dört alanın hepsini kapsayacak' : ' ve farklı alanlardan olacak'}; son ${SPARES} tanesi yedek.\n\nBugüne dek yazılanlar:\n${past.map((t) => `- ${t}`).join('\n') || '- henüz yok'}\n\nSitenin sayfaları:\n${P.linkList(pages)}`,
    check: (v) => topicProblems(v, { count, perArea: dates.length, past }),
  })
  const topics = konular.map((k, i) => newTopic({ area: k.alan, title: k.baslik, query: k.sorgu, why: k.neden, date: dates[i] ?? null }))
  await d.store.patch({ plan: { week: o.week, topics: [...kept, ...topics], mailedAt: null, mailError: null } })
  say(`Haftanın konuları:\n${topics.map((t) => `- ${t.date ? dayName(t.date) : 'Yedek'}: ${t.title} (${BLOG_AREA_LABEL[t.area]}, hedef arama: ${t.query})`).join('\n')}`)
  at(2)
}

export const dayName = (day: string) => new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', day: 'numeric', month: 'long', weekday: 'long' }).format(new Date(`${day}T00:00:00Z`))
/** Konu listesi e-postasının verisi (mail/templates/blog-konulari.hbs). */
export function planMail(store: BlogStore, manageUrl: string): BlogTopicsMail {
  const p = store.data.plan!
  const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
  return {
    week: `${dayName(p.week).replace(/ \p{L}+$/u, '')} haftası`, manageUrl,
    topics: p.topics.filter((t) => t.status === 'bekliyor').sort((a, b) => (a.date ?? '9').localeCompare(b.date ?? '9')).slice(0, 14)
      .map((t) => ({ day: t.date ? dayName(t.date) : 'Yedek konu', title: t.title, area: BLOG_AREA_LABEL[t.area], query: t.query, why: cut(t.why, 400) })),
  }
}

const version = (v: BlogDraft, alt: string): SiteVersion => ({
  title: untag(v.baslik), slug: v.adres, excerpt: untag(v.ozet), tags: v.etiketler.map(untag), coverAlt: alt,
  body: v.govde.map((b) => (b.tur === 'liste' ? { type: 'list', items: b.maddeler.map(untag) } : { type: b.tur === 'arabaslik' ? 'heading' : 'paragraph', text: untag(b.metin) })),
})
/** Yazıda gerçekten dayanılan kaynaklar: metindeki [C1] işaretlerinin defterdeki kaynakları. */
export function usedSources(v: BlogDraft, d: BlogDossier): BlogDossier['kaynaklar'] {
  const claims = new Set([v.baslik, v.ozet, ...v.govde.flatMap(blockTexts)].join('\n').match(/\bC\d+\b/g) ?? [])
  const ids = new Set(d.iddialar.filter((c) => claims.has(c.id)).flatMap((c) => c.kaynaklar))
  return d.kaynaklar.filter((k) => ids.has(k.id))
}
const clean = (v: BlogDraft): BlogDraft => ({ ...v, baslik: untag(v.baslik), ozet: untag(v.ozet), govde: v.govde.map((b) => (b.tur === 'liste' ? { ...b, maddeler: b.maddeler.map(untag) } : { ...b, metin: untag(b.metin) })) })
const findings = (r: NewsReview) => r.bulgular.map((b) => `- ${b.yer}: ${b.sorun}${b.oneri ? ` Öneri: ${b.oneri}` : ''}`).join('\n')
const verdictRules = (v: NewsReview) => [
  ...(v.karar === 'HAZIR' && v.bulgular.length ? ['HAZIR kararında bulgu olmaz; düzeltilmesi gereken varsa DUZELT ver.'] : []),
  ...(v.karar !== 'HAZIR' && !v.bulgular.length ? ['Bulgu yaz.'] : []),
]
/** Yaz, denetlet, düzelt. Bilgi hatası kalan metin elenir; yalnız dil önerisi kaldıysa sürer. */
async function polish(who: string, write: (f?: { draft: BlogDraft; review: NewsReview }) => Promise<BlogDraft>, review: (v: BlogDraft) => Promise<NewsReview>): Promise<BlogDraft> {
  let draft = await write()
  for (let round = 1; ; round++) {
    const r = await review(draft)
    const why = r.bulgular.map((b) => b.sorun).join(' ').slice(0, 500)
    if (r.hassas) throw new Skipped(`${who}: denetçi konuyu hassas buldu.`)
    if (r.karar === 'HAZIR' || (r.karar === 'DUZELT' && round > 1 && r.bulgular.every((b) => !b.agir))) return draft
    if (r.karar === 'RED') throw new Skipped(`${who}: denetçi reddetti. ${why}`)
    if (round >= MAX_ROUNDS) throw new Skipped(`${who}: denetim bulguları giderilemedi. ${why}`)
    draft = await write({ draft, review: r })
  }
}

export async function writeBlog(d: BlogDeps, c: BlogContext, topic: BlogTopic): Promise<BlogItem> {
  const { deps, say, at } = tools(d, c, ['Araştır', 'Türkçesini yaz ve denetlet', 'İngilizcesini yaz ve denetlet', 'Kapağı çizdir', 'Onay ve yayın'])
  const save = async (path: string, content: string) => c.emit({ type: 'file', ...await writeVersioned(c.jobDir, path, content) })
  const s = await skills(d.registry, ['content-research', 'blog-writing', 'human-writing', 'seo-geo-content', 'content-review', 'illustration-prompt'])
  if (d.site && !d.image) throw new Error('Görsel servisi bağlı değil. Kapaksız makale yayımlanmaz; Ayarlar bölümünden ChatGPT bağlantısını açın.')
  const state = await ready(d)
  if (state && !state.remainingThisWeek) throw new Skipped('Sitenin haftalık makale sınırı dolmuş.')
  const text = await siteText(d)
  const trPages = pagesOf(text, 'tr', d.siteUrl)
  const enPages = pagesOf(text, 'en', d.siteUrl)
  const own = topic.area === 'setustu'
  const about = `Bugün ${dayOf(c.now)}.\n${P.topicText(topic)}`

  // 1. Araştırma. Açılan sayfalar yazı boyunca saklanır; kapılar iddiayı bu metinle karşılaştırır, denetçi aynı metni okur.
  at(0)
  say(`Araştırılıyor: ${topic.title}`)
  const pages = new Map<string, string>()
  const opener = pageOpener({ pages, robots: new Robots(d.get), open: d.open ?? visit, emit: c.emit })
  const dossier = await step(deps, {
    name: 'Araştırma', tier: 'd', system: P.researchSystem(own, s['content-research']), schema: BlogDossier, tools: [opener(new Set(), 14)], canSkip: true, maxSteps: 30, maxRejects: 7,
    task: `${about}${own ? `\n\nSitenin sayfaları:\n${P.linkList(trPages)}` : ''}`,
    check: (v) => blogDossierProblems(v, pages, { own, site: d.siteUrl }),
  })
  await save('defter.json', JSON.stringify(dossier, null, 2))

  // 2. Türkçe metin
  at(1)
  const links = { tr: new Set(trPages.map((p) => p.url)), en: new Set(enPages.map((p) => p.url)) }
  const slugs = state?.posts.map((p) => p.slug) ?? []
  let soft = 0
  const tr = await polish('Türkçe metin', (f) => {
    say(f ? 'Denetçinin bulguları düzeltiliyor.' : 'Yazılıyor.')
    return step(deps, {
      name: 'Yazım', tier: 'g', system: P.writeSystem(d.store.data.voice, { blog: s['blog-writing'], human: s['human-writing'], seo: s['seo-geo-content'] }), schema: BlogDraft, maxSteps: 12, maxRejects: 8,
      task: `${about}\n\nDefter:\n${P.dossierText(dossier)}\n\nBağlantı verilebilecek sayfalar:\n${P.linkList(trPages)}${f ? `\n\nÖnceki metnin:\n${JSON.stringify(f.draft, null, 1)}\n\nBağımsız denetçinin bulguları. Yalnız gösterilen yerleri değiştir, gerisini ve işaretleri koru, yeni bilgi ekleme; öneriyi uygulayamıyorsan o cümleyi çıkar:\n${findings(f.review)}` : ''}`,
      check: (v) => {
        const hard = blogDraftProblems(v, { lang: 'tr', links: links.tr, own, ...WORDS, dossier, query: topic.query, pages, slugs })
        if (hard.length || soft >= 2) return hard
        const notes = proseCheck(plainBlog(v), d.patterns).slice(0, 8).map((x) => `Doğal yazım: "${x.text}": ${x.advice} (Bağlamda doğruysa bırakabilirsin.)`)
        if (notes.length) soft++
        return notes
      },
    })
  }, async (v) => {
    say(`Denetleniyor: ${untag(v.baslik)}`)
    const seen = new Set<string>()
    const r = await step(deps, {
      name: 'Denetim', tier: 'g', system: P.reviewSystem(s['content-review']), schema: NewsReview, tools: [opener(seen, 14)], maxSteps: 20,
      task: `${about}\n\nYazı:\n\n${P.numbered(v)}\n\nKaynaklar:\n${dossier.kaynaklar.map((k) => `- ${k.id} (${k.tur}) ${k.yayinci}: ${k.baslik} ${k.url}`).join('\n')}`,
      check: (x) => [...dossier.kaynaklar.filter((k) => !seen.has(k.url)).map((k) => `${k.id} kaynağını açmadın: ${k.url}`), ...verdictRules(x)],
    })
    await save('denetim.json', JSON.stringify(r, null, 2))
    return r
  })
  await save('makale-tr.md', blogMd(tr))

  // 3. İngilizce sürüm: çeviri ayrı bir adımda yapılır, ayrı bir denetçi Türkçesiyle karşılaştırır.
  at(2)
  say('İngilizce sürüm hazırlanıyor.')
  const base = clean(tr)
  const en = await polish('İngilizce metin', (f) => step(deps, {
    name: 'İngilizce', tier: 'g', system: P.englishSystem(s['human-writing']), schema: BlogDraft, maxSteps: 10, maxRejects: 7,
    task: `Turkish article:\n${JSON.stringify(base, null, 1)}\n\nEnglish pages you may link to:\n${P.linkList(enPages)}${f ? `\n\nYour previous version:\n${JSON.stringify(f.draft, null, 1)}\n\nFindings of the independent reviewer. Fix only these places:\n${findings(f.review)}` : ''}`,
    check: (v) => englishProblems(v, base, { lang: 'en', links: links.en, own, ...EN_WORDS }),
  }), (v) => step(deps, {
    name: 'İngilizce denetim', tier: 'g', system: P.englishReviewSystem, schema: NewsReview, maxSteps: 6,
    task: `Turkish:\n\n${P.numbered(base)}\n\nEnglish:\n\n${P.numbered(v)}`, check: verdictRules,
  }))
  await save('makale-en.md', blogMd(en))

  const item: BlogItem = { at: new Date(c.now).toISOString(), title: base.baslik, query: topic.query, area: topic.area, jobId: c.jobId, url: null, urlEn: null }
  if (!d.image) { say(`Taslak hazır (görsel servisi bağlı olmadığı için kapaksız): ${item.title}`); return item }

  // 4. Kapak, 5. onay ve yayın
  at(3)
  say('Kapak hazırlanıyor.')
  const body = P.numbered(base)
  const cover = (rejected?: string) => makeCover(deps, { image: d.image!, preview: d.preview, wait: d.wait, jobDir: c.jobDir, folder: 'gorsel', signal: c.signal, emit: c.emit, say, text: body, illustration: s['illustration-prompt'], rejected })
  let front = await cover()
  at(4)
  const past = pastOf(d, state)
  for (let round = 1; ; round++) {
    const v = await step(deps, {
      name: 'Yayın onayı', tier: 'g', system: P.approveSystem, schema: NewsApproval, images: front.images, maxSteps: 4,
      task: `${P.topicText(topic)}\nKapak açıklaması: ${front.alt}\n\nEski yazılar:\n${past.slice(0, 60).map((t) => `- ${t}`).join('\n') || '- yok'}\n\n${body}\n\nİngilizce başlık ve özet: ${untag(en.baslik)} / ${untag(en.ozet)}`,
    })
    if (v.karar === 'YAYINLA') { say(`Onaylandı: ${v.gerekce}`); break }
    if (v.karar === 'REDDET' || round >= 3) throw new Skipped(`Onay verilmedi: ${v.gerekce}`)
    say(`Onay ajanı kapağı geri çevirdi, yeniden çiziliyor: ${v.gerekce}`)
    front = await cover(v.gerekce)
  }
  const article = {
    area: topic.area, tr: version(tr, front.alt), en: version(en, front.altEn),
    sources: own ? [] : usedSources(tr, dossier).map((k) => ({ title: k.baslik, publisher: k.yayinci, url: k.url, primary: k.tur === 'birincil' })),
  }
  await save('makale.json', JSON.stringify(article, null, 2))
  if (!d.site) { say(`Taslak hazır, yayımlanmadı: ${item.title}\n${wordsOf(tr)} sözcük, ${new Set(tr.govde.flatMap(blockTexts).join(' ').match(/\]\(/g) ?? []).size ? 'iç bağlantılı' : 'bağlantısız'}.`); at(5); return item }
  c.signal.throwIfAborted()
  const r = await d.site.publish(article, front.bytes)
  if (!r.ok) {
    if (r.status === 409 || r.status === 422) throw new Skipped(`Site kabul etmedi: ${r.error}`)
    throw new Error(`Makale siteye gönderilemedi: ${r.error}`)
  }
  say(`Yayımlandı: ${item.title}\n${r.url}${r.urlEn ? `\n${r.urlEn}` : ''}`)
  at(5)
  return { ...item, url: r.url, urlEn: r.urlEn }
}
