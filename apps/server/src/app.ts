// HTTP API. Kimlik doğrulama henüz yok (ADR 0001, açık karar 2): sunucu yalnız 127.0.0.1'de dinler.
import { mkdir } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { streamSSE } from 'hono/streaming'
import { ApprovalDecision, CreateJobRequest, SendMessageRequest, type JobEvent, type Tier } from '@setustu/shared'
import type { Registry } from '@setustu/skills'
import {
  approvalTool, fileTools, listFiles, planTool, readVersion, runAgent, scriptTool, skillTools, systemPrompt,
  type ChatMessage, type ModelClient, type Sandbox,
} from '@setustu/agent'
import { JobStore, TERMINAL } from './jobs.ts'
import type { Persistence } from './persistence.ts'

export interface Deps {
  registry: Registry
  model: ModelClient
  sandbox: Sandbox
  jobsDir: string
  allowedOrigins: string[]
  /** Her çalıştırma için bütçe tavanı (ABD doları). */
  budgetUsd?: number
  persistence?: Persistence
}

/** Çalışan işin bellekteki durumu. */
interface RunState {
  running: boolean
  inbox: string[]
  controller?: AbortController | undefined
  history?: ChatMessage[]
}

const MIME: Record<string, string> = {
  '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.html': 'text/html; charset=utf-8', '.pdf': 'application/pdf',
}

export function createApp(d: Deps) {
  const store = new JobStore(d.persistence)
  const states = new Map<string, RunState>()
  const state = (id: string): RunState => {
    let s = states.get(id)
    if (!s) { s = { running: false, inbox: [] }; states.set(id, s) }
    return s
  }
  const jobDir = (id: string) => join(d.jobsDir, id)

  /** İşi (ya da sürdürmeyi) arka planda çalıştırır. */
  function run(id: string, task: string, tier: Tier): void {
    const s = state(id)
    s.running = true
    s.controller = new AbortController()
    const dir = jobDir(id)
    void (async () => {
      await store.revive(id)
      store.setStatus(id, 'running')
      try {
        await mkdir(dir, { recursive: true })
        const history = s.history ?? (await d.persistence?.loadHistory(id))
        const r = await runAgent({
          task,
          tier,
          system: systemPrompt(d.registry.list()),
          ...(history?.length ? { history } : {}),
          model: d.model,
          tools: [
            ...skillTools(d.registry),
            ...fileTools(dir, (w) => store.emit(id, { type: 'file', ...w })),
            scriptTool(d.registry, d.sandbox, dir),
            planTool((items) => store.emit(id, { type: 'plan', items })),
            approvalTool,
          ],
          approve: (a) => store.askApproval(id, a.action, a.reason),
          onEvent: (e) => store.emit(id, e),
          drainInbox: () => s.inbox.splice(0),
          signal: s.controller!.signal,
          ...(d.budgetUsd !== undefined ? { budgetUsd: d.budgetUsd } : {}),
        })
        s.history = r.messages
        await d.persistence?.saveHistory(id, r.messages)
        store.setStatus(id, r.status)
      } catch (e) {
        store.emit(id, { type: 'error', message: e instanceof Error ? e.message : String(e) })
        store.setStatus(id, 'failed')
      } finally {
        s.running = false
        s.controller = undefined
      }
      // Döngü bittikten hemen sonra gelen mesaj kaybolmasın.
      const late = s.inbox.splice(0)
      if (late.length) run(id, late.join('\n\n'), tier)
    })()
  }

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
    store.emit(job.id, { type: 'user_message', content: task })
    run(job.id, skill ? `${task}\n\n(Kullanılacak skill: ${skill})` : task, tier)
    return c.json(job, 201)
  })

  app.get('/api/jobs', async (c) => {
    const n = Number(c.req.query('limit') ?? 30)
    return c.json(await store.list(Number.isInteger(n) && n > 0 && n <= 100 ? n : 30))
  })

  app.get('/api/jobs/:id', async (c) => {
    const job = await store.get(c.req.param('id'))
    return job ? c.json(job) : c.json({ error: 'Bulunamadı' }, 404)
  })

  // Çalışan işe yön verir; bitmiş işi aynı konuşmada sürdürür.
  app.post('/api/jobs/:id/messages', async (c) => {
    const id = c.req.param('id')
    const parsed = SendMessageRequest.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: parsed.error.issues }, 400)
    const job = await store.get(id)
    if (!job || !(await store.revive(id))) return c.json({ error: 'Bulunamadı' }, 404)
    const s = state(id)
    store.emit(id, { type: 'user_message', content: parsed.data.content })
    if (s.running) {
      s.inbox.push(parsed.data.content)
      return c.json({ mode: 'steered' as const })
    }
    run(id, parsed.data.content, parsed.data.tier ?? job.tier)
    return c.json({ mode: 'continued' as const })
  })

  app.post('/api/jobs/:id/stop', async (c) => {
    const id = c.req.param('id')
    if (!(await store.get(id))) return c.json({ error: 'Bulunamadı' }, 404)
    const s = states.get(id)
    if (!s?.running || !s.controller) return c.json({ error: 'İş çalışmıyor' }, 409)
    s.controller.abort()
    store.cancelApprovals(id)
    return c.json({ ok: true as const })
  })

  app.get('/api/jobs/:id/files', async (c) => {
    const id = c.req.param('id')
    if (!(await store.get(id))) return c.json({ error: 'Bulunamadı' }, 404)
    return c.json(await listFiles(jobDir(id)))
  })

  app.get('/api/jobs/:id/files/*', async (c) => {
    const id = c.req.param('id')
    if (!(await store.get(id))) return c.json({ error: 'Bulunamadı' }, 404)
    const marker = `/files/`
    const raw = c.req.path.slice(c.req.path.indexOf(marker) + marker.length)
    let path: string
    try { path = raw.split('/').map(decodeURIComponent).join('/') } catch { return c.json({ error: 'Geçersiz yol' }, 400) }
    const v = c.req.query('v')
    const version = v === undefined ? undefined : Number(v)
    let body: Buffer
    try {
      body = await readVersion(jobDir(id), path, version)
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      return code === 'ENOENT' ? c.json({ error: 'Dosya yok' }, 404) : c.json({ error: (e as Error).message }, 400)
    }
    // Ajan çıktısı güvenilmez içeriktir: tarayıcıda betik çalışmasın.
    return c.body(new Uint8Array(body), 200, {
      'content-type': MIME[extname(path).toLowerCase()] ?? 'application/octet-stream',
      'content-security-policy': "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'",
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
    })
  })

  app.get('/api/jobs/:id/events', async (c) => {
    const id = c.req.param('id')
    const queue: JobEvent[] = []
    let wake: (() => void) | undefined
    const sub = await store.subscribe(id, (e) => { queue.push(e); wake?.() })
    if (!sub) return c.json({ error: 'Bulunamadı' }, 404)
    queue.unshift(...sub.past)
    return streamSSE(c, async (stream) => {
      stream.onAbort(() => { sub.unsubscribe(); wake?.() })
      while (!stream.aborted) {
        const e = queue.shift()
        if (!e) {
          if (!sub.live) break // bitmiş iş: kayıttaki olaylar gönderildi
          await new Promise<void>((r) => { wake = r })
          continue
        }
        await stream.writeSSE({ event: e.type, data: JSON.stringify(e) })
        // Bitiş olayı geldiğinde, ardından yeni bir çalıştırma başlamadıysa akışı kapat.
        if (e.type === 'status' && TERMINAL.has(e.status) && !queue.length && !states.get(id)?.running) break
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
