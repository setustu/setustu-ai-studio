// Bellek içi iş deposu (MVP iskeleti). Postgres'e geçişte arayüz aynı kalır.
import { randomUUID } from 'node:crypto'
import type { ApprovalRequest, Job, JobEvent, JobStatus } from '@setustu/shared'

type Listener = (e: JobEvent) => void

interface Record_ {
  job: Job
  events: JobEvent[]
  listeners: Set<Listener>
}

interface Pending {
  request: ApprovalRequest
  resolve(approved: boolean): void
}

export class JobStore {
  private jobs = new Map<string, Record_>()
  private approvals = new Map<string, Pending>()

  create(task: string, tier: Job['tier']): Job {
    const job: Job = {
      id: randomUUID(),
      task,
      tier,
      status: 'queued',
      createdAt: new Date().toISOString(),
      usage: { promptTokens: 0, completionTokens: 0, costUsd: 0 },
    }
    this.jobs.set(job.id, { job, events: [], listeners: new Set() })
    return job
  }

  get(id: string): Job | undefined {
    return this.jobs.get(id)?.job
  }

  emit(id: string, e: JobEvent): void {
    const r = this.jobs.get(id)
    if (!r) return
    if (e.type === 'status') r.job.status = e.status
    if (e.type === 'usage') r.job.usage = e.usage
    r.events.push(e)
    for (const l of r.listeners) l(e)
  }

  setStatus(id: string, status: JobStatus): void {
    this.emit(id, { type: 'status', status })
  }

  /** Önceki olayları verir ve yenilerine abone eder. */
  subscribe(id: string, l: Listener): { past: JobEvent[]; unsubscribe(): void } | undefined {
    const r = this.jobs.get(id)
    if (!r) return undefined
    r.listeners.add(l)
    return { past: [...r.events], unsubscribe: () => r.listeners.delete(l) }
  }

  /** Onay isteği açar; karar gelene kadar bekler. */
  askApproval(jobId: string, action: string, reason: string): Promise<boolean> {
    const request: ApprovalRequest = { id: randomUUID(), jobId, action, reason }
    return new Promise((resolve) => {
      this.approvals.set(request.id, { request, resolve })
      this.setStatus(jobId, 'needs_approval')
      this.emit(jobId, { type: 'approval', request })
    })
  }

  decide(approvalId: string, approved: boolean): boolean {
    const p = this.approvals.get(approvalId)
    if (!p) return false
    this.approvals.delete(approvalId)
    this.setStatus(p.request.jobId, 'running')
    p.resolve(approved)
    return true
  }
}
