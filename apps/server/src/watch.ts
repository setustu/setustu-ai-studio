// Gözcü: kendi kendine çalışan işlerden biri durunca yöneticiye e-posta gönderir ve sohbetten haber verir.
// Her sorun bir kez bildirilir; düzelip yeniden bozulursa yeniden bildirilir.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { JobStatus, Schedule } from '@setustu/shared'
import type { AccountStatus } from './accounts.ts'
import type { BackupStatus } from './backup-status.ts'
import type { BlogData } from './blog/store.ts'
import type { NewsData } from './news/store.ts'

export const WATCH_MS = 10 * 60_000
/** Haber akışı açıkken bu kadar süre haber çıkmazsa turlar hatasız bitse bile sorun sayılır. */
export const QUIET_NEWS_MS = 36 * 3_600_000

/** chat: görevin kendi işi bunu sohbette zaten bildirdi. */
export interface Problem { id: string; title: string; detail: string; page: string; chat?: boolean }
export interface WatchState {
  /** Bildirilmiş ve hâlâ süren sorunlar: kimlik → bildirim zamanı. */
  sent: Record<string, string>
  /** Sohbette bildirilenler; e-postadan bağımsızdır. */
  told?: Record<string, string>
  /** Daha önce bağlı görülen model hesapları; hiç bağlanmamış hesap sorun sayılmaz. */
  seen: string[]
}
export interface WatchInput {
  news: Pick<NewsData, 'enabled' | 'publish' | 'pausedReason' | 'items'>
  blog: Pick<BlogData, 'enabled' | 'pausedReason'>
  /** Yalnız yöneticinin görebildiği görevler. */
  schedules: Pick<Schedule, 'id' | 'name' | 'enabled' | 'pausedReason' | 'runs'>[]
  status(jobId: string): Promise<JobStatus | undefined>
  backup: Pick<BackupStatus, 'state' | 'problems'>
  accounts: Pick<AccountStatus, 'provider' | 'connected'>[]
}

const PROVIDER_NAME: Record<AccountStatus['provider'], string> = { claude: 'Claude', chatgpt: 'ChatGPT' }

export async function findProblems(i: WatchInput, seen: readonly string[], now = Date.now()): Promise<Problem[]> {
  const out: Problem[] = []
  if (!i.news.enabled && i.news.pausedReason) out.push({ id: 'haber:durdu', title: 'Haber akışı durdu', detail: i.news.pausedReason, page: '/haber-akisi' })
  else if (i.news.enabled && i.news.publish) {
    const last = Math.max(0, ...i.news.items.filter((x) => x.url).map((x) => Date.parse(x.at)))
    if (last && now - last > QUIET_NEWS_MS) out.push({ id: 'haber:sessiz', title: 'Haber akışı haber çıkarmıyor', detail: `Turlar çalışıyor ama ${Math.floor((now - last) / 3_600_000)} saattir haber yayımlanmadı.`, page: '/haber-akisi' })
  }
  if (!i.blog.enabled && i.blog.pausedReason) out.push({ id: 'blog:durdu', title: 'Blog akışı durdu', detail: i.blog.pausedReason, page: '/blog-akisi' })
  for (const s of i.schedules) {
    const add = (kind: string, title: string, detail: string, chat = false) => out.push({ id: `gorev:${s.id}:${kind}`, title: `${title}: ${s.name}`, detail, page: '/zamanlanmis', ...(chat ? { chat } : {}) })
    if (!s.enabled && s.pausedReason) { add('durdu', 'Zamanlanmış görev durdu', s.pausedReason); continue }
    const run = s.runs[0]
    if (!run) continue
    if (run.note?.startsWith('Başlatılamadı')) { add('hata', 'Zamanlanmış görev çalışmadı', run.note); continue }
    const jobId = s.runs.find((r) => r.jobId)?.jobId
    const st = jobId ? await i.status(jobId) : undefined
    if (st === 'failed') add('hata', 'Zamanlanmış görev başarısız oldu', 'Son çalışma hatayla bitti. Nedeni iş sayfasında yazıyor.', true)
    if (st === 'needs_approval') add('onay', 'Zamanlanmış görev onayınızı bekliyor', 'Onaylamadan sürmez, yeni çalışma da açılmaz.', true)
  }
  if (i.backup.state === 'problem') out.push({ id: 'yedek', title: 'Yedekte sorun var', detail: i.backup.problems.join(' '), page: '/ayarlar' })
  for (const a of i.accounts) if (!a.connected && seen.includes(a.provider)) {
    const name = PROVIDER_NAME[a.provider]
    out.push({ id: `hesap:${a.provider}`, title: `${name} bağlantısı koptu`, detail: `${name} kullanan işler yeniden bağlanana kadar çalışmaz.`, page: '/ayarlar' })
  }
  return out
}

export interface WatcherDeps {
  input(): Promise<WatchInput>
  /** Bildirim adresi ya da e-posta hesabı yoksa null; sorunlar bildirilmemiş sayılır. */
  send: () => ((p: Problem[]) => Promise<void>) | null
  /** Sorunu yöneticinin sohbetine yazar. */
  tell?(p: Problem): void
  file?: string | undefined
}

export class Watcher {
  state: WatchState = { sent: {}, seen: [] }
  /** Son bildirim gönderilemediyse nedeni. */
  error: string | null = null
  private before = new Set<string>()
  private last = 0
  private busy = false
  private readonly d: WatcherDeps
  constructor(d: WatcherDeps) { this.d = d }

  /** Bozuk ya da eksik kayıt gözcüyü durdurmaz; en kötüsü bir bildirim yinelenir. */
  async load(): Promise<void> {
    if (!this.d.file) return
    try {
      const x = JSON.parse(await readFile(this.d.file, 'utf8')) as Partial<WatchState>
      this.state = { sent: x.sent && typeof x.sent === 'object' ? x.sent : {}, seen: Array.isArray(x.seen) ? x.seen : [], ...(x.told && typeof x.told === 'object' ? { told: x.told } : {}) }
    } catch { /* ilk çalışma */ }
  }

  async tick(now = Date.now()): Promise<void> {
    if (this.busy || now - this.last < WATCH_MS) return
    this.busy = true
    this.last = now
    try { await this.check(now) } finally { this.busy = false }
  }

  async check(now = Date.now()): Promise<void> {
    const input = await this.d.input()
    const old = JSON.stringify(this.state)
    const seen = [...new Set([...this.state.seen, ...input.accounts.filter((a) => a.connected).map((a) => a.provider as string)])]
    const all = await findProblems(input, seen, now)
    const ids = new Set(all.map((p) => p.id))
    const still = (r: Record<string, string>) => Object.fromEntries(Object.entries(r).filter(([id]) => ids.has(id)))
    this.state = { seen, sent: still(this.state.sent), ...(this.d.tell ? { told: still(this.state.told ?? {}) } : {}) }
    for (const p of all) {
      if (!this.d.tell || p.chat || this.state.told![p.id] || !this.before.has(p.id)) continue
      this.state.told![p.id] = new Date(now).toISOString()
      this.d.tell(p)
    }
    // Anlık aksama bildirilmesin diye sorun art arda iki bakışta da görülmelidir.
    const due = all.filter((p) => !this.state.sent[p.id] && this.before.has(p.id))
    this.before = ids
    const send = due.length ? this.d.send() : null
    if (send) {
      try {
        await send(due)
        for (const p of due) this.state.sent[p.id] = new Date(now).toISOString()
        this.error = null
      } catch (e) { this.error = (e as Error).message.slice(0, 300) }
    }
    if (JSON.stringify(this.state) !== old) await this.save()
  }

  private async save(): Promise<void> {
    const file = this.d.file
    if (!file) return
    await mkdir(dirname(file), { recursive: true })
    await writeFile(`${file}.tmp`, JSON.stringify(this.state, null, 2), { mode: 0o600 })
    await rename(`${file}.tmp`, file)
  }
}
