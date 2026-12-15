// Sunucuyu başlatır. Yapılandırma ortam değişkenlerinden; sır değerleri koda yazılmaz.
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { loadRegistry } from '@setustu/skills'
import { dockerSandbox } from '@setustu/agent'
import postgres from 'postgres'
import { createApp } from './app.ts'
import { migrate, pgPersistence, type Persistence } from './persistence.ts'
import { SettingsStore, settingsModel } from './settings.ts'
import { ProjectStore } from './projects.ts'
import { RemoteBrowsers } from './browser.ts'
import { DesktopBrowsers } from './desktop.ts'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))
const env = process.env

// Ayarlar .env ile başlar; arayüzden değiştirilenler ayar dosyasına (git dışı, yalnız sahibi okur) yazılır.
const settings = await SettingsStore.load({
  gatewayUrl: env.GATEWAY_URL ?? 'http://127.0.0.1:8317/v1',
  gatewayKey: env.GATEWAY_KEY ?? '',
  models: { e: env.MODEL_TIER_E ?? '', d: env.MODEL_TIER_D ?? '', g: env.MODEL_TIER_G ?? '' },
  budgetUsd: Number(env.JOB_BUDGET_USD ?? 1),
  maxSteps: Number(env.JOB_MAX_STEPS ?? 30),
}, env.SETTINGS_FILE ?? here('../../../.data/settings.json'))
if (!settings.get().gatewayKey) {
  console.warn('Ağ geçidi anahtarı yok: işler çalışmaz. Arayüzde Ayarlar > Model bağlantısı ya da apps/server/.env içindeki GATEWAY_KEY.')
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

const projects = await ProjectStore.load(env.PROJECTS_FILE ?? here('../../../.data/projects.json'))

// Canlı tarayıcı: Chromium ilk kullanımda başlar (Playwright önbelleğindeki sürüm). BROWSER=off kapatır.
const browsers = env.BROWSER === 'off' ? undefined : new RemoteBrowsers()
const desktop = new DesktopBrowsers()
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => { void Promise.all([browsers?.shutdown(), desktop.shutdown()]).finally(() => process.exit(0)) })

const { app } = createApp({
  projects,
  ...(browsers ? { browsers } : {}),
  desktop,
  ...(persistence ? { persistence } : {}),
  registry,
  model: settingsModel(settings),
  settings,
  sandbox: dockerSandbox({ image: env.SANDBOX_IMAGE ?? 'python:3.12-alpine', timeoutMs: 60_000 }),
  jobsDir: env.JOBS_DIR ?? here('../../../.data/jobs'),
  allowedOrigins: (env.ALLOWED_ORIGINS ?? 'http://localhost:3000').split(','),
})

const port = Number(env.PORT ?? 8787)
serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, () => {
  console.log(`Setüstü AI Studio sunucusu http://127.0.0.1:${port} (${registry.list().length} skill)`)
})
