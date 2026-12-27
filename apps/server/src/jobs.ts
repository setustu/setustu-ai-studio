// İş deposu. Canlı iş ve aboneler bellekte; kalıcılık verilirse her değişiklik sırayla yazılır.
import { randomUUID } from 'node:crypto'
import type { ApprovalRequest, Job, JobEvent, JobStatus } from '@setustu/shared'
import type { Persistence } from './persistence.ts'
import { canSee, type Viewer } from './owner.ts'

type Listener = (e: JobEvent) => void

interface Live {
  job: Job
  events: JobEvent[]
  listeners: Set<Listener>
  /** Bu işin yazma kuyruğu: olaylar veritabanına sırasıyla gider. */
  writes: Promise<void>
}

interface Pending {
  request: ApprovalRequest
  resolve(approved: boolean): void
}

export const TERMINAL: ReadonlySet<JobStatus> = new Set(['done', 'failed', 'cancelled'])

export class JobStore {
  private live = new Map<string, Live>()
  private approvals = new Map<string, Pending>()
  private readonly watchers = new Set<(job: Job, e: JobEvent) => void>()
  private readonly deciders = new Set<(approvalId: string, approved: boolean) => void>()
  private readonly persist: Persistence | undefined
  private readonly onWriteError: (e: unknown) => void

  constructor(persist?: Persistence, onWriteError: (e: unknown) => void = (e) => console.error('Kalıcılık hatası:', e)) {
    this.persist = persist
    this.onWriteError = onWriteError
  }

  /** Bütün işlerin kalıcı olaylarını izler (akan yanıt parçaları hariç). */
  watch(onEvent: (job: Job, e: JobEvent) => void, onDecide: (approvalId: string, approved: boolean) => void): void {
    this.watchers.add(onEvent)
    this.deciders.add(onDecide)
  }

  private enqueue(r: Live, write: (p: Persistence) => Promise<void>): void {
    const p = this.persist
    if (!p) return
    r.writes = r.writes.then(() => write(p)).catch(this.onWriteError)
  }

  create(task: string, tier: Job['tier'], mode: Job['mode'] = 'work', projectId: string | null = null, permission: Job['permission'] = 'auto', workspaceId: string | null = null, ownerId: string | null = null, model: string | null = null, department: string | null = null): Job {
    const job: Job = {
      id: randomUUID(),
      task,
      title: null,
      tier,
      model,
      mode,
      projectId,
      workspaceId,
      permission,
      ownerId,
      department,
      status: 'queued',
      createdAt: new Date().toISOString(),
      usage: { promptTokens: 0, completionTokens: 0, costUsd: 0 },
    }
    const r: Live = { job, events: [], listeners: new Set(), writes: Promise.resolve() }
    this.live.set(job.id, r)
    this.enqueue(r, (p) => p.saveJob({ ...job }))
    return job
  }

  /** Bellekteki iş (eşzamanlı); yoksa undefined. */
  peek(id: string): Job | undefined {
    return this.live.get(id)?.job
  }

  /** Yetki düzeyini değiştirir; çalışan işin sonraki adımı yeni düzeyle değerlendirilir. */
  setPermission(id: string, permission: Job['permission']): Job | undefined {
    const r = this.live.get(id)
    if (!r) return undefined
    r.job = { ...r.job, permission }
    this.enqueue(r, (p) => p.saveJob({ ...r.job }))
    return r.job
  }

  /** Ad, model ya da katman değişikliği; sonraki çalıştırma yeni modelle başlar. */
  update(id: string, u: Partial<Pick<Job, 'title' | 'model' | 'tier'>>): Job | undefined {
    const r = this.live.get(id)
    if (!r) return undefined
    r.job = { ...r.job, ...u }
    this.enqueue(r, (p) => p.saveJob({ ...r.job }))
    return r.job
  }

  /** Sohbet ↔ İş geçişi; sonraki çalıştırma yeni modun araçlarıyla başlar. */
  setMode(id: string, mode: Job['mode']): Job | undefined {
    const r = this.live.get(id)
    if (!r) return undefined
    r.job = { ...r.job, mode }
    this.enqueue(r, (p) => p.saveJob({ ...r.job }))
    return r.job
  }

  /** Bellekteki iş; yoksa kalıcı kayıttan. */
  async get(id: string): Promise<Job | undefined> {
    return this.live.get(id)?.job ?? (await this.persist?.loadJob(id))
  }

  /** En yeni işler (verilirse yalnız o kullanıcının gördükleri). Bellekteki canlı durum kayıttakinin önüne geçer. */
  async list(limit = 30, viewer?: Viewer): Promise<Job[]> {
    const byId = new Map<string, Job>()
    for (const j of (await this.persist?.listJobs(limit, viewer)) ?? []) byId.set(j.id, j)
    for (const r of this.live.values()) if (!viewer || canSee(r.job.ownerId, viewer)) byId.set(r.job.id, r.job)
    return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit)
  }

  emit(id: string, e: JobEvent): void {
    const r = this.live.get(id)
    if (!r) return
    // Akan yanıt parçası yalnız o an bağlı olanlara gider; kayda ve geçmişe girmez.
    if (e.type === 'delta') { for (const l of r.listeners) l(e); return }
    // Konuşma mesajlarına zaman damgası (arayüzde saat olarak görünür).
    if ((e.type === 'user_message' || e.type === 'message') && !e.at) e = { ...e, at: new Date().toISOString() }
    if (e.type === 'status') r.job.status = e.status
    if (e.type === 'usage') r.job.usage = e.usage
    const seq = r.events.length
    r.events.push(e)
    this.enqueue(r, (p) => p.appendEvent(id, seq, e))
    if (e.type === 'status' || e.type === 'usage') {
      const snapshot = { ...r.job, usage: { ...r.job.usage } }
      this.enqueue(r, (p) => p.saveJob(snapshot))
    }
    for (const l of r.listeners) l(e)
    for (const w of this.watchers) w(r.job, e)
    if (e.type === 'status' && TERMINAL.has(e.status) && this.persist) {
      // Bitmiş iş kalıcı kayıtta duruyor; yazmalar bitince bellekten çıkar.
      void r.writes.then(() => {
        // Bu arada iş sürdürüldüyse (yeni çalıştırma) bellekte kalır.
        if (!r.listeners.size && TERMINAL.has(r.job.status) && this.live.get(id) === r) this.live.delete(id)
      })
    }
  }

  /** İşi bellekten çıkarır (kalıcı silme ayrıca yapılır). Bekleyen yazmalar bitince döner. */
  async forget(id: string): Promise<void> {
    const r = this.live.get(id)
    if (!r) return
    this.live.delete(id)
    r.listeners.clear()
    await r.writes.catch(() => {})
  }

  setStatus(id: string, status: JobStatus): void {
    this.emit(id, { type: 'status', status })
  }

  /** Önceki olayları verir ve yenilerine abone eder. Bitmiş ve bellekte olmayan işte abonelik yoktur. */
  async subscribe(id: string, l: Listener): Promise<{ past: JobEvent[]; live: boolean; unsubscribe(): void } | undefined> {
    const r = this.live.get(id)
    if (r) {
      r.listeners.add(l)
      return { past: [...r.events], live: true, unsubscribe: () => r.listeners.delete(l) }
    }
    if (!this.persist || !(await this.persist.loadJob(id))) return undefined
    return { past: await this.persist.loadEvents(id), live: false, unsubscribe: () => {} }
  }

  /** Onay isteği açar ve kaydeder; karar gelene kadar bekler. */
  askApproval(jobId: string, action: string, reason: string): Promise<boolean> {
    const request: ApprovalRequest = { id: randomUUID(), jobId, action, reason }
    const r = this.live.get(jobId)
    if (r) this.enqueue(r, (p) => p.saveApproval(request))
    return new Promise((resolve) => {
      this.approvals.set(request.id, { request, resolve })
      this.setStatus(jobId, 'needs_approval')
      this.emit(jobId, { type: 'approval', request })
    })
  }

  /** Onayın ait olduğu iş (sahiplik denetimi için). */
  approvalJob(approvalId: string): string | undefined {
    return this.approvals.get(approvalId)?.request.jobId
  }

  decide(approvalId: string, approved: boolean): boolean {
    const p = this.approvals.get(approvalId)
    if (!p) return false
    this.approvals.delete(approvalId)
    const r = this.live.get(p.request.jobId)
    if (r) this.enqueue(r, (db) => db.decideApproval(approvalId, approved))
    for (const w of this.deciders) w(approvalId, approved)
    this.setStatus(p.request.jobId, 'running')
    p.resolve(approved)
    return true
  }

  /** Bellekte olmayan (bitmiş) işi kayıttan geri yükler; olay sırası kaldığı yerden sürer. */
  async revive(id: string): Promise<boolean> {
    if (this.live.has(id)) return true
    if (!this.persist) return false
    const job = await this.persist.loadJob(id)
    if (!job) return false
    if (this.live.has(id)) return true
    const events = await this.persist.loadEvents(id)
    this.live.set(id, { job, events, listeners: new Set(), writes: Promise.resolve() })
    return true
  }

  /** İş durdurulunca bekleyen onayları reddedilmiş sayar. */
  cancelApprovals(jobId: string): number {
    let n = 0
    for (const [id, p] of this.approvals) {
      if (p.request.jobId !== jobId) continue
      this.approvals.delete(id)
      const r = this.live.get(jobId)
      if (r) this.enqueue(r, (db) => db.decideApproval(id, false))
      for (const w of this.deciders) w(id, false)
      p.resolve(false)
      n++
    }
    return n
  }

  /** Testler ve kapanış için: işin bekleyen yazmalarını bitirir. */
  async flush(id: string): Promise<void> {
    await this.live.get(id)?.writes
  }
}
