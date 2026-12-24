// Haber turlarını zamanında başlatır. Aynı anda tek tur çalışır.
import type { NewsRun } from '@setustu/shared'
import type { RunOutcome } from './flow.ts'
import { dayOf, nextNewsRun, runsLeft, type NewsData, type NewsStore } from './store.ts'

const LATE_MS = 3 * 3_600_000
const MAX_PER_RUN = 4
export const MAX_FAILURES = 2

/**
 * Bu turda kaç haber denenecek: günün kalan hedefi kalan turlara bölünür, eksik sonraki tura eklenir.
 * Yeterli iyi haber yoksa gün `daily` ile `min` arasında bir sayıyla kapanır. Son iki turda `min` altında kalma
 * riski varsa daha geniş zamana ve daha çok adaya bakılır (stretch); yayın kapıları değişmez.
 */
export function quota(d: Pick<NewsData, 'daily' | 'min' | 'times' | 'items' | 'publish'>, now: number): { count: number; stretch: boolean } {
  const done = d.items.filter((i) => dayOf(i.at) === dayOf(now) && (!d.publish || i.url)).length
  const left = runsLeft(d.times, now) + 1
  const share = Math.ceil(Math.max(0, d.daily - done) / left)
  const short = d.min - done
  return { count: Math.min(MAX_PER_RUN, Math.max(share, left <= 2 ? Math.ceil(short / left) : 0)), stretch: left <= 2 && short > 0 }
}

export interface RunnerDeps {
  store: NewsStore
  /** İşi açar, kimliğini hemen döner; sonuç bitince gelir. */
  start(o: { count: number; stretch: boolean }): { jobId: string; result: Promise<RunOutcome> }
  ownerExists(id: string | null): boolean
}

export class NewsRunner {
  running: string | null = null
  private readonly d: RunnerDeps
  constructor(d: RunnerDeps) { this.d = d }

  async tick(now = Date.now()): Promise<void> {
    const s = this.d.store
    const { enabled, nextRunAt, times, ownerId } = s.data
    if (!enabled || !nextRunAt || Date.parse(nextRunAt) > now) return
    // Önce sıradaki zaman yazılır: sunucu bu anda kapansa bile aynı tur iki kez çalışmaz.
    await s.patch({ nextRunAt: new Date(nextNewsRun(times, now)).toISOString() })
    if (!this.d.ownerExists(ownerId)) return s.patch({ enabled: false, nextRunAt: null, pausedReason: 'Akışı açan yöneticinin hesabı silinmiş.' })
    if (now - Date.parse(nextRunAt) > LATE_MS) return this.note(now, 'Sunucu kapalıydı; tur atlandı, eksik haberler sonraki tura eklenir.')
    if (this.running) return this.note(now, 'Önceki tur sürüyordu; yenisi açılmadı.')
    const q = quota(s.data, now)
    if (!q.count) return this.note(now, 'Günün hedefi dolmuş.')
    await this.run(q, now)
  }

  /** Turu başlatır; done, tur bitip kaydedildiğinde çözülür. */
  async run(o: { count: number; stretch: boolean }, now = Date.now()): Promise<{ jobId: string; done: Promise<void> } | { error: string }> {
    if (this.running) return { error: 'Bir haber turu zaten çalışıyor.' }
    const { jobId, result } = this.d.start(o)
    this.running = jobId
    const s = this.d.store
    const row: NewsRun = { at: new Date(now).toISOString(), jobId, note: null, done: 0, skipped: 0 }
    const finish = (p: Partial<NewsRun>, extra: Partial<NewsData> = {}) => {
      this.running = null
      return s.patch({ ...extra, runs: s.data.runs.map((r) => (r.jobId === jobId ? { ...r, ...p } : r)) })
    }
    const done = s.patch({ runs: [row, ...s.data.runs] }).then(() => result).then(
      (r) => finish({ done: r.done.length, skipped: r.skipped.length, note: r.done.length + r.skipped.length ? null : 'Yeni haber konusu bulunamadı.' }, { failures: 0 }),
      (e: Error) => {
        if (e.name === 'AbortError') return finish({ note: 'Durduruldu.' })
        const failures = s.data.failures + 1
        const stop = failures >= MAX_FAILURES && s.data.enabled
        return finish({ note: e.message.slice(0, 400) }, { failures, ...(stop ? { enabled: false, nextRunAt: null, pausedReason: `Üst üste ${MAX_FAILURES} tur başarısız oldu, akış durdu. Son neden: ${e.message.slice(0, 300)}` } : {}) })
      },
    )
    done.catch((e) => { this.running = null; console.error('Haber akışı:', e) })
    return { jobId, done }
  }

  private note(now: number, note: string) {
    const s = this.d.store
    return s.patch({ runs: [{ at: new Date(now).toISOString(), jobId: null, note, done: 0, skipped: 0 }, ...s.data.runs] })
  }
}
