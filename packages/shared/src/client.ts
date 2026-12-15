// Üç istemcinin de kullandığı API istemcisi. Yalnız fetch kullanır (tarayıcı, React Native, Node).
import { z } from 'zod'
import {
  ApprovalDecision, CreateJobRequest, FileEntry, Job, SendMessageRequest, SendMessageResult, SkillSummary,
} from './schemas.ts'

export interface StudioClient {
  skills(): Promise<SkillSummary[]>
  createJob(req: z.input<typeof CreateJobRequest>): Promise<Job>
  job(id: string): Promise<Job>
  /** En yeni işler. */
  jobs(limit?: number): Promise<Job[]>
  /** Çalışan işe yön verir ya da bitmiş işi sürdürür. */
  send(jobId: string, req: SendMessageRequest): Promise<SendMessageResult>
  stop(jobId: string): Promise<void>
  files(jobId: string): Promise<FileEntry[]>
  fileUrl(jobId: string, path: string, version?: number): string
  decide(approvalId: string, decision: ApprovalDecision): Promise<void>
  eventsUrl(jobId: string): string
}

const Ok = z.object({ ok: z.literal(true) })

export function createClient(baseUrl: string, fetchImpl: typeof fetch = fetch): StudioClient {
  const base = baseUrl.replace(/\/$/, '')
  const job = (id: string) => `/api/jobs/${encodeURIComponent(id)}`
  async function call<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
    const res = await fetchImpl(base + path, {
      ...init,
      headers: { 'content-type': 'application/json', ...init?.headers },
    })
    if (!res.ok) throw new Error(`${init?.method ?? 'GET'} ${path}: ${res.status}`)
    return schema.parse(await res.json())
  }
  const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) })
  return {
    skills: () => call('/api/skills', z.array(SkillSummary)),
    createJob: (req) => call('/api/jobs', Job, post(CreateJobRequest.parse(req))),
    job: (id) => call(job(id), Job),
    jobs: (limit) => call(`/api/jobs${limit ? `?limit=${limit}` : ''}`, z.array(Job)),
    send: (id, req) => call(`${job(id)}/messages`, SendMessageResult, post(SendMessageRequest.parse(req))),
    stop: async (id) => { await call(`${job(id)}/stop`, Ok, post({})) },
    files: (id) => call(`${job(id)}/files`, z.array(FileEntry)),
    fileUrl: (id, path, version) =>
      `${base}${job(id)}/files/${path.split('/').map(encodeURIComponent).join('/')}${version ? `?v=${version}` : ''}`,
    decide: async (approvalId, decision) => {
      await call(`/api/approvals/${encodeURIComponent(approvalId)}`, Ok, post(ApprovalDecision.parse(decision)))
    },
    eventsUrl: (id) => `${base}${job(id)}/events`,
  }
}
