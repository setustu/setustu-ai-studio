// Sosyal medya akışı: her çalışma tek gönderi çıkarır. Türü, sırayı ve yayın kararını kod yönetir;
// yazan, denetleyen, görsele bakan ve onaylayan ajanlar birbirinden ayrıdır.
import { setTimeout as sleep } from 'node:timers/promises'
import { downloadFile, imageTool, proseCheck, readVersion, visit, writeVersioned, type ImageFinisher, type ImageGenerator, type ImagePart, type ModelClient, type ProsePattern, type Tool } from '@setustu/agent'
import {
  SOCIAL_KIND_LABEL, SOCIAL_PLATFORM_LABEL, SocialApproval, SocialDraft, SocialIdeas, SocialImageCheck, SocialKind, SocialReview, SocialScene,
  type JobEvent, type NewsItem, type PlanItem, type SocialAccountRecord, type SocialIdea, type SocialItem, type Usage,
} from '@setustu/shared'
import type { Registry } from '@setustu/skills'
import { imageSize } from '../finish-image.ts'
import { Skipped, step, StepFailed, type StepDeps } from '../news/step.ts'
import { dayOf } from '../news/store.ts'
import { captionOf, draftProblems, hasMoney, hasName, imageProblems, sections, similar, TEXT_RULES, type Section } from './checks.ts'
import * as P from './prompts.ts'
import type { SocialStore, Target } from './store.ts'

const DAY = 86_400_000
const MAX_WRITES = 3
const POST = { w: 1080, h: 1350 }

export interface SocialDeps {
  store: SocialStore; account: SocialAccountRecord; registry: Registry; model: ModelClient; patterns: ProsePattern[]
  image: ImageGenerator; finish: ImageFinisher
  preview?: (b: Uint8Array) => Promise<Uint8Array>
  /** Haber akışının yayımladığı haberler. */
  news: readonly NewsItem[]
  siteUrl: string
  /** Verilirse gönderi hesapta yayımlanır; yoksa taslak kalır. */
  publish?: { target: Target; host(jpeg: Uint8Array): { url: string; close(): void } }
  siteText?: () => Promise<string>
  page?: (url: string) => Promise<string>
  /** Testte beklemeyi atlar. */
  wait?: (ms: number, signal: AbortSignal) => Promise<void>
}
export interface SocialContext { jobId: string; jobDir: string; signal: AbortSignal; emit(e: JobEvent): void; now: number }

const isStop = (e: unknown) => e instanceof Error && e.name === 'AbortError'

/**
 * Taslağın dosya adı. Chrome'dan paylaşan Claude görevi `gonderi.md` adını arar ve @setustucom'da paylaşır;
 * başka hesapların taslağı orada yanlışlıkla yayımlanmasın diye adı ayrıdır.
 */
export const draftFile = (a: Pick<SocialAccountRecord, 'platform' | 'handle'>) =>
  a.platform === 'instagram' && a.handle.toLowerCase() === 'setustucom' ? 'gonderi.md' : `taslak-${a.platform}-${a.handle.replace(/[^\p{L}\p{N}._-]/gu, '-').slice(0, 60)}.md`

/** Sıradaki tür: bugün henüz çıkmamış ilk tür; günün sayısı dolduysa null. */
export function nextKind(items: readonly SocialItem[], now: number, publishing: boolean, perDay = 3, kinds: readonly SocialKind[] = SocialKind.options): SocialKind | null {
  const today = items.filter((i) => dayOf(i.at) === dayOf(now) && (i.posts.length > 0) === publishing)
  if (today.length >= perDay) return null
  return kinds.find((k) => !today.some((i) => i.kind === k)) ?? 'bilgi'
}

/** Başlığın sol altına konan amblem; saydam boşluk, bindirme kutusunda küçük ve köşeye yaslı durmasını sağlar. */
export const emblem = (color: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -26 50 58"><path fill="${color}" d="M43.8236752,17.8215888 C39.4037568,14.8090658 35.6025296,10.946888 32.6332013,6.45156232 L30.6259839,3.41289223 C30.3772418,2.94713387 30.0691131,2.50385703 29.694783,2.09576865 C29.6439151,2.04029795 29.5920735,1.98556035 29.539015,1.93155584 C28.690566,1.06675058 27.666391,0.490295192 26.5835597,0.202189681 C26.0593028,0.0629020292 25.5296916,-0.000877053388 25.0051914,0.000344768116 L24.983043,0 C24.4585428,-0.000877053388 23.9289315,0.0629020292 23.4046746,0.202189681 C22.3218433,0.490295192 21.2976684,1.06675058 20.4492194,1.93155584 C20.3961608,1.98556035 20.3443193,2.04029795 20.2934513,2.09576865 C19.9191212,2.50385703 19.6109926,2.94713387 19.3624938,3.4124035 L17.3550332,6.45156232 C14.3854613,10.946888 10.5844776,14.8090658 6.16455926,17.8215888 L2.90073189,20.0460372 C0.838265593,21.4516206 -0.30589939,23.9380273 0.0713513489,26.437141 C0.27482336,27.7843214 0.885482782,29.0801853 1.90381639,30.1180006 C1.96295957,30.1781141 2.02283291,30.2370059 2.08343642,30.2944316 C5.00579102,33.0564812 9.6970865,32.3615092 11.8598284,28.9494504 L13.5319011,26.3112934 C13.5637849,26.2609544 13.5956686,26.2108597 13.6277958,26.1605207 C16.3004348,21.9836017 20.64685,19.8935538 24.9939955,19.8903771 C29.3413844,19.8935538 33.6877996,21.9836017 36.3604385,26.1605207 C36.3925658,26.2108597 36.4244495,26.2609544 36.4563333,26.3112934 L38.1284059,28.9494504 C40.2909045,32.3615092 44.9822,33.0564812 47.9047979,30.2944316 C47.9654014,30.2370059 48.0252748,30.1781141 48.0844179,30.1180006 C49.1025082,29.0801853 49.7134111,27.7843214 49.916883,26.437141 C50.2941338,23.9380273 49.1497254,21.4516206 47.0875025,20.0460372 Z"/></svg>`

export async function runSocial(d: SocialDeps, c: SocialContext): Promise<SocialItem | null> {
  const { account } = d
  const voice = P.voiceOf(account)
  const rule = TEXT_RULES[account.platform]
  const guidance = account.guidance
  const mine = () => d.store.data.items.filter((i) => i.accountId === account.id)
  const say = (content: string) => c.emit({ type: 'message', role: 'assistant', content })
  const total: Usage = { promptTokens: 0, completionTokens: 0, costUsd: null }
  const deps: StepDeps = {
    model: d.model, signal: c.signal, onEvent: c.emit,
    onUsage: (u) => { total.promptTokens += u.promptTokens; total.completionTokens += u.completionTokens; c.emit({ type: 'usage', usage: { ...total } }) },
  }
  const plan: PlanItem[] = ['Konuyu seç', 'Metni yaz ve denetle', 'Görseli çizdir ve denetle', 'Onayla', d.publish ? 'Yayımla' : 'Taslağı kaydet'].map((content) => ({ content, status: 'pending' }))
  const at = (i: number) => { plan.forEach((p, k) => { p.status = k < i ? 'completed' : k === i ? 'in_progress' : 'pending' }); c.emit({ type: 'plan', items: plan.map((p) => ({ ...p })) }) }

  const names = ['social-content', 'human-writing', 'content-review', 'illustration-prompt'] as const
  const missing = names.filter((n) => !d.registry.get(n))
  if (missing.length) throw new Error(`Sosyal medya akışının skill'leri bulunamadı: ${missing.join(', ')}`)
  const [social, human, contentReview, illustration] = await Promise.all(names.map((n) => d.registry.body(n))) as [string, string, string, string]

  const first = nextKind(mine(), c.now, !!d.publish, account.perDay, voice.own ? SocialKind.options : ['bilgi', 'tanitim'])
  if (!first) { say(`Bugünün ${account.perDay} gönderisi tamam; yenisi hazırlanmadı.`); return null }
  // Hesaptaki gönderiler de okunur: elle paylaşılan konu yinelenmesin. Okunamazsa yayın anahtarı da çalışmıyordur; iş baştan durur.
  const live = d.publish ? await d.publish.target.api.recent(d.publish.target.accountId) : []
  const items = mine().filter((i) => c.now - Date.parse(i.at) < 120 * DAY)
  const past = [...items.slice(0, 60).map((i) => `${i.title}: ${i.topic}`), ...live.map((t) => t.replace(/\s+/g, ' ').slice(0, 140))]

  const reasons: string[] = []
  // Seçilen türde uygun gönderi çıkmazsa (ör. o gün haber yok) yerine bilgi gönderisi denenir.
  for (const kind of new Set<SocialKind>([first, 'bilgi'])) {
    at(0)
    const pool = await sourcesOf(kind)
    if (kind !== 'bilgi' && !pool.length) { reasons.push(`${SOCIAL_KIND_LABEL[kind]}: kullanılabilir kaynak yok.`); continue }
    say(`Bu gönderinin türü: ${SOCIAL_KIND_LABEL[kind]}.`)
    let ideas: SocialIdea[]
    try {
      ideas = (await step(deps, {
        name: 'Konu seçimi', tier: 'd', system: P.ideaSystem(kind, voice), schema: SocialIdeas, maxSteps: 6,
        task: `Bugün ${dayOf(c.now)}.${guidance ? `\n\nHesap sahibinin yönlendirmesi (yukarıdaki yasakları kaldırmaz):\n${guidance}` : ''}\n\nSon gönderiler:\n${past.map((p) => `- ${p}`).join('\n') || '- yok'}${pool.length ? `\n\nKaynaklar:\n${pool.map((s, i) => `${i + 1}. ${s.title}\n   ${s.text.replace(/\s+/g, ' ').slice(0, 500)}`).join('\n')}` : ''}`,
        check: (v) => v.adaylar.flatMap((a) => [
          ...(kind === 'bilgi' ? [] : a.kaynak < 1 || a.kaynak > pool.length ? [`"${a.konu}": kaynak 1 ile ${pool.length} arasında olmalı.`] : []),
          ...(items.some((i) => similar(i.topic, a.konu)) ? [`"${a.konu}" daha önce işlendi; başka konu bul.`] : []),
          ...(hasMoney(`${a.konu} ${a.aci}`) || hasName(`${a.konu} ${a.aci}`, account.brand?.name) ? [`"${a.konu}": para ya da müşteri adı geçiyor.`] : []),
        ]),
      })).adaylar.slice(0, 3)
    } catch (e) {
      if (!(e instanceof StepFailed)) throw e
      reasons.push(e.message); continue
    }
    for (const idea of ideas) {
      try { return await attempt(kind, idea, kind === 'bilgi' ? null : pool[idea.kaynak - 1]!) } catch (e) {
        if (isStop(e) || c.signal.aborted) throw new DOMException('Durduruldu', 'AbortError')
        if (!(e instanceof Skipped) && !(e instanceof StepFailed)) throw e
        reasons.push(`${idea.konu}: ${e.message}`)
        say(`Elendi: ${idea.konu}\nNeden: ${e.message}`)
      }
    }
  }
  throw new Error(`Denetimden geçen gönderi çıkmadı.\n${reasons.map((r) => `- ${r}`).join('\n').slice(0, 1500)}`)

  async function sourcesOf(kind: SocialKind): Promise<(Section & { url?: string })[]> {
    if (kind === 'bilgi') return []
    if (kind === 'tanitim') {
      if (account.brand) return [{ title: `${account.brand.name} tanıtımı`, text: account.brand.about }]
      const all = sections(await (d.siteText ?? (async () => Buffer.from(await downloadFile(`${d.siteUrl}/llms-full.txt`)).toString('utf8')))())
      const used = items.filter((i) => i.kind === 'tanitim').slice(0, 8).map((i) => i.source)
      return all.filter((s) => !used.includes(s.title))
    }
    const used = new Set(items.map((i) => i.source))
    const fresh = d.news.filter((n) => n.url && c.now - Date.parse(n.at) < 2.5 * DAY && !used.has(n.url) && !hasMoney(n.title)).slice(0, 12)
    return fresh.map((n) => ({ title: n.title, text: '', url: n.url! }))
  }

  async function attempt(kind: SocialKind, idea: SocialIdea, src: (Section & { url?: string }) | null): Promise<SocialItem> {
    // 1. Metin: yazar yazar, kod kapıları bakar, ayrı bir ajan denetler.
    at(1)
    const source = src?.url ? await (d.page ?? (async (u) => { const v = await visit(u); if (v.status >= 400) throw new Skipped(`Haber sayfası açılmadı (HTTP ${v.status}).`); return `${v.title}\n${v.text}` }))(src.url) : src?.text ?? null
    const about = source === null ? 'Kaynak yok; bilgi gönderisi.' : `Kaynak (${src!.title}):\n${source.slice(0, 24_000)}`
    const brief = `Tür: ${SOCIAL_KIND_LABEL[kind]}\nKonu: ${idea.konu}\nAçı: ${idea.aci}\n\n${about}`
    say(`Yazılıyor: ${idea.konu}`)
    let softRounds = 0
    const write = (before?: { draft: SocialDraft; review: SocialReview }) => step(deps, {
      name: 'Yazım', tier: 'g', system: P.writeSystem({ human, social }, voice), schema: SocialDraft, maxSteps: 10, maxRejects: 6,
      task: `${brief}${guidance ? `\n\nHesap sahibinin yönlendirmesi (kuralları kaldırmaz):\n${guidance}` : ''}${before ? `\n\nÖnceki halin:\n${JSON.stringify(before.draft, null, 1)}\n\nKalite kontrolün bulguları; hepsini gider, gerisine dokunma:\n${before.review.bulgular.map((b) => `- ${b.yer}: ${b.sorun}${b.oneri ? ` Öneri: ${b.oneri}` : ''}`).join('\n')}` : ''}`,
      check: (v) => {
        const hard = draftProblems(v, { source, items, rule, ...(account.brand ? { brand: account.brand.name } : {}) })
        if (hard.length || softRounds >= 2 || voice.en) return hard
        const soft = proseCheck(v.metin, d.patterns).slice(0, 6).map((f) => `Doğal yazım: "${f.text}": ${f.advice} (Bağlamda doğruysa bırakabilirsin.)`)
        if (soft.length) softRounds++
        return soft
      },
    })
    let draft = await write()
    let found: SocialReview['bulgular'] = []
    for (let round = 1; ; round++) {
      const review = await step(deps, {
        name: 'Kalite kontrol', tier: 'g', system: P.reviewSystem(contentReview, voice), schema: SocialReview, maxSteps: 6,
        task: `Başlık (görselde yazacak): ${draft.baslik}\n\nMetin:\n${captionOf(draft)}\n\n${brief}${found.length ? `\n\nÖnceki bulguların:\n${found.map((b) => `- ${b.yer}: ${b.sorun}`).join('\n')}` : ''}`,
        check: (v) => [...(v.karar === 'HAZIR' && v.bulgular.length ? ['HAZIR kararında bulgu olmaz.'] : []), ...(v.karar !== 'HAZIR' && !v.bulgular.length ? ['Bulgu yaz.'] : [])],
      })
      if (review.karar === 'HAZIR') break
      const why = review.bulgular.map((b) => b.sorun).join(' ').slice(0, 400)
      if (review.karar === 'RED') throw new Skipped(`Kalite kontrol reddetti: ${why}`)
      if (round >= MAX_WRITES) {
        // Bilgi hatası gönderiyi düşürür; geriye yalnız dil önerisi kaldıysa karar onay ajanınındır.
        if (review.bulgular.some((b) => b.onemli)) throw new Skipped(`Kalite kontrol bulguları giderilemedi: ${why}`)
        break
      }
      found = review.bulgular
      draft = await write({ draft, review })
    }

    // 2. Görsel: istemi kod kurar, ChatGPT çizer, amblem dosyadan bindirilir, ayrı bir denetçi bakar.
    at(2)
    say(`Görsel hazırlanıyor: ${draft.baslik}`)
    const n = mine().length
    const own = voice.own ? P.GROUNDS[n % P.GROUNDS.length]! : null
    const ground = own ?? P.PLAIN_GROUNDS[n % P.PLAIN_GROUNDS.length]!
    let limit = ''
    const logo = own && await writeVersioned(c.jobDir, 'amblem.svg', emblem(own.logo))
    // ChatGPT'nin görsel sınırı çoğu zaman birkaç dakikada açılıyor; beklemek, işi düşürmekten iyidir.
    const image: ImageGenerator = async (job, signal) => {
      for (let i = 0; ; i++) {
        try { return await d.image(job, signal) } catch (e) {
          if (!/HTTP 429/.test((e as Error).message)) throw e
          if (i >= 2) { limit = (e as Error).message; throw e }
          say(`Görsel sınırı dolu, ${i ? 10 : 3} dakika sonra yeniden denenecek.`)
          await (d.wait ?? ((ms, s) => sleep(ms, undefined, { signal: s })))((i ? 10 : 3) * 60_000, c.signal)
        }
      }
    }
    const draw = imageTool(image, c.jobDir, { finish: d.finish, onWrite: (w) => c.emit({ type: 'file', ...w }), ...(d.preview ? { preview: d.preview } : {}) })
    // Her adayın görseli ayrı dosyada kalır.
    const file = `gonderi-${reasons.length + 1}.jpg`
    let passed: { check: SocialImageCheck; images: ImagePart[] } | undefined
    const generate: Tool = {
      name: 'generate_image', description: 'Sahneyi çizdirir ve sonucu denetçiye gösterir.',
      parameters: { type: 'object', properties: { sahne: { type: 'string', description: 'İngilizce sahne tarifi' } }, required: ['sahne'] },
      run: async (i) => {
        if (passed) return 'Görsel zaten geçti; teslim et.'
        if (limit) throw new Error('Görsel sınırı dolu; atla aracını kullan.')
        const made = await draw.run({ path: file, post_size: '1080x1350', ...(logo ? { logo: logo.path, logo_position: 'alt-sol' } : {}), prompt: P.imagePrompt(draft.baslik, String(i.sahne ?? draft.sahne), ground, voice) })
        const bytes = await readVersion(c.jobDir, file)
        const size = imageSize(bytes)
        // Ölçü tutmuyorsa kırpma ve amblem adımı çalışmamıştır; bu ajanın düzelteceği bir şey değil.
        if (size.w !== POST.w || size.h !== POST.h) throw new Error('Görsel ölçüye getirilemedi ve amblem eklenemedi; atla aracını kullan.')
        if (typeof made === 'string' || !made.images) throw new Error('Görsel denetlenemedi.')
        const v = await step(deps, { name: 'Görsel denetimi', tier: 'd', system: P.imageCheckSystem(voice), schema: SocialImageCheck, images: made.images, maxSteps: 4, task: 'Bu gönderi görselini denetle.' })
        const issues = imageProblems(v, draft.baslik, voice.own)
        if (issues.length) {
          c.emit({ type: 'tool_call', tool: 'gorsel_denetimi', input: { gorsel: file, sonuc: 'geri çevrildi', nedenler: issues.slice(0, 6) } })
          return `Denetçi geçirmedi: ${issues.join('; ')}. Sahneyi düzeltip yeniden üret.`
        }
        passed = { check: v, images: made.images }
        return 'Görsel geçti. Teslim et.'
      },
    }
    await step(deps, {
      name: 'Görsel', tier: 'd', system: P.artSystem(illustration, voice), schema: SocialScene, tools: [generate], maxSteps: 12, canSkip: true,
      task: `Başlık: ${draft.baslik}\n\nMetin:\n${draft.metin}\n\nYazarın önerdiği sahne:\n${draft.sahne}`,
      check: () => (passed ? [] : ['Görsel henüz denetimden geçmedi.']),
    }).catch((e) => {
      // Sınır dolduysa başka fikir denemek de aynı yerde takılır; boşuna metin yazdırılmaz.
      if (limit && !passed) throw new Error(`${limit} Sınır açılınca sıradaki çalışma sürdürür.`)
      throw e
    })
    const art = passed!

    // 3. Onay: metni ve bitmiş görseli birlikte gören son ajan.
    at(3)
    const verdict = await step(deps, {
      name: 'Onay', tier: 'd', system: P.approveSystem(voice), schema: SocialApproval, images: art.images, maxSteps: 4,
      task: `Gönderi metni:\n${captionOf(draft)}\n\n${brief}\n\nSon gönderiler:\n${past.slice(0, 40).map((p) => `- ${p}`).join('\n') || '- yok'}`,
    })
    if (verdict.karar !== 'YAYINLA') throw new Skipped(`Onay verilmedi: ${verdict.gerekce}`)
    say(`Onaylandı: ${verdict.gerekce}`)

    // 4. Yayın
    at(4)
    const saved = await writeVersioned(c.jobDir, draftFile(account), `# ${draft.baslik}\n\n${captionOf(draft)}\n\nGörsel: ${file}\nAlternatif metin: ${art.check.aciklama}\nHesap: ${SOCIAL_PLATFORM_LABEL[account.platform]} @${account.handle}\n`)
    c.emit({ type: 'file', ...saved })
    const item: SocialItem = { at: new Date(c.now).toISOString(), kind, title: draft.baslik, topic: idea.konu, jobId: c.jobId, accountId: account.id, source: src ? src.url ?? src.title : null, posts: [] }
    if (d.publish) {
      c.signal.throwIfAborted()
      const { target } = d.publish
      const hosted = d.publish.host(await readVersion(c.jobDir, file))
      try {
        const url = await target.api.publish(target.accountId, { imageUrl: hosted.url, caption: captionOf(draft), alt: art.check.aciklama, ai: art.check.gercek_fotograf_gibi }, c.signal)
        item.posts.push({ platform: account.platform, url })
      } catch (e) {
        if (isStop(e)) throw e
        throw new Error(`Gönderi yayımlanamadı.\n${SOCIAL_PLATFORM_LABEL[account.platform]}: ${e instanceof Error ? e.message : String(e)}`)
      } finally { hosted.close() }
    }
    await d.store.patch({ items: [item, ...d.store.data.items] })
    say(item.posts[0]
      ? `Yayımlandı: ${draft.baslik}\n${SOCIAL_PLATFORM_LABEL[account.platform]}: ${item.posts[0].url ?? 'adres okunamadı, profilden bakın'}`
      : `Taslak hazır, yayımlanmadı: ${draft.baslik}`)
    c.emit({ type: 'plan', items: plan.map((p) => ({ ...p, status: 'completed' })) })
    return item
  }
}
