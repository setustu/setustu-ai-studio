// Sunucuyu başlatır. Yapılandırma ortam değişkenlerinden; sır değerleri koda yazılmaz.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { loadRegistry, loadSpecialists } from '@setustu/skills'
import { dockerSandbox, socketSandbox } from '@setustu/agent'
import postgres from 'postgres'
import { createApp } from './app.ts'
import { migrate, pgPersistence, type Persistence } from './persistence.ts'
import { filePersistence } from './file-persistence.ts'
import { SettingsStore, settingsModel } from './settings.ts'
import { MessengerStore } from './messenger/store.ts'
import { NotifyStore } from './messenger/notify.ts'
import { ProjectStore } from './projects.ts'
import { ScheduleStore } from './schedules.ts'
import { BlogStore } from './blog/store.ts'
import { NewsStore } from './news/store.ts'
import { SocialStore } from './social/store.ts'
import { FeedbackStore } from './bilge.ts'
import { CompanyStore } from './company.ts'
import { InboxStore } from './inbox/store.ts'
import { MemoryStore } from './memory.ts'
import { backfill, SearchIndex } from './recall.ts'
import { RemoteBrowsers } from './browser.ts'
import { egressProxy } from './egress-proxy.ts'
import { DesktopBrowsers } from './desktop.ts'
import { staticFiles } from './static.ts'
import { AuthStore, type AuthOptions } from './auth.ts'
import { Accounts } from './accounts.ts'
import { LocalWorkspaces } from './workspaces.ts'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))
const env = process.env

// Ayarlar .env ile başlar; arayüzden değiştirilenler ayar dosyasına (git dışı, yalnız sahibi okur) yazılır.
const settingsFile = env.SETTINGS_FILE ?? here('../../../.data/settings.json')
const settings = await SettingsStore.load({
  gatewayUrl: env.GATEWAY_URL ?? 'http://127.0.0.1:8317/v1',
  gatewayKey: env.GATEWAY_KEY ?? '',
  // Varsayılanlar gömülü ağ geçidinin Claude adları; Ayarlar > Model katmanları'ndan değiştirilebilir.
  models: { e: env.MODEL_TIER_E ?? 'claude-haiku', d: env.MODEL_TIER_D ?? 'claude-sonnet', g: env.MODEL_TIER_G ?? 'claude-opus' },
  budgetUsd: Number(env.JOB_BUDGET_USD ?? 1),
  ...(env.JOB_TOKEN_BUDGET ? { tokenBudget: Number(env.JOB_TOKEN_BUDGET) } : {}),
  maxSteps: Number(env.JOB_MAX_STEPS ?? 30),
}, settingsFile)
if (!settings.get().gatewayKey) {
  console.warn('Ağ geçidi anahtarı yok: işler çalışmaz. Arayüzde Ayarlar > Model bağlantısı ya da apps/server/.env içindeki GATEWAY_KEY.')
}

const skillsRoot = env.SKILLS_ROOT ?? here('../../../../')
const [registry, specialists] = await Promise.all([loadRegistry(skillsRoot), loadSpecialists(skillsRoot)])

// DATABASE_URL verilirse işler Postgres'te kalıcı; verilmezse bellek içi (yalnız geliştirme).
let persistence: Persistence | undefined
if (env.DATABASE_URL) {
  const sql = postgres(env.DATABASE_URL, { max: 10, onnotice: () => {} })
  await migrate(sql)
  persistence = pgPersistence(sql)
  const n = await persistence.failInterrupted()
  if (n) console.warn(`${n} yarım kalan iş başarısız olarak işaretlendi (sunucu yeniden başladı).`)
} else {
  // Veritabanı yoksa işler dosyada kalıcı: sunucu yeniden başlasa da konuşmalar kaybolmaz.
  const dir = env.STATE_DIR ?? here('../../../.data/state')
  persistence = await filePersistence(dir)
  const n = await persistence.failInterrupted()
  console.log(`İşler dosyada tutuluyor: ${dir}${n ? ` (${n} yarım kalan iş başarısız işaretlendi)` : ''}`)
}

const bilgeFeedback = await FeedbackStore.load(env.BILGE_FEEDBACK_FILE ?? here('../../../.data/bilge-feedback.jsonl'))
const memoryFile = env.MEMORY_FILE ?? here('../../../.data/memory.json')
const memory = await MemoryStore.load(memoryFile)
const company = await CompanyStore.load(join(dirname(memoryFile), 'company.json'))
const search = SearchIndex.open(env.SEARCH_DB ?? here('../../../.data/search.db'))
if (persistence) void backfill(search, persistence).then((n) => { if (n) console.log(`Arama dizinine ${n} eski iş eklendi`) }).catch((e) => console.error('Arama dizini:', e))
const projects = await ProjectStore.load(env.PROJECTS_FILE ?? here('../../../.data/projects.json'))
const schedules = await ScheduleStore.load(env.SCHEDULES_FILE ?? here('../../../.data/schedules.json'))

const news = await NewsStore.load(env.NEWS_FILE ?? here('../../../.data/news.json'))
const blog = await BlogStore.load(env.BLOG_FILE ?? here('../../../.data/blog.json'))
const social = await SocialStore.load(env.SOCIAL_FILE ?? here('../../../.data/social.json'))
await social.adopt(schedules)

// Canlı tarayıcı: Chromium ilk kullanımda başlar (Playwright önbelleğindeki sürüm). BROWSER=off kapatır.
// BROWSER_WS verilirse ayrı konteynerdeki Chromium'a bağlanır; onun internete tek çıkışı BROWSER_EGRESS_HOST'ta dinleyen vekildir.
const ws = env.BROWSER_WS
const browsers = env.BROWSER === 'off' ? undefined : new RemoteBrowsers(ws
  ? { launch: async () => (await import('playwright-core')).chromium.connect(ws, { timeout: 15_000 }) }
  : {})
if (env.BROWSER_EGRESS_HOST) {
  egressProxy()
    .on('error', (e) => console.error('Tarayıcı çıkışı açılamadı:', e.message))
    .listen(3128, env.BROWSER_EGRESS_HOST)
}
const desktop = new DesktopBrowsers()
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => { void Promise.all([browsers?.shutdown(), desktop.shutdown()]).finally(() => process.exit(0)) })

// Sıkıştırma eşikleri (tahmini token); deneme ve ince ayar için ortamdan değiştirilebilir.
const num = (v: string | undefined) => (v && Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : undefined)
const compactMax = num(env.COMPACT_MAX_TOKENS)
const compactKeep = num(env.COMPACT_KEEP_TOKENS)

// Yayın ortamı (PUBLIC_URL verilmiş): giriş zorunlu. AUTH=off yalnız bilerek kapatmak için.
const publicUrl = env.PUBLIC_URL?.replace(/\/$/, '')
// Mesajlaşmanın ayrı adresi (isteğe bağlı); aynı sunucuya yönlenir.
const messengerUrl = env.MESSENGER_URL?.replace(/\/$/, '')
const authOn = env.AUTH ? env.AUTH !== 'off' : !!publicUrl
let auth: AuthOptions | undefined
if (authOn) {
  const store = await AuthStore.load(env.AUTH_FILE ?? here('../../../.data/auth.json'))
  if (!store.hasUsers()) console.warn('Giriş açık ama kullanıcı yok: sunucuda `node create-user.mjs <e-posta>` ile bir kullanıcı aç.')
  // "SETPROJECT ile giriş": üçü de verilmişse açılır (Studio ADR 0005). Parolayla giriş yedek olarak kalır.
  const sp = env.SETPROJECT_URL && env.SETPROJECT_CLIENT_ID && env.SETPROJECT_CLIENT_SECRET
    ? { url: env.SETPROJECT_URL.replace(/\/$/, ''), clientId: env.SETPROJECT_CLIENT_ID, clientSecret: env.SETPROJECT_CLIENT_SECRET }
    : undefined
  auth = { store, ...(publicUrl ? { publicUrl } : {}), ...(messengerUrl ? { messengerUrl } : {}), ...(sp ? { setproject: sp } : {}) }
} else if (publicUrl) {
  console.warn('UYARI: AUTH=off; Studio girişsiz yayında.')
}

// Hesap bağlama, sunucunun CLI oturumlarını değiştirir: yalnız giriş açıkken ya da yalnız bu makineden erişilebilirken açılır.
const loopback = ['127.0.0.1', 'localhost', '::1'].includes(env.HOST ?? '127.0.0.1')
const accounts = env.ACCOUNTS !== 'off' && (auth || loopback) ? new Accounts() : undefined

// Ayar dosyasının yanında durur; yayında veri biriminin içindedir ve gece yedeğine girer.
const messengerDir = env.MESSENGER_DIR ?? join(dirname(settingsFile), 'messenger')
const { app, scheduler, newsRunner, blogRunner, watcher, messengerTick, inboxTick } = createApp({
  watchFile: join(dirname(settingsFile), 'gozcu.json'),
  ...(accounts ? { accounts } : {}),
  workspaces: new LocalWorkspaces(),
  ...(auth ? { auth } : {}),
  ...(compactMax ? { compact: { maxTokens: compactMax, keepTokens: compactKeep ?? Math.floor(compactMax / 4), keepToolOutputs: 6, clipChars: 2_000 } } : {}),
  messenger: await MessengerStore.load(messengerDir),
  company,
  inbox: await InboxStore.load(join(dirname(settingsFile), 'posta.json')),
  notify: await NotifyStore.load(join(messengerDir, 'bildirim.json')),
  ...(messengerUrl ? { messengerUrl } : {}),
  projects,
  schedules,
  news,
  blog,
  ...(publicUrl ? { publicUrl } : {}),
  social,
  memory,
  search,
  bilge: { feedback: bilgeFeedback, ...(env.BILGE_MODEL ? { model: env.BILGE_MODEL } : {}) },
  ...(browsers ? { browsers } : {}),
  desktop,
  ...(persistence ? { persistence } : {}),
  registry,
  specialists,
  model: settingsModel(settings),
  settings,
  sandbox: env.SANDBOX_SOCKET
    ? socketSandbox({ path: env.SANDBOX_SOCKET, timeoutMs: 60_000 })
    : dockerSandbox({ image: env.SANDBOX_IMAGE ?? 'python:3.12-alpine', timeoutMs: 60_000 }),
  jobsDir: env.JOBS_DIR ?? here('../../../.data/jobs'),
  ...(env.BACKUP_STATUS_FILE ? { backupStatusFile: env.BACKUP_STATUS_FILE } : {}),
  allowedOrigins: (env.ALLOWED_ORIGINS ?? publicUrl ?? 'http://localhost:3000').split(','),
})

// Paketlenmiş masaüstü sürümü: arayüz dosyaları da bu sunucudan, aynı kökenden gelir.
// Masaüstü uygulamasının güncelleme dosyaları (latest.yml, kurulum paketleri): girişsiz, yalnız okunur.
if (env.UPDATES_DIR) {
  const updates = staticFiles(env.UPDATES_DIR)
  app.get('/guncelleme/*', async (c, next) => (await updates(c.req.path.slice('/guncelleme'.length) || '/', c.req.header('range'))) ?? next())
}
if (env.STATIC_DIR) {
  const files = staticFiles(env.STATIC_DIR)
  app.get('*', async (c, next) => {
    if (c.req.path.startsWith('/api/')) return next()
    return (await files(c.req.path)) ?? next()
  })
}

const port = Number(env.PORT ?? 8787)
// Konteynerde 0.0.0.0 (yalnız iç Docker ağına açık, dışarıya kapı yayımlanmaz); başka her yerde yerel.
const host = env.HOST ?? '127.0.0.1'
serve({ fetch: app.fetch, hostname: host, port }, () => {
  console.log(`Setüstü AI Studio sunucusu http://${host}:${port} (${registry.list().length} skill, ${specialists.length} uzman)`)
})

// Zamanlanmış görevler: vadesi gelenler en çok 20 saniye gecikmeyle başlar.
const tick = () => {
  void scheduler.tick().catch((e) => console.error('Zamanlayıcı:', e))
  void newsRunner.tick().catch((e) => console.error('Haber akışı:', e))
  void blogRunner.tick().catch((e) => console.error('Blog akışı:', e))
  void watcher.tick().catch((e) => console.error('Gözcü:', e))
  void inboxTick().catch((e) => console.error('Posta kutuları:', e))
  void messengerTick().catch((e) => console.error('Mesajlaşma:', e))
}
await watcher.load()
tick()
setInterval(tick, 20_000).unref()
