// Zamanlanmış görevler: takvim hesabı, kalıcı kayıt ve vadesi gelenleri çalıştırma.
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { Schedule, type JobStatus, type Repeat, type ScheduleInput } from '@setustu/shared'
import { canSee, type Viewer } from './owner.ts'

const MIN = 60_000
const DAY = 24 * 60 * MIN
/** Sunucu kapalıyken kaçan çalışma bu süre içinde telafi edilir; daha eskisi atlanır. */
export const CATCH_UP_MS = 12 * 60 * MIN
/** Üst üste bu kadar başarısız işten sonra görev durur. */
export const MAX_FAILURES = 3
/** Sosyal medya günde üç kez çalışır; görsel sınırının dolduğu bir gün görevi durdurmasın. */
const maxFailures = (s: Schedule) => (s.flow ? 9 : MAX_FAILURES)
export const MAX_PER_USER = 50
const KEEP_RUNS = 20
/** Durdurulmuş görev yeniden açılınca yazılır; başarısızlık sayımı buradan başlar. */
export const REOPENED = 'Görev yeniden açıldı.'

/** Verilen anın saat dilimindeki farkı (ms). */
function offset(ms: number, timeZone: string): number {
  const p: Record<string, number> = {}
  for (const { type, value } of new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(ms)) p[type] = Number(value)
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - Math.floor(ms / 1000) * 1000
}

/** Yerel saat (UTC gibi kodlanmış) → gerçek an. Yaz saatinde atlanan saat, geçişten hemen sonrasına düşer. */
function toInstant(local: number, timeZone: string): number {
  const first = local - offset(local, timeZone)
  const second = local - offset(first, timeZone)
  return offset(second, timeZone) === local - second ? second : Math.max(first, second)
}

/** after'dan sonraki ilk çalışma anı; yoksa null (geçmiş tek seferlik görev). */
export function nextRun(repeat: Repeat, time: string, timeZone: string, after: number): number | null {
  const [h, m] = time.split(':').map(Number) as [number, number]
  const start = (h * 60 + m) * MIN
  if (repeat.kind === 'once') {
    const at = toInstant(Date.parse(`${repeat.date}T00:00:00Z`) + start, timeZone)
    return at > after ? at : null
  }
  const today = Math.floor((after + offset(after, timeZone)) / DAY) * DAY
  for (let i = 0; i <= 62; i++) {
    const day = today + i * DAY
    const d = new Date(day)
    const times = [start]
    if (repeat.kind === 'monthly') {
      const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
      if (d.getUTCDate() !== Math.min(repeat.day, last)) continue
    } else {
      if (!repeat.days.includes(d.getUTCDay() || 7)) continue
      if (repeat.times?.length) {
        for (const t of repeat.times) { const [a, b] = t.split(':').map(Number) as [number, number]; times.push((a * 60 + b) * MIN) }
        times.sort((a, b) => a - b)
      } else if (repeat.everyHours) for (let t = start + repeat.everyHours * 60 * MIN; t < DAY; t += repeat.everyHours * 60 * MIN) times.push(t)
    }
    for (const t of times) {
      const at = toInstant(day + t, timeZone)
      if (at > after) return at
    }
  }
  return null
}

export class ScheduleStore {
  private items: Schedule[] = []
  private writes: Promise<void> = Promise.resolve()
  private readonly file: string | undefined

  private constructor(file: string | undefined) { this.file = file }

  static memory(): ScheduleStore { return new ScheduleStore(undefined) }

  /** Dosya yoksa boş başlar; dosya bozuksa hata verir (üzerine yazıp görevleri kaybetmesin). */
  static async load(file: string): Promise<ScheduleStore> {
    const s = new ScheduleStore(file)
    let raw: string
    try { raw = await readFile(file, 'utf8') } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return s
      throw e
    }
    s.items = Schedule.array().parse(JSON.parse(raw))
    return s
  }

  list(viewer?: Viewer): Schedule[] {
    return this.items.filter((s) => !viewer || canSee(s.ownerId, viewer)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  get(id: string, viewer?: Viewer): Schedule | undefined {
    const s = this.items.find((x) => x.id === id)
    return s && (!viewer || canSee(s.ownerId, viewer)) ? s : undefined
  }

  async create(input: ScheduleInput, ownerId: string | null, now = Date.now(), accountId: string | null = null): Promise<Schedule> {
    const s: Schedule = {
      ...input, id: randomUUID(), ownerId, accountId, enabled: true, pausedReason: null,
      nextRunAt: iso(nextRun(input.repeat, input.time, input.timeZone, now)), createdAt: new Date(now).toISOString(), runs: [],
    }
    this.items.push(s)
    await this.save()
    return s
  }

  async patch(id: string, p: Partial<Schedule>): Promise<Schedule | undefined> {
    const i = this.items.findIndex((s) => s.id === id)
    if (i === -1) return undefined
    this.items[i] = { ...this.items[i]!, ...p }
    await this.save()
    return this.items[i]
  }

  async remove(id: string): Promise<void> {
    this.items = this.items.filter((s) => s.id !== id)
    await this.save()
  }

  private save(): Promise<void> {
    const file = this.file
    if (!file) return Promise.resolve()
    const data = JSON.stringify(this.items, null, 2)
    const write = this.writes.then(async () => {
      await mkdir(dirname(file), { recursive: true })
      const tmp = `${file}.${process.pid}.tmp`
      await writeFile(tmp, data, { encoding: 'utf8', mode: 0o600 })
      await rename(tmp, file)
    })
    // Bir yazma hatası sonraki yazmaları engellemesin.
    this.writes = write.catch(() => {})
    return write
  }
}

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString())
const ACTIVE: ReadonlySet<JobStatus> = new Set(['queued', 'running', 'needs_approval'])

export interface SchedulerDeps {
  store: ScheduleStore
  /** İşi açar ve kimliğini döner. */
  start(s: Schedule): Promise<string>
  /** İşin durumu; iş silindiyse undefined. */
  status(jobId: string): Promise<JobStatus | undefined>
  /** Sahibin hesabı hâlâ var mı. */
  ownerExists(ownerId: string | null): boolean
  /** Sahip hâlâ iş başlatabiliyor mu (yönetici). */
  mayWork(ownerId: string | null): boolean
}

export class Scheduler {
  private readonly d: SchedulerDeps
  private busy = false
  constructor(d: SchedulerDeps) { this.d = d }

  /** Vadesi gelen görevleri sırayla başlatır. Önceki tur sürerken çağrılırsa bir şey yapmaz. */
  async tick(now = Date.now()): Promise<void> {
    if (this.busy) return
    this.busy = true
    try {
      for (const s of this.d.store.list()) {
        if (!s.enabled || !s.nextRunAt || Date.parse(s.nextRunAt) > now) continue
        await this.due(s, now).catch((e) => console.error(`Zamanlanmış görev (${s.id}):`, e))
      }
    } finally { this.busy = false }
  }

  private async due(s: Schedule, now: number): Promise<void> {
    if (!this.d.ownerExists(s.ownerId)) {
      await this.d.store.patch(s.id, { enabled: false, nextRunAt: null, pausedReason: 'Görevi oluşturan kullanıcının hesabı silinmiş.' })
      return
    }
    if (!this.d.mayWork(s.ownerId)) {
      await this.d.store.patch(s.id, { enabled: false, nextRunAt: null, pausedReason: 'Zamanlanmış görevleri yalnız yönetici çalıştırabilir.' })
      return
    }
    // Önce sıradaki zaman kaydedilir: sunucu tam bu anda kapansa bile aynı görev iki kez çalışmaz.
    const next = nextRun(s.repeat, s.time, s.timeZone, now)
    await this.d.store.patch(s.id, { nextRunAt: iso(next), ...(next === null ? { enabled: false } : {}) })
    if (now - Date.parse(s.nextRunAt!) > CATCH_UP_MS) return this.log(s.id, now, null, 'Sunucu kapalıydı; çalışma atlandı.')
    if ((await this.failures(s)) >= maxFailures(s)) {
      await this.d.store.patch(s.id, { enabled: false, nextRunAt: null, pausedReason: `Son ${maxFailures(s)} çalışma başarısız oldu. Nedenini düzeltip yeniden açın.` })
      return
    }
    await this.run(s, now)
  }

  /** İşi açar. Önceki çalışma sürüyorsa açmaz ve nedenini döner; elle başlatmada (manual) bu geçmişe yazılmaz. */
  async run(s: Schedule, now = Date.now(), manual = false): Promise<{ jobId: string } | { note: string }> {
    const last = s.runs.find((r) => r.jobId)?.jobId
    const st = last ? await this.d.status(last) : undefined
    if (st && ACTIVE.has(st)) {
      const note = st === 'needs_approval' ? 'Önceki çalışma onayınızı bekliyor; yenisi açılmadı.' : 'Önceki çalışma sürüyordu; yenisi açılmadı.'
      if (!manual) await this.log(s.id, now, null, note)
      return { note }
    }
    try {
      const jobId = await this.d.start(s)
      await this.log(s.id, now, jobId, null)
      return { jobId }
    } catch (e) {
      const note = `Başlatılamadı: ${e instanceof Error ? e.message : String(e)}`
      await this.log(s.id, now, null, note)
      return { note }
    }
  }

  /** Görev son açıldığından beri üst üste başarısız iş sayısı. */
  private async failures(s: Schedule): Promise<number> {
    let n = 0
    for (const r of s.runs) {
      if (r.note === REOPENED) break
      if (!r.jobId) continue
      if (n >= maxFailures(s) || (await this.d.status(r.jobId)) !== 'failed') break
      n++
    }
    return n
  }

  private async log(id: string, now: number, jobId: string | null, note: string | null): Promise<void> {
    const s = this.d.store.get(id)
    if (s) await this.d.store.patch(id, { runs: [{ at: new Date(now).toISOString(), jobId, note, status: null }, ...s.runs].slice(0, KEEP_RUNS) })
  }
}
