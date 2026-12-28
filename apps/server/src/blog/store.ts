// Blog akışının ayarları, haftalık konu planı ve geçmişi. Site adresi ve anahtarı haber akışınınkidir.
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { BlogItem, BlogPlan, BlogRun, BlogState, BlogTopic, BlogTopicInput, BlogUpdate } from '@setustu/shared'
import { dayOf, TZ } from '../news/store.ts'
import { DEFAULT_BLOG_VOICE } from './voice.ts'

export interface BlogData {
  enabled: boolean; publish: boolean; days: number[]; time: string; planTime: string; voice: string; mailTo: string
  ownerId: string | null; pausedReason: string | null; failures: number
  /** Hata sonrası bu ana dek yeniden denenmez. */
  retryAt: string | null
  plan: BlogPlan | null; items: BlogItem[]; runs: BlogRun[]
}
const fresh = (): BlogData => ({ enabled: false, publish: false, days: [2, 3, 4, 5], time: '10:00', planTime: '09:00', voice: DEFAULT_BLOG_VOICE, mailTo: '', ownerId: null, pausedReason: null, failures: 0, retryAt: null, plan: null, items: [], runs: [] })

const DAY = 86_400_000
/** Konu listesi gittikten sonra makaleye başlamadan beklenen süre: konuyu değiştirmeye vakit kalır. */
const NOTICE = 3_600_000
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)
/** 1 = pazartesi … 7 = pazar. */
export const weekdayOf = (day: string) => ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1
export const mondayOf = (day: string) => addDays(day, 1 - weekdayOf(day))
export const clockOf = (at: number) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at)
export const weekDates = (week: string, days: number[]) => days.map((d) => addDays(week, d - 1))
/** Bugünden sonra planlanabilecek günler; pazartesi, konuları belirlendiği gün yazılır. */
export const openDates = (week: string, days: number[], today: string) => weekDates(week, days).filter((x) => x > today || (x === today && x === week))
/** İstanbul yıl boyunca UTC+3'tür. */
const moment = (day: string, time: string) => Date.parse(`${day}T${time}:00+03:00`)

export type Due = { kind: 'konu'; week: string; dates: string[] } | { kind: 'posta' } | { kind: 'makale'; topic: BlogTopic }

/** Şu anda yapılması gereken iş. Makale, konu listesi gittikten en erken bir saat sonra başlar ki değiştirmeye vakit kalsın. */
export function due(d: BlogData, now: number): Due | null {
  if (!d.enabled || (d.retryAt && Date.parse(d.retryAt) > now)) return null
  const today = dayOf(now)
  const week = mondayOf(today)
  const clock = clockOf(now)
  if (!d.plan || d.plan.week < week) {
    if (clock < d.planTime) return null
    const dates = openDates(week, d.days, today)
    return dates.length ? { kind: 'konu', week, dates } : null
  }
  // Konu listesi size ulaşmadan hiçbir makale yayımlanmaz.
  if (d.publish && !d.plan.mailedAt) return { kind: 'posta' }
  if (d.plan.mailedAt && now < Date.parse(d.plan.mailedAt) + NOTICE) return null
  const topic = d.plan.topics.filter((t) => t.status === 'bekliyor' && t.date && (t.date < today || (t.date === today && clock >= d.time))).sort((a, b) => a.date!.localeCompare(b.date!))[0]
  return topic ? { kind: 'makale', topic } : null
}

export function nextAt(d: BlogData, now: number): string | null {
  if (!d.enabled) return null
  const today = dayOf(now)
  const times = (d.plan?.topics ?? []).filter((t) => t.status === 'bekliyor' && t.date).map((t) => Math.max(moment(t.date!, d.time), d.plan?.mailedAt ? Date.parse(d.plan.mailedAt) + NOTICE : 0))
  const week = mondayOf(today)
  if (!d.plan || d.plan.week < week) times.push(openDates(week, d.days, today).length ? moment(today, d.planTime) : moment(addDays(week, 7), d.planTime))
  else times.push(moment(addDays(d.plan.week, 7), d.planTime))
  return new Date(Math.max(now, Math.min(...times))).toISOString()
}

export class BlogStore {
  data: BlogData = fresh()
  private readonly file: string | undefined
  private writes: Promise<void> = Promise.resolve()
  constructor(file?: string) { this.file = file }

  static async load(file: string): Promise<BlogStore> {
    const s = new BlogStore(file)
    let raw: string
    try { raw = await readFile(file, 'utf8') } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return s
      throw e
    }
    s.data = { ...fresh(), ...(JSON.parse(raw) as Partial<BlogData>) }
    // Sunucu kapanınca yarım kalan makale: yayımlanmış olabilir, site aynı adresi ikinci kez kabul etmez.
    if (s.data.plan) s.data.plan = { ...s.data.plan, topics: s.data.plan.topics.map((t) => (t.status === 'yaziliyor' ? { ...t, status: 'bekliyor' as const } : t)) }
    s.data.runs = s.data.runs.map((r) => (r.jobId && !r.note ? { ...r, note: 'Sunucu yeniden başladı, iş yarım kaldı.' } : r))
    return s
  }

  async patch(p: Partial<BlogData>): Promise<void> {
    this.data = { ...this.data, ...p }
    this.data.runs = this.data.runs.slice(0, 40)
    this.data.items = this.data.items.slice(0, 500)
    const file = this.file
    if (!file) return
    const text = JSON.stringify(this.data, null, 2)
    const write = this.writes.then(async () => {
      await mkdir(dirname(file), { recursive: true })
      const tmp = `${file}.${process.pid}.tmp`
      await writeFile(tmp, text, { encoding: 'utf8', mode: 0o600 })
      await rename(tmp, file)
    })
    this.writes = write.catch(() => {})
    await write
  }

  topic(id: string): BlogTopic | undefined { return this.data.plan?.topics.find((t) => t.id === id) }
  private topics(f: (t: BlogTopic[]) => BlogTopic[]) { return this.patch({ plan: this.data.plan && { ...this.data.plan, topics: f(this.data.plan.topics) } }) }
  mark(id: string, p: Partial<BlogTopic>) { return this.topics((all) => all.map((t) => (t.id === id ? { ...t, ...p } : t))) }

  /** Konu düşünce günü ilk yedeğe geçer; yedek yoksa hafta bir eksik kapanır. */
  private promote(all: BlogTopic[], date: string | null): BlogTopic[] {
    const spare = date ? all.find((t) => t.status === 'bekliyor' && !t.date) : undefined
    return spare ? all.map((t) => (t === spare ? { ...t, date } : t)) : all
  }
  reject(id: string, note: string) {
    const t = this.topic(id)
    return this.topics((all) => this.promote(all.map((x) => (x.id === id ? { ...x, status: 'elendi' as const, note } : x)), t?.date ?? null))
  }
  /** Kullanıcının müdahalesi; yazılmakta ya da bitmiş konu değişmez. */
  async edit(id: string, input: BlogTopicInput | null): Promise<string | null> {
    const t = this.topic(id)
    if (!t) return 'Konu bulunamadı.'
    if (t.status !== 'bekliyor') return 'Bu konu yazılıyor ya da bitti; artık değiştirilemez.'
    if (input) await this.mark(id, { ...input, why: input.title === t.title && input.query === t.query ? t.why : 'Sizin yazdığınız konu.' })
    else await this.topics((all) => this.promote(all.filter((x) => x.id !== id), t.date))
    return null
  }
  async add(input: BlogTopicInput, now = Date.now()): Promise<string | null> {
    // Plan yokken eklenen konu haftanın planını başlatmaz: konular ajanla birlikte belirlenir.
    if (!this.data.plan) return 'Önce haftanın konularını belirleyin.'
    if (this.data.plan.topics.length >= 14) return 'Bir haftada en çok 14 konu olabilir.'
    if (input.date && input.date < dayOf(now)) return 'Geçmiş bir gün seçilemez.'
    await this.topics((all) => [...all, newTopic({ ...input, why: 'Sizin yazdığınız konu.' })])
    return null
  }

  async update(u: BlogUpdate, ownerId: string | null, has: { key: boolean; mail: boolean }): Promise<string | null> {
    const n = { ...this.data, ...(u as Partial<BlogData>) }
    if (n.publish && !has.key) return 'Siteye göndermek için önce Haber akışı sayfasında site anahtarını girin.'
    // Konular önce e-postayla bildirilir; e-posta gidemeyecekse yayın hiç açılmaz.
    if (n.publish && !this.data.publish && !has.mail) return 'Konu listesi e-postayla bildirilir. Önce Ayarlar > E-posta bölümünü doldurun.'
    if (n.publish && !n.mailTo) return 'Konu listesinin gideceği e-posta adresini yazın.'
    if (n.enabled && !this.data.enabled) { n.pausedReason = null; n.failures = 0; n.retryAt = null; n.ownerId = ownerId }
    await this.patch(n)
    return null
  }

  view(o: { running: string | null; siteUrl: string; hasKey: boolean; mailReady: boolean }, now = Date.now()): BlogState {
    const { ownerId: _o, failures: _f, retryAt: _r, ...rest } = this.data
    return { ...rest, ...o, nextAt: nextAt(this.data, now), items: rest.items.slice(0, 40) }
  }
}

export const newTopic = (t: Pick<BlogTopic, 'area' | 'title' | 'query' | 'why' | 'date'>): BlogTopic => ({ id: randomUUID().slice(0, 8), ...t, status: 'bekliyor', note: null, jobId: null })
