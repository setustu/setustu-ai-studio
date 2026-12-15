// HTTP API. Kimlik doğrulama henüz yok (ADR 0001, açık karar 2): sunucu yalnız 127.0.0.1'de dinler.
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { streamSSE } from 'hono/streaming'
import { ApprovalDecision, CreateJobRequest, type JobEvent } from '@setustu/shared'
import type { Registry } from '@setustu/skills'
import {
  approvalTool, fileTools, runAgent, scriptTool, skillTools, systemPrompt,
  type ModelClient, type Sandbox,
} from '@setustu/agent'
import { JobStore } from './jobs.ts'

export interface Deps {
  registry: Registry
  model: ModelClient
  sandbox: Sandbox
  jobsDir: string
  allowedOrigins: string[]
  budgetUsd?: number
}

export function createApp(d: Deps) {
  const store = new JobStore()
  const app = new Hono()
  app.use('/api/*', cors({ origin: d.allowedOrigins }))

  app.get('/api/health', (c) => c.json({ ok: true, skills: d.registry.list().length }))

  app.get('/api/skills', (c) => c.json(d.registry.list().map(({ name, group, description }) => ({ name, group, description }))))

  app.post('/api/jobs', async (c) => {
    const parsed = CreateJobRequest.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues }, 400)
    const { task, tier, skill } = parsed.data
    if (skill && !d.registry.get(skill)) return c.json({ error: `Bilinmeyen skill: ${skill}` }, 400)
    const job = store.create(task, tier)
    const jobDir = join(d.jobsDir, job.id)
    await mkdir(jobDir, { recursive: true })
    void (async () => {
      store.setStatus(job.id, 'running')
      try {
        const r = await runAgent({
          task: skill ? `${task}\n\n(Kullanılacak skill: ${skill})` : task,
          tier,
          system: systemPrompt(d.registry.list()),
          model: d.model,
          tools: [...skillTools(d.registry), ...fileTools(jobDir), scriptTool(d.registry, d.sandbox, jobDir), approvalTool],
          approve: (a) => store.askApproval(job.id, a.action, a.reason),
          onEvent: (e) => store.emit(job.id, e),
          ...(d.budgetUsd !== undefined ? { budgetUsd: d.budgetUsd } : {}),
        })
        store.setStatus(job.id, r.status)
      } catch (e) {
        store.emit(job.id, { type: 'error', message: e instanceof Error ? e.message : String(e) })
        store.setStatus(job.id, 'failed')
      }
    })()
    return c.json(job, 201)
  })

  app.get('/api/jobs/:id', (c) => {
    const job = store.get(c.req.param('id'))
    return job ? c.json(job) : c.json({ error: 'Bulunamadı' }, 404)
  })

  app.get('/api/jobs/:id/events', (c) => {
    const id = c.req.param('id')
    if (!store.get(id)) return c.json({ error: 'Bulunamadı' }, 404)
    return streamSSE(c, async (stream) => {
      const queue: JobEvent[] = []
      let wake: (() => void) | undefined
      const sub = store.subscribe(id, (e) => { queue.push(e); wake?.() })
      if (!sub) return
      queue.unshift(...sub.past)
      stream.onAbort(() => { sub.unsubscribe(); wake?.() })
      const terminal = new Set(['done', 'failed', 'cancelled'])
      while (!stream.aborted) {
        const e = queue.shift()
        if (!e) { await new Promise<void>((r) => { wake = r }); continue }
        await stream.writeSSE({ event: e.type, data: JSON.stringify(e) })
        if (e.type === 'status' && terminal.has(e.status)) break
      }
      sub.unsubscribe()
    })
  })

  app.post('/api/approvals/:id', async (c) => {
    const parsed = ApprovalDecision.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues }, 400)
    return store.decide(c.req.param('id'), parsed.data.approved) ? c.json({ ok: true as const }) : c.json({ error: 'Bulunamadı' }, 404)
  })

  return { app, store }
}
