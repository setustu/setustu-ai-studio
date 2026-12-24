// Haber akışının ayarları ve geçmişi. Site anahtarı yalnız sunucuda kalır; istemciye "kayıtlı mı" bilgisi gider.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { NewsItem, NewsRun, NewsState, NewsUpdate } from '@setustu/shared'
import { nextRun } from '../schedules.ts'
import { NEWS_SOURCES } from './sources.ts'
import { DEFAULT_VOICE } from './voice.ts'

export const TZ = 'Europe/Istanbul'
const DAY = 86_400_000
const KEEP_SEEN = 30 * DAY
const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7]

export interface NewsData {
  enabled: boolean; publish: boolean; siteUrl: string; key: string; times: string[]; daily: number; min: number; voice: string
  ownerId: string | null; nextRunAt: string | null; pausedReason: string | null
  /** Üst üste başarısız tur sayısı. */
  failures: number
  /** İşlenen kayıt → ne zaman (ISO). */
  seen: Record<string, string>
  /** Daha önce taranmış sayfa kaynakları. */
  known: string[]
  sourceErrors: Record<string, string>
  runs: NewsRun[]
  items: NewsItem[]
}

const fresh = (): NewsData => ({
  enabled: false, publish: false, siteUrl: 'https://setustu.com', key: '', times: ['09:00', '12:00', '15:00', '18:00'], daily: 8, min: 4, voice: DEFAULT_VOICE,
  ownerId: null, nextRunAt: null, pausedReason: null, failures: 0, seen: {}, known: [], sourceErrors: {}, runs: [], items: [],
})

/** Bir sonraki tur: her saatin sıradaki anının en yakını. */
export const nextNewsRun = (times: string[], after: number) => Math.min(...times.map((t) => nextRun({ kind: 'days', days: EVERY_DAY, everyHours: null }, t, TZ, after)!))
export const dayOf = (at: number | string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(at))
/** Bugün, şu andan sonra kalan tur sayısı. */
export const runsLeft = (times: string[], now: number) => times.filter((t) => { const at = nextNewsRun([t], now); return dayOf(at) === dayOf(now) }).length

export class NewsStore {
  data: NewsData = fresh()
  private readonly file: string | undefined
  private writes: Promise<void> = Promise.resolve()
  constructor(file?: string) { this.file = file }

  /** Dosya yoksa boş başlar; bozuksa hata verir (üzerine yazıp anahtarı ve geçmişi kaybetmesin). */
  static async load(file: string): Promise<NewsStore> {
    const s = new NewsStore(file)
    let raw: string
    try { raw = await readFile(file, 'utf8') } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return s
      throw e
    }
    s.data = { ...fresh(), ...(JSON.parse(raw) as Partial<NewsData>) }
    // Açılışta sonucu yazılmamış tur, sunucu kapanınca yarım kalmıştır.
    s.data.runs = s.data.runs.map((r) => (r.jobId && !r.note && !r.done && !r.skipped ? { ...r, note: 'Sunucu yeniden başladı, tur yarım kaldı.' } : r))
    return s
  }

  async patch(p: Partial<NewsData>, now = Date.now()): Promise<void> {
    this.data = { ...this.data, ...p }
    this.data.seen = Object.fromEntries(Object.entries(this.data.seen).filter(([, at]) => now - Date.parse(at) < KEEP_SEEN))
    this.data.runs = this.data.runs.slice(0, 40)
    this.data.items = this.data.items.slice(0, 200)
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

  /** Ekrandan gelen değişiklik; sorun varsa metni döner. */
  async update(u: NewsUpdate, ownerId: string | null, now = Date.now()): Promise<string | null> {
    const n = { ...this.data, ...(u as Partial<NewsData>) }
    if (n.min > n.daily) return 'En az sayı, günlük hedeften büyük olamaz.'
    // Anahtar yalnız girildiği siteye gider: adres değişince eski anahtar silinir.
    if (u.siteUrl && u.siteUrl !== this.data.siteUrl && u.key === undefined) n.key = ''
    if (n.publish && !n.key) return 'Siteye göndermek için önce sitenin panelinden aldığınız anahtarı girin.'
    if (n.enabled && !this.data.enabled) { n.pausedReason = null; n.failures = 0; n.ownerId = ownerId }
    n.nextRunAt = n.enabled ? new Date(nextNewsRun(n.times, now)).toISOString() : null
    await this.patch(n, now)
    return null
  }

  view(running: string | null): NewsState {
    const { key, ownerId: _o, failures: _f, seen: _s, known: _k, sourceErrors, ...rest } = this.data
    return { ...rest, hasKey: !!key, running, items: rest.items.slice(0, 40), sources: NEWS_SOURCES.map((s) => ({ name: s.name, url: s.url, error: sourceErrors[s.name] ?? null })) }
  }
}
