// İstemciler (web, masaüstü, mobil) ile sunucu arasındaki sözleşme.
import { z } from 'zod'

/** Model katmanı. Hangi modele karşılık geldiği ağ geçidi yapılandırmasında durur. */
export const Tier = z.enum(['e', 'd', 'g'])
export type Tier = z.infer<typeof Tier>

export const SkillSummary = z.object({
  name: z.string(),
  group: z.string(),
  description: z.string(),
})
export type SkillSummary = z.infer<typeof SkillSummary>

export const CreateJobRequest = z.object({
  task: z.string().min(1).max(20_000),
  tier: Tier.default('d'),
  skill: z.string().optional(),
})
export type CreateJobRequest = z.infer<typeof CreateJobRequest>

export const JobStatus = z.enum(['queued', 'running', 'needs_approval', 'done', 'failed', 'cancelled'])
export type JobStatus = z.infer<typeof JobStatus>

export const Usage = z.object({
  promptTokens: z.number().int().nonnegative(),
  completionTokens: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative().nullable(),
})
export type Usage = z.infer<typeof Usage>

export const Job = z.object({
  id: z.string(),
  task: z.string(),
  tier: Tier,
  status: JobStatus,
  createdAt: z.string(),
  usage: Usage,
})
export type Job = z.infer<typeof Job>

/** Onay kapısı: para harcayan, gönderen veya yayınlayan her adım burada durur. */
export const ApprovalRequest = z.object({
  id: z.string(),
  jobId: z.string(),
  action: z.string(),
  reason: z.string(),
})
export type ApprovalRequest = z.infer<typeof ApprovalRequest>

export const ApprovalDecision = z.object({ approved: z.boolean(), note: z.string().max(2000).optional() })
export type ApprovalDecision = z.infer<typeof ApprovalDecision>

/** SSE ile istemcilere giden iş olayları. */
export const JobEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('status'), status: JobStatus }),
  z.object({ type: z.literal('message'), role: z.enum(['assistant', 'tool']), content: z.string() }),
  z.object({ type: z.literal('tool_call'), tool: z.string(), input: z.unknown() }),
  z.object({ type: z.literal('approval'), request: ApprovalRequest }),
  z.object({ type: z.literal('usage'), usage: Usage }),
  z.object({ type: z.literal('error'), message: z.string() }),
])
export type JobEvent = z.infer<typeof JobEvent>

