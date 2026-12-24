// Haber turu. Sırayı, sayıyı ve yayın kararını kod yönetir; ajanlar yalnız kendi adımını yapar.
// Okuyan ile yazan ayrıdır: yazar kaynak metni hiç görmez, yalnız bilgi notundan yazar.
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  imageTool, proseCheck, readVersion, visit, writeVersioned,
  type ImageGenerator, type ImagePart, type ModelClient, type PageVisit, type ProsePattern, type Sandbox, type Tool,
} from '@setustu/agent'
import {
  NEWS_CATEGORY_LABEL, NewsApproval, NewsArt, NewsDossier, NewsDraft, NewsImageCheck, NewsPicks, NewsReview,
  type JobEvent, type NewsItem, type NewsPick, type PlanItem, type Usage,
} from '@setustu/shared'
import type { Registry } from '@setustu/skills'
import { barProblems, carriedAttribution, chartProblems, dossierProblems, draftProblems, haberMd, plainText, styleNotes, trValue, untag } from './checks.ts'
import { harvest, newsKey, Robots, type Download, type FeedItem } from './feeds.ts'
import * as P from './prompts.ts'
import { makeCover, patient, type Wait } from './cover.ts'
import type { MissingCover, NewsSite, SiteStory } from './site.ts'
import { NEWS_SOURCES, type NewsSource } from './sources.ts'
import { Skipped, step, StepFailed, type StepDeps } from './step.ts'
import { dayOf, type NewsStore } from './store.ts'

export interface FlowDeps {
  store: NewsStore; registry: Registry; model: ModelClient; sandbox: Sandbox; patterns: ProsePattern[]
  image?: ImageGenerator
  preview?: (b: Uint8Array) => Promise<Uint8Array>
  site?: NewsSite
  sources?: readonly NewsSource[]
  get?: Download
  open?: (url: string) => Promise<PageVisit>
  /** Testte beklemeyi atlar. */
  wait?: Wait
}
export interface RunContext { jobId: string; jobDir: string; signal: AbortSignal; emit(e: JobEvent): void; now: number; /** Hedef sayı. */ count: number; /** Bugün en az sayının altında kalma riski var: daha geniş zaman ve daha çok aday. */ stretch: boolean }
export interface RunOutcome { done: NewsItem[]; skipped: { title: string; reason: string }[] }

const HOUR = 3_600_000
const LANES = 2
const MAX_WRITES = 5
const slugOf = (s: string) => s.toLocaleLowerCase('tr').replace(/[ıİ]/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ç/g, 'c').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'haber'
const isStop = (e: unknown) => e instanceof Error && e.name === 'AbortError'

export async function runNews(d: FlowDeps, c: RunContext): Promise<RunOutcome> {
  const say = (content: string) => c.emit({ type: 'message', role: 'assistant', content })
  const total: Usage = { promptTokens: 0, completionTokens: 0, costUsd: null }
  const deps: StepDeps = {
    model: d.model, signal: c.signal, onEvent: c.emit,
    onUsage: (u) => { total.promptTokens += u.promptTokens; total.completionTokens += u.completionTokens; c.emit({ type: 'usage', usage: { ...total } }) },
  }
  const plan: PlanItem[] = ['Kaynakları tara', 'Konuları seç', `Haberleri hazırla (hedef ${c.count})`, 'Raporu yaz'].map((content) => ({ content, status: 'pending' }))
  const at = (i: number) => { plan.forEach((p, k) => { p.status = k < i ? 'completed' : k === i ? 'in_progress' : 'pending' }); c.emit({ type: 'plan', items: plan.map((p) => ({ ...p })) }) }

  const names = ['news-editor', 'human-writing', 'seo-geo-content', 'content-review', 'illustration-prompt'] as const
  const missing = names.filter((n) => !d.registry.get(n))
  if (missing.length) throw new Error(`Haber akışının skill'leri bulunamadı: ${missing.join(', ')}`)
  const [newsEditor, human, seo, contentReview, illustration] = await Promise.all(names.map((n) => d.registry.body(n))) as [string, string, string, string, string]

  // 1. Tara
  at(0)
  const site = d.site ? await d.site.state() : null
  if (site && !site.enabled) throw new Error('Sitede otomatik yayın kapalı. Site panelinde Haberler bölümünden açın ya da burada "Siteye gönder"i kapatın.')
  if (d.site && !d.image) throw new Error('Görsel servisi bağlı değil. Kapaksız haber yayımlanmaz; Ayarlar bölümünden ChatGPT bağlantısını açın.')
  for (const m of site?.missingCovers?.slice(0, 4) ?? []) await repairCover(d, c, deps, m, illustration, say)
  const count = site ? Math.min(c.count, site.remainingToday) : c.count
  if (!count) { say('Sitenin günlük sınırı dolmuş; bu turda haber yazılmadı.'); return { done: [], skipped: [] } }
  const data = d.store.data
  const recent = new Set([...data.items.filter((i) => c.now - Date.parse(i.at) < 14 * 24 * HOUR).flatMap((i) => i.keys), ...(site?.recent.map((r) => r.sourceKey) ?? [])])
  const sources = d.sources ?? NEWS_SOURCES
  const h = await harvest(sources, { ...(d.get ? { get: d.get } : {}), now: c.now, maxAgeMs: (c.stretch ? 84 : 48) * HOUR, seen: (k) => k in data.seen || recent.has(k), known: (s) => data.known.includes(s) })
  const failed = Object.keys(h.errors)
  const stamp = new Date(c.now).toISOString()
  await d.store.patch({
    sourceErrors: h.errors, seen: { ...data.seen, ...Object.fromEntries(h.baseline.map((k) => [k, stamp])) },
    known: [...new Set([...data.known, ...sources.filter((s) => s.kind === 'page' && !h.errors[s.name]).map((s) => s.name)])],
  })
  if (failed.length === sources.length) throw new Error('Kaynakların hiçbiri okunamadı; internet bağlantısını kontrol edin.')
  say(`${sources.length - failed.length} kaynak okundu, ${h.items.length} yeni kayıt var.${failed.length ? ` Okunamayan: ${failed.join(', ')}.` : ''}`)
  if (!h.items.length) return { done: [], skipped: [] }

  // 2. Seç
  at(1)
  const robots = new Robots(d.get)
  const list = h.items.slice(0, 160)
  const openable = await Promise.all(list.map((i) => robots.allowed(i.url).catch(() => false)))
  const today = data.items.filter((i) => dayOf(i.at) === dayOf(c.now))
  const written = [...new Set([...data.items.slice(0, 60).map((i) => i.title), ...(site?.recent.map((r) => r.title) ?? [])])]
  const want = Math.min(12, count + (c.stretch ? 6 : 4))
  const picks = await step(deps, {
    name: 'Konu seçimi', tier: 'd', system: P.pickSystem(), schema: NewsPicks, maxSteps: 6,
    task: `Bugün ${dayOf(c.now)}. Bu turda ${count} haber yayımlanacak; elenenler olacağı için önem sırasıyla en çok ${want} aday ver.
Günün hedef dağılımı: 3 modeller, 2 sirketler, 2 gundem, 1 magazin. Bugün yazılanlar: ${today.map((i) => i.category).join(', ') || 'yok'}. Dağılım yol göstericidir; iyi konu yoksa kategori boş kalabilir.

Son 14 günde yazdıklarımız:
${written.map((t) => `- ${t}`).join('\n') || '- yok'}

Kayıtlar (numara | kaynak | tarih | sayfa | başlık: özet):
${list.map((i, n) => `${n + 1} | ${i.source} | ${i.date?.slice(0, 16) ?? 'yeni'} | ${openable[n] ? 'açık' : 'kapalı'} | ${i.title}${i.summary ? `: ${i.summary.slice(0, 180)}` : ''}`).join('\n')}`,
    check: (v) => {
      const used = v.adaylar.flatMap((a) => a.kayitlar)
      return [...(used.some((n) => n < 1 || n > list.length) ? ['Listede olmayan kayıt numarası var.'] : []), ...(new Set(used).size !== used.length ? ['Aynı kayıt iki adayda kullanılmış.'] : [])]
    },
  })
  const queue = picks.adaylar.slice(0, want)
  say(queue.length ? `Adaylar:\n${queue.map((p, i) => `${i + 1}. ${p.konu} (${NEWS_CATEGORY_LABEL[p.kategori]})`).join('\n')}` : 'Bu turda haber değeri taşıyan yeni konu bulunamadı.')

  // 3. Hazırla: hedefe ulaşana ya da adaylar bitene kadar. Yeterli iyi haber yoksa az haberle biter; kapılar gevşemez.
  at(2)
  const out: RunOutcome = { done: [], skipped: [] }
  let fatal: Error | undefined
  let slots = count
  let index = 0
  const lane = async () => {
    while (!fatal && !c.signal.aborted && slots > 0 && queue.length) {
      const pick = queue.shift()!
      const n = ++index
      slots--
      const rows = pick.kayitlar.map((k) => list[k - 1]!)
      // Bir kez denenen kayıt, sonucu ne olursa olsun yeniden aday olmaz.
      const tried = async (extra: string[] = []) => d.store.patch({ seen: { ...d.store.data.seen, ...Object.fromEntries([...rows.map((r) => r.key), ...extra].map((k) => [k, stamp])) } })
      try {
        const item = await story(d, c, deps, { pick, rows, n, robots, all: h.items, recent, skills: { newsEditor, human, seo, contentReview, illustration }, say })
        out.done.push(item)
        await tried(item.keys)
        await d.store.patch({ items: [item, ...d.store.data.items] })
      } catch (e) {
        slots++
        if (isStop(e) || c.signal.aborted) return
        if (!(e instanceof Skipped) && !(e instanceof StepFailed)) { fatal ??= e as Error; return }
        await tried()
        out.skipped.push({ title: pick.konu, reason: e.message })
        say(`Elendi: ${pick.konu}\nNeden: ${e.message}`)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(LANES, count) }, lane))
  if (c.signal.aborted) throw new DOMException('Durduruldu', 'AbortError')
  await d.site?.log([...out.skipped.map((s) => ({ kind: 'skipped' as const, title: s.title, detail: s.reason })), ...(fatal ? [{ kind: 'error' as const, title: '', detail: fatal.message }] : [])])
  if (fatal && !out.done.length) throw fatal
  if (fatal) say(`Tur yarıda kaldı: ${fatal.message}`)

  // 4. Rapor
  at(3)
  say([
    out.done.length ? `${out.done.length} haber ${d.site ? 'yayımlandı' : 'taslak olarak hazırlandı, siteye gönderilmedi'}:` : 'Bu turda haber çıkmadı.',
    ...out.done.map((i) => `- ${i.title} (${NEWS_CATEGORY_LABEL[i.category]})${i.url ? ` ${i.url}` : ''}`),
    ...(out.done.length < count ? [`Hedef ${count} haberdi. Koşulları karşılayan başka haber bulunamadı.`] : []),
    ...(out.skipped.length ? ['', 'Elenenler:', ...out.skipped.map((s) => `- ${s.title}: ${s.reason}`)] : []),
  ].join('\n'))
  c.emit({ type: 'plan', items: plan.map((p) => ({ ...p, status: 'completed' })) })
  return out
}

/** Sitede kapaksız kalmış haberin kapağını tamamlar. Bu haberin kapağı çıkmazsa tur sürer, sonraki tur yeniden dener. */
async function repairCover(d: FlowDeps, c: RunContext, deps: StepDeps, m: MissingCover, illustration: string, say: (s: string) => void): Promise<void> {
  say(`Kapağı eksik haber tamamlanıyor: ${m.title}`)
  try {
    const cover = await makeCover(deps, { image: d.image!, preview: d.preview, wait: d.wait, jobDir: c.jobDir, folder: `kapak-${slugOf(m.title)}`, signal: c.signal, emit: c.emit, say, illustration, text: `BAŞLIK: ${m.title}\n\nSPOT: ${m.excerpt}` })
    await d.site!.setCover(m, cover.bytes, cover.alt)
    say(`Kapak eklendi: ${m.title}`)
  } catch (e) {
    if (!(e instanceof Skipped) && !(e instanceof StepFailed)) throw e
    say(`Kapak eklenemedi: ${m.title}\nNeden: ${e.message}`)
  }
}

interface StoryInput {
  pick: NewsPick; rows: FeedItem[]; n: number; robots: Robots; all: FeedItem[]; recent: Set<string>
  skills: { newsEditor: string; human: string; seo: string; contentReview: string; illustration: string }
  say(s: string): void
}

async function story(d: FlowDeps, c: RunContext, deps: StepDeps, s: StoryInput): Promise<NewsItem> {
  const folder = `${s.n}-${slugOf(s.pick.konu)}`
  const save = async (name: string, content: string | Uint8Array) => { const w = await writeVersioned(c.jobDir, `${folder}/${name}`, content); c.emit({ type: 'file', ...w }) }
  const day = dayOf(c.now)

  // Açılan sayfalar bu haber boyunca saklanır: kapılar iddiayı bu metinle karşılaştırır, denetçi aynı metni okur.
  const pages = new Map<string, string>()
  const opener = (opened: Set<string>, limit: number): Tool => ({
    name: 'open_url', description: 'Herkese açık bir sayfayı açar; başlığını, metnini ve bağlantılarını döndürür. Yalnız okur.',
    parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] },
    run: async (i) => {
      const url = String(i.url)
      if (pages.has(url)) { opened.add(url); return pages.get(url)!.slice(0, 30_000) }
      if (opened.size >= limit) throw new Error(`En çok ${limit} sayfa açılabilir.`)
      if (!await s.robots.allowed(url)) throw new Error('Bu site yapay zekâ botlarına kapalı; başka bir kaynak bul.')
      const v = await (d.open ?? visit)(url)
      c.emit({ type: 'browse', url: v.url, finalUrl: v.finalUrl, status: v.status, title: v.title, text: v.text.slice(0, 2000), links: [], frameable: v.frameable })
      if (v.status >= 400) throw new Error(`Sayfa açılmadı (HTTP ${v.status}).`)
      if (v.finalUrl !== url && !await s.robots.allowed(v.finalUrl)) throw new Error('Yönlendirilen site yapay zekâ botlarına kapalı; başka bir kaynak bul.')
      const text = `Adres: ${v.finalUrl}\nBaşlık: ${v.title}\n--- metin ---\n${v.text}`
      // Adres yönlense de ajan hangi adresi yazarsa yazsın aynı metin bulunur.
      for (const u of new Set([url, v.finalUrl])) { pages.set(u, text); opened.add(u) }
      return `${text.slice(0, 30_000)}\n--- bağlantılar ---\n${v.links.map((l) => `- ${l.text}: ${l.href}`).join('\n')}`
    },
  })
  const search: Tool = {
    name: 'kayit_ara', description: 'Taranan haber akışlarında başlık ve özet arar.', parameters: { type: 'object', properties: { sorgu: { type: 'string' } }, required: ['sorgu'] },
    run: async (i) => {
      const terms = String(i.sorgu).toLowerCase().split(/\s+/).filter((t) => t.length > 2)
      const hits = s.all.map((x) => ({ x, n: terms.filter((t) => `${x.title} ${x.summary}`.toLowerCase().includes(t)).length })).filter((r) => r.n).sort((a, b) => b.n - a.n).slice(0, 10)
      return hits.map(({ x }) => `- ${x.source} | ${x.date?.slice(0, 10) ?? '?'} | ${x.title} | ${x.url}`).join('\n') || 'Eşleşen kayıt yok.'
    },
  }

  s.say(`Araştırılıyor: ${s.pick.konu}`)
  const dossier = await step(deps, {
    name: 'Araştırma', tier: 'd', system: P.researchSystem(s.skills.newsEditor), schema: NewsDossier, tools: [opener(new Set(), 14), search], canSkip: true, maxSteps: 26,
    task: `Bugün ${day}. Konu: ${s.pick.konu}\nKategori önerisi: ${s.pick.kategori}\n\nBaşlangıç kayıtları:\n${s.rows.map((r) => `- ${r.source} | ${r.date ?? 'tarihsiz'} | ${r.title} | ${r.url}\n  ${r.summary}`).join('\n')}`,
    check: (v) => dossierProblems(v, pages, c.now),
  })
  for (const v of dossier.veri) for (const r of v.satirlar) r.deger = trValue(r.deger)
  const keys = [...new Set([...dossier.kaynaklar.map((k) => newsKey(k.url)), ...s.rows.map((r) => r.key)])]
  if (dossier.kaynaklar.some((k) => k.tur === 'birincil' && s.recent.has(newsKey(k.url)))) throw new Skipped('Aynı olay son 14 günde yazıldı.')
  await save('bilgi-notu.json', JSON.stringify(dossier, null, 2))

  /** Kod kapıları + news_check.py. */
  const gate = async (n: NewsDraft): Promise<string[]> => [...draftProblems(n, dossier, pages), ...(await newsCheck(d.sandbox, d.registry.get('news-editor')!.dir, haberMd(n, dossier, day))).filter((f) => !carriedAttribution(f, n, dossier))]
  let proseRounds = 0
  const write = (feedback?: { draft: NewsDraft; review: NewsReview }) => step(deps, {
    name: 'Yazım', tier: 'g', system: P.writeSystem(d.store.data.voice, s.skills), schema: NewsDraft, maxSteps: 10, maxRejects: 7,
    task: `Bugün ${day}.\nBilgi notu:\n${P.dossierText(dossier)}${feedback ? `\n\nÖnceki metnin:\n${JSON.stringify(feedback.draft, null, 1)}\n\nBağımsız denetçinin bulguları. Denetçi kaynakları kendisi okudu; önerisindeki bilgi ve ihtiyat payı kullanılabilir. Yalnız bulguda gösterilen cümleleri değiştir, öbür cümleleri harfi harfine bırak, işaretleri koru. Yeni bilgi ya da yeni cümle ekleme: her ek yeni bir hata kaynağıdır. Öneriyi tam uygulayamıyorsan o cümleyi sil:\n${feedback.review.bulgular.map((b) => `- ${b.yer}: ${b.sorun}${b.oneri ? ` Öneri: ${b.oneri}` : ''}`).join('\n')}` : ''}`,
    check: async (n) => {
      const hard = await gate(n)
      if (hard.length || proseRounds >= 2) return hard
      const soft = [...styleNotes(n), ...proseCheck(plainText(n), d.patterns).slice(0, 8).map((f) => `Doğal yazım: "${f.text}": ${f.advice} (Bağlamda doğruysa bırakabilirsin.)`)]
      if (soft.length) proseRounds++
      return soft
    },
  })

  s.say(`Yazılıyor: ${dossier.konu}`)
  let draft = await write()
  for (let round = 1; ; round++) {
    const seen = new Set<string>()
    s.say(`Denetleniyor: ${untag(draft.baslik)}`)
    const review = await step(deps, {
      name: 'Denetim', tier: 'g', system: P.reviewSystem(s.skills.contentReview), schema: NewsReview, tools: [opener(seen, 12)], maxSteps: 16,
      task: `Bugün ${day}.\n${P.reviewTask(draft, dossier)}`,
      check: (v) => [
        ...dossier.kaynaklar.filter((k) => !seen.has(k.url)).map((k) => `${k.id} kaynağını açmadın: ${k.url}`),
        ...(v.karar === 'HAZIR' && v.bulgular.length ? ['HAZIR kararında bulgu olmaz; düzeltilmesi gereken varsa DUZELT ver, yoksa bulguyu sil.'] : []),
        ...(v.karar !== 'HAZIR' && !v.bulgular.length ? ['Bulgu yaz.'] : []),
      ],
    })
    await save('denetim.json', JSON.stringify(review, null, 2))
    if (review.hassas) throw new Skipped('Denetçi konuyu hassas buldu; otomatik yayımlanmaz.')
    if (review.karar === 'HAZIR') break
    // Bilgi hatası her turda durdurur. Düzeltilmiş metinde yalnız dil önerisi kaldıysa haber yayımlanabilir.
    if (review.karar === 'DUZELT' && round > 1 && review.bulgular.every((b) => !b.agir)) break
    const why = review.bulgular.map((b) => b.sorun).join(' ').slice(0, 500)
    if (review.karar === 'RED') throw new Skipped(`Denetçi reddetti: ${why}`)
    if (round >= MAX_WRITES - 1) throw new Skipped(`Denetim bulguları giderilemedi: ${why}`)
    draft = await write({ draft, review })
  }
  const title = untag(draft.baslik)
  await save('haber.md', haberMd(draft, dossier, day))

  const art: Art = { cover: null, coverAlt: '', inline: [] }
  if (d.image) {
    s.say(`Görseller hazırlanıyor: ${title}`)
    const text = P.articleText(draft)
    const cover = (rejected?: string) => makeCover(deps, { image: d.image!, preview: d.preview, wait: d.wait, jobDir: c.jobDir, folder, signal: c.signal, emit: c.emit, say: s.say, text, illustration: s.skills.illustration, rejected })
    let front = await cover()
    const inner = await makeInline(d, c, deps, s, folder, draft, dossier)
    for (let round = 1; ; round++) {
      const verdict = await step(deps, {
        name: 'Yayın onayı', tier: 'g', system: P.approveSystem, schema: NewsApproval, images: [...front.images, ...inner.images], maxSteps: 4,
        task: `Kapak açıklaması: ${front.alt}\nİç görsel sayısı: ${inner.inline.length}\n\n${text}`,
      })
      if (verdict.karar === 'YAYINLA') { s.say(`Onaylandı: ${title}\n${verdict.gerekce}`); break }
      if (verdict.karar === 'REDDET' || round >= 3) throw new Skipped(`Onay verilmedi: ${verdict.gerekce}`)
      s.say(`Onay ajanı kapağı geri çevirdi, yeniden çiziliyor: ${verdict.gerekce}`)
      front = await cover(verdict.gerekce)
    }
    art.cover = front.bytes; art.coverAlt = front.alt; art.inline = inner.inline
  }
  const story = siteStory(draft, dossier, art)
  await save('haber.json', JSON.stringify(story, null, 2))
  const item: NewsItem = { at: new Date().toISOString(), title, category: dossier.kategori, jobId: c.jobId, url: null, keys }
  if (!d.site) { s.say(`Taslak hazır: ${title}`); return item }

  // Yazım sürerken site panelden kapatılmış ya da sınır dolmuş olabilir; son sözü site söyler.
  c.signal.throwIfAborted()
  // Son kapı: yukarıdaki adımlar ne derse desin kapaksız haber gönderilmez (site de kabul etmez).
  if (!art.cover || !art.coverAlt) throw new Skipped('Kapak görseli yok; görselsiz haber yayımlanmaz.')
  const images = new Map<string, Uint8Array>()
  images.set('kapak', art.cover)
  art.inline.forEach((g, i) => images.set(`gorsel-${i + 1}`, g.bytes))
  const r = await d.site.publish(story, images)
  if (!r.ok) {
    if (r.status === 409 || r.status === 422) throw new Skipped(`Site kabul etmedi: ${r.error}`)
    throw new Error(`Haber siteye gönderilemedi: ${r.error}`)
  }
  s.say(`Yayımlandı: ${title}\n${r.url}`)
  return { ...item, url: r.url }
}

/** news_check.py'yi kum havuzunda çalıştırır; yalnız uzun başlık uyarısı geçer (sınırı draftProblems koyar). */
export async function newsCheck(sandbox: Sandbox, skillDir: string, md: string): Promise<string[]> {
  const dir = await mkdtemp(join(tmpdir(), 'haber-'))
  try {
    await chmod(dir, 0o755)
    await writeFile(join(dir, 'haber.md'), md, { mode: 0o644 })
    const r = await sandbox.run({ skillDir, script: 'news_check.py', args: ['/work/haber.md', '--json'], jobDir: dir })
    let v: { errors: string[]; warnings: string[] }
    // Denetim çalışmadıysa haber geçmiş sayılmaz; tur durur.
    try { v = JSON.parse(r.stdout) as typeof v } catch { throw new Error(`Haber denetim betiği çalışmadı: ${(r.stderr || r.stdout).slice(0, 300)}`) }
    return [...v.errors, ...v.warnings.filter((w) => !/^Başlık \d+ karakter/.test(w))]
  } finally { await rm(dir, { recursive: true, force: true }) }
}

interface Art { cover: Uint8Array | null; coverAlt: string; inline: { bytes: Uint8Array; after: number; alt: string; caption: string; chart: NewsDossier['veri'][number] | null }[] }

/** İç görseller ve grafikler: istemi ajan yazar, ChatGPT çizer, ayrı bir denetçi bakar. Geçemeyen iç görsel habere konmaz. */
async function makeInline(d: FlowDeps, c: RunContext, deps: StepDeps, s: StoryInput, folder: string, draft: NewsDraft, dossier: NewsDossier): Promise<{ inline: Art['inline']; images: ImagePart[] }> {
  const passed = new Map<string, ImagePart[]>()
  const allowed = ['gorsel-1.jpg', ...dossier.veri.map((_, i) => `grafik-${i + 1}.jpg`)]
  const chartOf = (path: string) => (path.startsWith('grafik-') ? dossier.veri[Number(path[7]) - 1] ?? null : null)
  const base = imageTool(patient(d.image!, { signal: c.signal, say: s.say, wait: d.wait }), join(c.jobDir, folder), { onWrite: (w) => c.emit({ type: 'file', ...w, path: `${folder}/${w.path}` }), ...(d.preview ? { preview: d.preview } : {}) })
  let broken = 0
  const generate: Tool = {
    name: 'generate_image', description: 'ChatGPT görsel modeline çizdirir ve sonucu denetçiye gösterir.',
    parameters: { type: 'object', properties: { path: { type: 'string', enum: allowed }, prompt: { type: 'string', description: 'İngilizce: konu, sahne, kompozisyon' } }, required: ['path', 'prompt'] },
    run: async (i) => {
      const path = String(i.path)
      if (!allowed.includes(path)) throw new Error(`path şunlardan biri olmalı: ${allowed.join(', ')}`)
      if (passed.has(path)) return 'Bu görsel zaten geçti; yeniden üretme.'
      const chart = chartOf(path)
      let made: Awaited<ReturnType<Tool['run']>>
      try { made = await base.run({ path, size: '1536x1024', prompt: chart ? P.chartPrompt(chart) : P.coverPrompt(String(i.prompt)) }) } catch (e) {
        if (++broken >= 3) throw new Error(`${(e as Error).message} Görsel servisi yanıt vermiyor; üretmeyi bırak ve teslim et.`)
        throw e
      }
      if (typeof made === 'string' || !made.images) throw new Error('Görsel denetlenemedi.')
      const v = await step(deps, { name: 'Görsel denetimi', tier: 'd', system: P.imageCheckSystem, schema: NewsImageCheck, images: made.images, maxSteps: 4, task: chart ? 'Bu grafiği denetle.' : 'Bu haber görselini denetle.' })
      const issues = [...P.imageIssues(v, !!chart), ...(chart ? [...chartProblems(chart.satirlar, v.satirlar), ...barProblems(chart.satirlar, v.satirlar)] : [])]
      if (issues.length) {
        c.emit({ type: 'tool_call', tool: 'gorsel_denetimi', input: { gorsel: path, sonuc: 'geri çevrildi', nedenler: issues.slice(0, 6) } })
        return `Denetçi geçirmedi: ${issues.join('; ')}. İstemi düzeltip aynı path ile yeniden üret.`
      }
      passed.set(path, made.images)
      return `${path} geçti.`
    },
  }
  let art: NewsArt
  try {
    art = await step(deps, {
      name: 'İç görseller', tier: 'd', system: P.artSystem(s.skills.illustration), schema: NewsArt, tools: [generate], maxSteps: 18,
      task: `${P.articleText(draft)}\n\n${dossier.veri.length ? `Grafik verisi:\n${dossier.veri.map((v, i) => `${i + 1}. ${v.baslik}: ${v.satirlar.map((r) => `${r.etiket} ${r.deger}`).join(', ')}`).join('\n')}` : 'Grafik verisi yok.'}`,
      check: (v) => {
        const files = v.gorseller.map((g) => g.dosya)
        return [
          ...files.filter((f) => !passed.has(f)).map((f) => `${f} denetimden geçmedi; listeden çıkar.`),
          ...(new Set(files).size !== files.length ? ['Aynı görsel iki kez kullanılmış.'] : []),
          ...(v.gorseller.some((g) => g.sonra > draft.govde.length) ? [`sonra en çok ${draft.govde.length} olabilir.`] : []),
        ]
      },
    })
  } catch (e) {
    if (!(e instanceof StepFailed)) throw e
    s.say(`İç görsel hazırlanamadı, haber yalnız kapakla sürüyor: ${e.message}`)
    return { inline: [], images: [] }
  }
  return {
    inline: await Promise.all(art.gorseller.map(async (g) => ({ bytes: await readVersion(join(c.jobDir, folder), g.dosya), after: g.sonra, alt: g.aciklama, caption: g.altyazi, chart: chartOf(g.dosya) }))),
    images: art.gorseller.flatMap((g) => passed.get(g.dosya) ?? []),
  }
}

export function siteStory(n: NewsDraft, d: NewsDossier, art: Art): SiteStory {
  const media = (after: number) => art.inline.flatMap((g, i) => (g.after !== after ? [] : [g.chart
    ? { type: 'chart', file: `gorsel-${i + 1}`, alt: g.alt, data: g.chart.satirlar.map((r) => ({ label: r.etiket, value: r.deger })), source: d.kaynaklar.find((k) => k.id === g.chart!.kaynak)!.url }
    : { type: 'image', file: `gorsel-${i + 1}`, alt: g.alt, caption: g.caption }]))
  return {
    locale: 'tr', title: untag(n.baslik), excerpt: untag(n.spot), category: d.kategori, tags: n.etiketler.map(untag), coverAlt: art.cover ? art.coverAlt : '',
    body: n.govde.flatMap((b, i) => [
      b.tur === 'liste' ? { type: 'list', items: b.maddeler.map(untag) } : { type: b.tur === 'arabaslik' ? 'heading' : 'paragraph', text: untag(b.metin) },
      ...media(i + 1),
    ]),
    sources: d.kaynaklar.map((k) => ({ title: k.baslik, publisher: k.yayinci, url: k.url, primary: k.tur === 'birincil' })),
  }
}
