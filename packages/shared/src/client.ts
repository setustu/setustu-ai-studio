// Üç istemcinin de kullandığı API istemcisi. Yalnız fetch kullanır (tarayıcı, React Native, Node).
import { z } from 'zod'
import { ApprovalDecision, CreateJobRequest, Job, SkillSummary } from './schemas.ts'

export interface StudioClient {
  skills(): Promise<SkillSummary[]>
  createJob(req: z.input<typeof CreateJobRequest>): Promise<Job>
  job(id: string): Promise<Job>
  decide(approvalId: string, decision: ApprovalDecision): Promise<void>
  eventsUrl(jobId: string): string
}

export function createClient(baseUrl: string, fetchImpl: typeof fetch = fetch): StudioClient {
  const base = baseUrl.replace(/\/$/, '')
  async function call<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
    const res = await fetchImpl(base + path, {
      ...init,
      headers: { 'content-type': 'application/json', ...init?.headers },
    })
    if (!res.ok) throw new Error(`${init?.method ?? 'GET'} ${path}: ${res.status}`)
    return schema.parse(await res.json())
  }
  return {
    skills: () => call('/api/skills', z.array(SkillSummary)),
    createJob: (req) => call('/api/jobs', Job, { method: 'POST', body: JSON.stringify(CreateJobRequest.parse(req)) }),
    job: (id) => call(`/api/jobs/${encodeURIComponent(id)}`, Job),
    decide: async (approvalId, decision) => {
      await call(`/api/approvals/${encodeURIComponent(approvalId)}`, z.object({ ok: z.literal(true) }), {
        method: 'POST',
        body: JSON.stringify(ApprovalDecision.parse(decision)),
      })
    },
    eventsUrl: (jobId) => `${base}/api/jobs/${encodeURIComponent(jobId)}/events`,
  }
}
