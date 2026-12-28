// Blog işlerini zamanında başlatır: pazartesi konular ve e-postası, yazı günlerinde (pazartesi de olabilir) makale. Aynı anda tek iş çalışır.
import type { BlogItem, BlogTopic } from '@setustu/shared'
import { Skipped, StepFailed } from '../news/step.ts'
import { dayOf } from '../news/store.ts'
import { addDays, due, mondayOf, openDates, weekDates, type BlogData, type BlogStore } from './store.ts'

export const MAX_FAILURES = 3
const HOUR = 3_600_000

export interface BlogRunnerDeps {
  store: BlogStore
  plan(o: { week: string; dates: string[] }): { jobId: string; result: Promise<void> }
  write(t: BlogTopic): { jobId: string; result: Promise<BlogItem> }
  /** Konu listesini e-postalar; yayın kapalıysa null. */
  mail: (() => Promise<void>) | null
  ownerExists(id: string | null): boolean
}
type Started = { jobId: string; done: Promise<void> } | { error: string }

export class BlogRunner {
  running: string | null = null
  private mailing = false
  private readonly d: () => BlogRunnerDeps
  constructor(d: () => BlogRunnerDeps) { this.d = d }

  async tick(now = Date.now()): Promise<void> {
    const d = this.d()
    const s = d.store
    if (this.running || this.mailing) return
    const job = due(s.data, now)
    if (!job) return
    if (!d.ownerExists(s.data.ownerId)) return s.patch({ enabled: false, pausedReason: 'Akışı açan yöneticinin hesabı silinmiş.' })
    if (job.kind === 'posta') await this.mail(now)
    else if (job.kind === 'konu') this.plan(job, now)
    else await this.write(job.topic, now)
  }

  /** Elle başlatma: bu haftanın kalan günleri, gün kalmadıysa gelecek hafta. */
  planNow(now = Date.now()): Started {
    if (this.running) return { error: 'Bir blog işi zaten çalışıyor.' }
    const s = this.d().store
    const today = dayOf(now)
    const week = mondayOf(today)
    const rest = openDates(week, s.data.days, today)
    const next = addDays(week, 7)
    return this.plan(rest.length ? { week, dates: rest } : { week: next, dates: weekDates(next, s.data.days) }, now)
  }
  async writeNow(id: string, now = Date.now()): Promise<Started> {
    if (this.running) return { error: 'Bir blog işi zaten çalışıyor.' }
    const t = this.d().store.topic(id)
    if (!t || t.status !== 'bekliyor') return { error: 'Bu konu artık beklemiyor.' }
    return this.write(t, now)
  }

  /** E-posta gitmeden yazı çıkmaz; gitmezse yarım saat sonra yeniden denenir. */
  async mail(now = Date.now()): Promise<void> {
    const d = this.d()
    const s = d.store
    const plan = s.data.plan
    if (!d.mail || !plan || this.mailing) return
    this.mailing = true
    try {
      await d.mail()
      if (s.data.plan?.week === plan.week) await s.patch({ plan: { ...s.data.plan, mailedAt: new Date(now).toISOString(), mailError: null }, retryAt: null })
    } catch (e) {
      if (s.data.plan) await s.patch({ plan: { ...s.data.plan, mailError: (e as Error).message.slice(0, 300) }, retryAt: new Date(now + HOUR / 2).toISOString() })
    } finally { this.mailing = false }
  }

  private plan(o: { week: string; dates: string[] }, now: number): { jobId: string; done: Promise<void> } {
    return this.track('konu', this.d().plan(o), now, async () => { await this.mail(Date.now()) })
  }
  private async write(t: BlogTopic, now: number): Promise<{ jobId: string; done: Promise<void> }> {
    const s = this.d().store
    const job = this.d().write(t)
    const r = this.track('makale', job, now, async (item) => {
      await s.patch({ items: [item, ...s.data.items] })
      await s.mark(t.id, { status: 'bitti' })
    }, async (e, fatal) => {
      // Denetimden geçmeyen konunun günü yedeğe kalır; servis hatasında ya da durdurmada konu bekler.
      if (!fatal) await s.reject(t.id, e.message.slice(0, 400))
      else await s.mark(t.id, { status: 'bekliyor', jobId: null })
    })
    await s.mark(t.id, { status: 'yaziliyor', jobId: job.jobId })
    return r
  }

  private track<T>(kind: 'konu' | 'makale', job: { jobId: string; result: Promise<T> }, now: number, ok: (v: T) => Promise<void>, bad?: (e: Error, fatal: boolean) => Promise<void>) {
    const s = this.d().store
    const { jobId } = job
    this.running = jobId
    const note = (text: string | null, extra: Partial<BlogData> = {}) => s.patch({ ...extra, runs: s.data.runs.map((r) => (r.jobId === jobId ? { ...r, note: text } : r)) })
    const done = s.patch({ runs: [{ at: new Date(now).toISOString(), kind, jobId, note: null }, ...s.data.runs] }).then(() => job.result).then(
      async (v) => { await ok(v); await note(kind === 'konu' ? 'Konular belirlendi.' : 'Makale hazır.', { failures: 0 }) },
      async (e: Error) => {
        const stopped = e.name === 'AbortError'
        const fatal = kind === 'konu' || !(e instanceof Skipped || e instanceof StepFailed)
        await bad?.(e, fatal || stopped)
        // Durdurulan iş kendiliğinden hemen yeniden başlamasın diye akış da durur.
        if (stopped) return note('Durduruldu.', s.data.enabled ? { enabled: false, pausedReason: 'Çalışan işi durdurduğunuz için akış da durdu. Sürdürmek için yeniden açın.' } : {})
        if (!fatal) return note(`Elendi: ${e.message}`.slice(0, 400), { failures: 0 })
        const failures = s.data.failures + 1
        const stop = failures >= MAX_FAILURES && s.data.enabled
        await note(e.message.slice(0, 400), { failures, retryAt: new Date(Date.now() + HOUR).toISOString(), ...(stop ? { enabled: false, pausedReason: `Üst üste ${MAX_FAILURES} iş başarısız oldu, akış durdu. Son neden: ${e.message.slice(0, 300)}` } : {}) })
      },
    ).finally(() => { this.running = null })
    done.catch((e) => console.error('Blog akışı:', e))
    return { jobId, done }
  }
}
