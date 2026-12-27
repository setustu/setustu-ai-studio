// Dosya tabanlı kalıcılık (DATABASE_URL yokken): her iş kendi klasöründe. Tek süreç içindir.
// <dir>/<id>/job.json, events.jsonl, history.json; onay kararları <dir>/approvals.jsonl.
import { appendFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Job, JobEvent, type ApprovalRequest } from '@setustu/shared'
import type { ChatMessage } from '@setustu/agent'
import type { Persistence } from './persistence.ts'
import { canSee } from './owner.ts'

const ID = /^[0-9a-f-]{36}$/i
const OPEN = new Set(['queued', 'running', 'needs_approval'])
let tmpN = 0

export async function filePersistence(dir: string): Promise<Persistence> {
  await mkdir(dir, { recursive: true })
  const historyWrites = new Map<string, Promise<void>>()
  const jobDir = (id: string) => {
    if (!ID.test(id)) throw new Error('Geçersiz iş kimliği')
    return join(dir, id)
  }
  /** Yarım yazılmış dosya kalmasın: önce geçici dosya, sonra yeniden adlandırma. */
  async function writeAtomic(path: string, data: string) {
    const tmp = `${path}.${process.pid}.${(tmpN++).toString(36)}.tmp`
    await writeFile(tmp, data, 'utf8')
    await rename(tmp, path)
  }
  async function readJob(id: string): Promise<Job | undefined> {
    if (!ID.test(id)) return undefined
    try {
      const parsed = Job.safeParse(JSON.parse(await readFile(join(dir, id, 'job.json'), 'utf8')))
      return parsed.success ? parsed.data : undefined
    } catch { return undefined }
  }
  async function saveJob(j: Job) {
    await mkdir(jobDir(j.id), { recursive: true })
    await writeAtomic(join(jobDir(j.id), 'job.json'), JSON.stringify(j))
  }

  const p: Persistence = {
    saveJob,
    async appendEvent(jobId, _seq, e) {
      await mkdir(jobDir(jobId), { recursive: true })
      await appendFile(join(jobDir(jobId), 'events.jsonl'), JSON.stringify(e) + '\n', 'utf8')
    },
    loadJob: readJob,
    async deleteJob(id) {
      if (!ID.test(id)) return
      await historyWrites.get(id)?.catch(() => {})
      historyWrites.delete(id)
      // Yeni biten işin son satırı hâlâ yazılıyor olabilir; klasör o anda dolarsa silme yeniden denenir.
      await rm(jobDir(id), { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    },
    async listJobs(limit, viewer) {
      const names = (await readdir(dir, { withFileTypes: true })).filter((d) => d.isDirectory() && ID.test(d.name)).map((d) => d.name)
      const jobs = (await Promise.all(names.map(readJob))).filter((j): j is Job => !!j)
      return jobs.filter((j) => !viewer || canSee(j.ownerId, viewer)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit)
    },
    async loadEvents(id) {
      if (!ID.test(id)) return []
      let raw = ''
      try { raw = await readFile(join(dir, id, 'events.jsonl'), 'utf8') } catch { return [] }
      const out: JobEvent[] = []
      // Çökme anında yarım kalmış son satır atlanır.
      for (const line of raw.split('\n')) {
        if (!line.trim()) continue
        try {
          const p = JobEvent.safeParse(JSON.parse(line))
          if (p.success) out.push(p.data)
        } catch { /* bozuk satır */ }
      }
      return out
    },
    async saveApproval(r: ApprovalRequest) {
      await appendFile(join(dir, 'approvals.jsonl'), JSON.stringify({ ...r, at: new Date().toISOString() }) + '\n', 'utf8')
    },
    async decideApproval(id, approved) {
      await appendFile(join(dir, 'approvals.jsonl'), JSON.stringify({ id, approved, decidedAt: new Date().toISOString() }) + '\n', 'utf8')
    },
    saveHistory(id, messages: ChatMessage[]) {
      // Aynı işin yazımları sırayla: eski bir anlık görüntü yenisinin üstüne yazılmasın.
      const data = JSON.stringify(messages)
      const next = (historyWrites.get(id) ?? Promise.resolve())
        .catch(() => {})
        .then(async () => {
          await mkdir(jobDir(id), { recursive: true })
          await writeAtomic(join(jobDir(id), 'history.json'), data)
        })
      historyWrites.set(id, next)
      return next
    },
    async loadHistory(id) {
      if (!ID.test(id)) return undefined
      try { return JSON.parse(await readFile(join(dir, id, 'history.json'), 'utf8')) as ChatMessage[] } catch { return undefined }
    },
    async failInterrupted() {
      let n = 0
      for (const j of await p.listJobs(Number.MAX_SAFE_INTEGER)) {
        if (!OPEN.has(j.status)) continue
        await saveJob({ ...j, status: 'failed' })
        await appendFile(join(jobDir(j.id), 'events.jsonl'), JSON.stringify({ type: 'error', message: 'Sunucu yeniden başladı; iş yarıda kaldı. Mesaj yazarak sürdürebilirsin.' }) + '\n'
          + JSON.stringify({ type: 'status', status: 'failed' }) + '\n', 'utf8')
        n++
      }
      return n
    },
  }
  return p
}
