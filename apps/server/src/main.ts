// Sunucuyu başlatır. Yapılandırma ortam değişkenlerinden; sır değerleri koda yazılmaz.
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { loadRegistry } from '@setustu/skills'
import { dockerSandbox, gatewayClient } from '@setustu/agent'
import { createApp } from './app.ts'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))
const env = process.env

const gatewayKey = env.GATEWAY_KEY
if (!gatewayKey) {
  console.error('GATEWAY_KEY tanımlı değil (LiteLLM sanal anahtarı). Sunucu iş çalıştıramaz.')
  process.exit(2)
}

const registry = await loadRegistry(env.SKILLS_ROOT ?? here('../../../../'))
const { app } = createApp({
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
