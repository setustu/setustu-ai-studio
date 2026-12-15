// Sunucuyu başlatır. Yapılandırma ortam değişkenlerinden; sır değerleri koda yazılmaz.
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { loadRegistry } from '@setustu/skills'
import { dockerSandbox, gatewayClient } from '@setustu/agent'
import postgres from 'postgres'
import { createApp } from './app.ts'
import { migrate, pgPersistence, type Persistence } from './persistence.ts'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))
const env = process.env

const gatewayKey = env.GATEWAY_KEY
if (!gatewayKey) {
  console.error('GATEWAY_KEY tanımlı değil (LiteLLM sanal anahtarı). Sunucu iş çalıştıramaz.')
  process.exit(2)
}

const registry = await loadRegistry(env.SKILLS_ROOT ?? here('../../../../'))

// DATABASE_URL verilirse işler Postgres'te kalıcı; verilmezse bellek içi (yalnız geliştirme).
let persistence: Persistence | undefined
if (env.DATABASE_URL) {
  const sql = postgres(env.DATABASE_URL, { max: 10, onnotice: () => {} })
  await migrate(sql)
  persistence = pgPersistence(sql)
  const n = await persistence.failInterrupted()
  if (n) console.warn(`${n} yarım kalan iş başarısız olarak işaretlendi (sunucu yeniden başladı).`)
} else {
  console.warn('DATABASE_URL yok: işler bellekte tutuluyor, yeniden başlatmada kaybolur.')
}

const { app } = createApp({
  ...(persistence ? { persistence } : {}),
  registry,
  model: gatewayClient({ baseUrl: env.GATEWAY_URL ?? 'http://127.0.0.1:4400/v1', apiKey: gatewayKey }),
  sandbox: dockerSandbox({ image: env.SANDBOX_IMAGE ?? 'python:3.12-alpine', timeoutMs: 60_000 }),
  jobsDir: env.JOBS_DIR ?? here('../../../.data/jobs'),
  allowedOrigins: (env.ALLOWED_ORIGINS ?? 'http://localhost:3000').split(','),
  budgetUsd: Number(env.JOB_BUDGET_USD ?? 1),
})

const port = Number(env.PORT ?? 8787)
serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, () => {
  console.log(`Setüstü Studio sunucusu http://127.0.0.1:${port} (${registry.list().length} skill)`)
})
