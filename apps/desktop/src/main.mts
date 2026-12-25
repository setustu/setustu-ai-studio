// Setüstü AI Studio masaüstü uygulaması. Web arayüzünü bir pencerede açar; panel tarayıcısı ekran akışı yerine
// pencereye gömülü gerçek bir tarayıcı görünümüdür (WebContentsView). Ajan aynı görünümü sunucu üzerinden
// CDP ile kullanır: uygulama, yalnız 127.0.0.1'de dinleyen hata ayıklama kapısını sunucuya bildirir.
import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeImage, session, shell, WebContentsView, type IpcMainInvokeEvent, type WebContents } from 'electron'
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { homedir, hostname } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import updaterPkg from 'electron-updater'
import { GatewayManager, type GatewayState } from './gateway-manager.ts'
import { UpdateController } from './updater.ts'
import { LocalBackups } from './local-backups.ts'
import { DOWNLOAD_URL, Ollama } from './ollama.ts'
import { Terminals, type SpawnPty } from './terminals.ts'
import { Upscayl } from './upscayl.ts'
import { WorkBridge, type AgentOutput } from './work-bridge.ts'
import { WorkspaceStore } from './workspaces.ts'
import { allowedScheme, device as parseDevice, normalize, privateHost, rect as parseRect, SID, type Device, type Rect } from './policy.ts'

// Paketlenmiş uygulama arayüzü ve API'yi Setüstü sunucusundan alır; geliştirmede yerel sunucular.
const DEFAULT_REMOTE = 'https://studio.esensogutma.com'
const STUDIO_URL = (process.env.STUDIO_URL ?? (app.isPackaged ? DEFAULT_REMOTE : 'http://localhost:3300')).replace(/\/$/, '')
const STUDIO_API = (process.env.STUDIO_API ?? (app.isPackaged ? STUDIO_URL : 'http://localhost:8788')).replace(/\/$/, '')
/** Uzak sunucu: yerel Gateway ve ajan tarayıcı kapısı kullanılmaz (sunucu bu makineye erişemez). */
const REMOTE = !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(new URL(STUDIO_URL).origin)
const PARTITION = 'persist:setustu-web'

// Ajanın kullanması için hata ayıklama kapısı; yalnız bu makineden erişilir. Hazır olmadan ayarlanmalı.
const CDP_PORT = 20_000 + Math.floor(Math.random() * 30_000)
if (!REMOTE) {
  app.commandLine.appendSwitch('remote-debugging-port', String(CDP_PORT))
  app.commandLine.appendSwitch('remote-debugging-address', '127.0.0.1')
}

interface BrowserState {
  url: string; title: string; loading: boolean; canGoBack: boolean; canGoForward: boolean
  error: string | null; width: number; height: number
}
interface View {
  sid: string
  view: WebContentsView
  state: BrowserState
  bounds: Rect | null
  device: Device | null
  targetId?: string
}

let win: BrowserWindow | null = null

// --- Setüstü AI Gateway: uygulamayla başlar, Ayarlar'dan yönetilir. Kod monorepo'daki packages/gateway.
const GATEWAY_DIR = process.env.SETUSTU_GATEWAY_DIR ?? fileURLToPath(new URL('../../../packages/gateway/', import.meta.url))
const GATEWAY_PORT = Number(process.env.SETUSTU_GATEWAY_PORT ?? 8317)
const LOGIN_SCRIPTS = { claude: 'claude-login.command', chatgpt: 'chatgpt-login.command' } as const
// İstemci model kimlikleri: claude-*, chatgpt, openai|ollama|lmstudio/<ad>.
const MODEL_ID = /^(claude-(opus|sonnet|haiku)|chatgpt|(openai|ollama|lmstudio)\/\S{1,200})$/
let gateway: GatewayManager | null = null

function gatewaySettingsFile() { return join(app.getPath('userData'), 'gateway.json') }
function readGatewaySettings(): { autostart: boolean } {
  try {
    const v = JSON.parse(readFileSync(gatewaySettingsFile(), 'utf8')) as { autostart?: unknown }
    return { autostart: v.autostart !== false }
  } catch { return { autostart: true } }
}

function createGatewayManager() {
  gateway = new GatewayManager({
    entry: join(GATEWAY_DIR, 'src', 'main.ts'),
    port: GATEWAY_PORT,
    spawn,
    readFile: (p) => readFileSync(p, 'utf8'),
    fetch: globalThis.fetch,
    env: process.env,
    home: homedir(),
    autostart: readGatewaySettings().autostart,
    saveAutostart: (on) => { try { writeFileSync(gatewaySettingsFile(), JSON.stringify({ autostart: on })) } catch {} },
    onChange: (st: GatewayState) => { if (win && !win.isDestroyed()) win.webContents.send('gateway:state', st) },
  })
  if (gateway.state().autostart) void gateway.start()
}
const views = new Map<string, View>()
let shown: string | null = null

function wc(v: View): WebContents { return v.view.webContents }

function emit(v: View) {
  if (win && !win.isDestroyed()) win.webContents.send('browser:state', v.sid, v.state)
}

function update(v: View, patch: Partial<BrowserState>) {
  const w = wc(v)
  v.state = {
    ...v.state,
    url: w.getURL() || 'about:blank',
    title: w.getTitle(),
    canGoBack: w.navigationHistory.canGoBack(),
    canGoForward: w.navigationHistory.canGoForward(),
    ...patch,
  }
  emit(v)
}

function navError(code: number, desc: string): string | null {
  if (code === -3) return null // ABORTED: kullanıcı durdurdu ya da yeni adrese geçildi
  if (code === -20 || desc.includes('BLOCKED_BY_CLIENT')) return 'Yerel veya özel ağdaki adresler açılmaz.'
  if (code === -105 || code === -137) return 'Adres bulunamadı. Yazımı kontrol edin.'
  if (code === -106) return 'İnternet bağlantısı yok.'
  if (code === -7 || code === -118) return 'Sayfa zamanında yanıt vermedi.'
  if (code <= -200 && code > -300) return 'Sitenin güvenlik sertifikası geçersiz.'
  return `Sayfa açılamadı (${desc}).`
}

/** Görünüm (yoksa oluşturur). Görünüm pencerede durur ama gösterilene kadar gizlidir. */
function ensure(sid: string): View {
  const existing = views.get(sid)
  if (existing) return existing
  if (!win) throw new Error('Pencere yok')
  const view = new WebContentsView({
    webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
  })
  view.setVisible(false)
  view.setBackgroundColor('#ffffff')
  win.contentView.addChildView(view)
  const v: View = {
    sid, view, bounds: null, device: null,
    state: { url: 'about:blank', title: '', loading: false, canGoBack: false, canGoForward: false, error: null, width: 0, height: 0 },
  }
  views.set(sid, v)
  const w = wc(v)
  // Yeni pencere açan bağlantılar aynı görünümde açılır.
  w.setWindowOpenHandler(({ url }) => {
    if (allowedScheme(url)) void w.loadURL(url).catch(() => {})
    return { action: 'deny' }
  })
  w.on('will-navigate', (e, url) => { if (!allowedScheme(url)) e.preventDefault() })
  w.on('did-start-loading', () => update(v, { loading: true, error: null }))
  w.on('did-stop-loading', () => update(v, { loading: false }))
  w.on('did-navigate', () => update(v, {}))
  w.on('did-navigate-in-page', () => update(v, {}))
  w.on('page-title-updated', () => update(v, {}))
  w.on('did-fail-load', (_e, code, desc, _url, isMain) => {
    if (!isMain) return
    const msg = navError(code, desc)
    if (msg) update(v, { error: msg, loading: false })
  })
  w.on('render-process-gone', () => update(v, { error: 'Sayfa çöktü. Yenileyin.', loading: false }))
  void w.loadURL('about:blank')
  void registerView(v)
  return v
}

function layout(v: View) {
  const b = v.bounds
  const visible = shown === v.sid && !!b && b.width > 0 && b.height > 0 && v.state.url !== 'about:blank'
  if (b) v.view.setBounds(b)
  v.view.setVisible(visible)
  const w = wc(v)
  if (v.device && b) {
    // Sabit ölçü: sayfa cihaz ölçüsünde yerleşir, görünüme sığacak şekilde ölçeklenir.
    const scale = Math.min(b.width / v.device.w, b.height / v.device.h)
    w.enableDeviceEmulation({
      screenPosition: v.device.mobile ? 'mobile' : 'desktop',
      screenSize: { width: v.device.w, height: v.device.h },
      viewPosition: { x: 0, y: 0 },
      viewSize: { width: v.device.w, height: v.device.h },
      deviceScaleFactor: 0,
      scale,
    })
    v.state = { ...v.state, width: v.device.w, height: v.device.h }
  } else {
    w.disableDeviceEmulation()
    if (b) v.state = { ...v.state, width: b.width, height: b.height }
  }
}

const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'

function setDevice(v: View, d: Device | null) {
  const wasMobile = !!v.device?.mobile
  v.device = d
  if (!!d?.mobile !== wasMobile) {
    const w = wc(v)
    w.setUserAgent(d?.mobile ? MOBILE_UA : app.userAgentFallback)
    if (w.getURL() !== 'about:blank') w.reload()
  }
  layout(v)
  emit(v)
}

// --- Panelden gelen istekler: yalnız ana pencerenin kendi sayfasından kabul edilir.
function trusted(e: IpcMainInvokeEvent): boolean {
  if (!win || e.sender !== win.webContents) return false
  try { return new URL(e.senderFrame?.url ?? '').origin === new URL(STUDIO_URL).origin } catch { return false }
}

function handle(channel: string, fn: (v: View, arg: unknown) => unknown) {
  ipcMain.handle(channel, (e, sid: unknown, arg: unknown) => {
    if (!trusted(e) || typeof sid !== 'string' || !SID.test(sid)) return null
    return fn(ensure(sid), arg)
  })
}

function gatewayIpc(channel: string, fn: (g: GatewayManager, arg: unknown) => unknown) {
  ipcMain.handle(channel, (e, arg: unknown) => (trusted(e) && gateway ? fn(gateway, arg) : null))
}

function registerGatewayIpc() {
  gatewayIpc('gateway:state', (g) => g.state())
  gatewayIpc('gateway:start', async (g) => { await g.start(); return g.state() })
  gatewayIpc('gateway:stop', async (g) => { await g.stop(); return g.state() })
  gatewayIpc('gateway:autostart', (g, on) => { g.setAutostart(on === true); return g.state() })
  gatewayIpc('gateway:apikey', (g, k) => g.setApiKey(typeof k === 'string' && k.length <= 500 ? k : null))
  // Anahtar arayüze gönderilmez; ana süreç panoya yazar.
  gatewayIpc('gateway:copy', (g, what) => {
    const st = g.state()
    if (what === 'url' && st.url) { clipboard.writeText(st.url); return true }
    const key = g.secret()
    if (what === 'key' && key) { clipboard.writeText(key); return true }
    return false
  })
  gatewayIpc('gateway:models', (g) => g.models())
  gatewayIpc('gateway:test', (g, model) => typeof model === 'string' && MODEL_ID.test(model) ? g.runTest(model) : { ok: false, message: 'Geçersiz model' })
  gatewayIpc('gateway:cancel', (g) => { g.cancelTest(); return true })
  gatewayIpc('gateway:login', async (_g, which) => {
    if (which !== 'claude' && which !== 'chatgpt') return false
    // .command dosyası Terminal'de ayrı oturum olarak açılır.
    return (await shell.openPath(join(GATEWAY_DIR, 'scripts', LOGIN_SCRIPTS[which]))) === ''
  })
}

// --- Yerel çalışma alanları ve terminal. Klasör listesi uygulama verisinde; ajan çağrıları sunucudan köprüyle gelir.
let store: WorkspaceStore | null = null
let bridge: WorkBridge | null = null
let terminals: Terminals | null = null
let ptyError: string | null = null
/** Bu kurulumun kalıcı kimliği: sunucu çağrıyı doğru bilgisayara yollar. */
function deviceId(): string {
  const f = join(app.getPath('userData'), 'device-id')
  try { const v = readFileSync(f, 'utf8').trim(); if (/^[\w-]{8,100}$/.test(v)) return v } catch { /* ilk açılış */ }
  const id = randomUUID()
  writeFileSync(f, id)
  return id
}
const sendWin = (channel: string, ...args: unknown[]) => { if (win && !win.isDestroyed()) win.webContents.send(channel, ...args) }

// --- Yerel modeller (Ollama): liste değişince köprü sunucuya yeniden bildirir.
let ollama: Ollama | null = null
let announcedModels = ''
function setupOllama() {
  ollama = new Ollama({
    onChange: (st) => {
      sendWin('models:state', st)
      const names = st.models.map((m) => m.name).join('\n')
      if (names !== announcedModels) { announcedModels = names; void bridge?.announce() }
    },
  })
  void ollama.refresh()
  setInterval(() => void ollama?.refresh(), 60_000)
  const on = (channel: string, fn: (a: unknown) => unknown) => ipcMain.handle(channel, (e, a: unknown) => (trusted(e) && ollama ? fn(a) : null))
  const name = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  on('models:state', () => ollama!.state())
  on('models:refresh', () => ollama!.refresh())
  // İndirme uzun sürer: hemen döner, ilerleme models:state olayıyla gelir.
  on('models:pull', (m) => { void ollama!.pull(name(m)).catch(() => {}); return ollama!.state() })
  on('models:cancel', (m) => { ollama!.cancel(name(m)); return true })
  on('models:remove', (m) => ollama!.remove(name(m)).catch((e: Error) => ({ ...ollama!.state(), message: e.message })))
  on('models:install', () => { void shell.openExternal(DOWNLOAD_URL); return true })
}

async function setupWorkspaces() {
  setupOllama()
  store = await new WorkspaceStore(join(app.getPath('userData'), 'workspaces.json')).load()
  // Upscayl uygulama açıkken kurulur ya da kaldırılırsa sunucuya yeniden bildirilir.
  const upscayl = new Upscayl()
  let hadUpscayl = upscayl.available()
  setInterval(() => { if (upscayl.available() !== hadUpscayl) { hadUpscayl = !hadUpscayl; void bridge?.announce() } }, 60_000)
  bridge = new WorkBridge({
    api: STUDIO_API,
    // Arayüzün oturum çereziyle (giriş yapılmış kullanıcı) sunucuya bağlanır.
    fetch: ((url: string, init?: RequestInit) => session.defaultSession.fetch(url, { ...init, credentials: 'include' })) as typeof fetch,
    store,
    device: deviceId(),
    deviceName: hostname().replace(/\.local$/, '').slice(0, 200),
    platform: process.platform,
    backupDir: (id) => join(app.getPath('userData'), 'yedekler', id),
    ...(ollama ? { ollama } : {}),
    upscayl,
    onAgentOutput: (o: AgentOutput) => sendWin('term:agent', o),
    onStatus: (st) => sendWin('ws:status', st),
    log: (m) => console.log(m),
  })
  bridge.start()
  try {
    const pty = createRequire(import.meta.url)('@lydell/node-pty') as { spawn: SpawnPty }
    terminals = new Terminals(pty.spawn, { data: (id, c) => sendWin('term:data', id, c), exit: (id, code) => sendWin('term:exit', id, code) })
  } catch (e) {
    ptyError = (e as Error).message
    console.error(`Terminal açılamıyor: ${ptyError}`)
  }
}

function registerWorkspaceIpc() {
  const on = (channel: string, fn: (arg: unknown, arg2: unknown, arg3: unknown) => unknown) =>
    ipcMain.handle(channel, (e, a: unknown, b: unknown, c: unknown) => (trusted(e) ? fn(a, b, c) : null))
  const str = (v: unknown, max = 200) => (typeof v === 'string' && v.length <= max ? v : '')
  on('ws:list', () => ({ workspaces: store?.list() ?? [], status: bridge?.status ?? 'offline' }))
  on('ws:add', async () => {
    if (!win || !store) return null
    const r = await dialog.showOpenDialog(win, { title: 'Çalışma klasörü seç', properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Çalışma alanı yap' })
    if (r.canceled || !r.filePaths[0]) return null
    const w = await store.add(r.filePaths[0])
    void bridge?.announce()
    return w
  })
  on('ws:remove', async (id) => { await store?.remove(str(id)); void bridge?.announce(); return true })
  on('ws:rename', async (id, name) => { await store?.rename(str(id), str(name)); void bridge?.announce(); return true })
  on('ws:reveal', (id) => { const w = store?.get(str(id)); if (w) void shell.openPath(w.path); return !!w })
  // Giriş yapıldıktan sonra arayüz köprüyü beklemeden yeniden bağlar.
  on('ws:reconnect', () => { bridge?.kick(); return true })

  on('term:available', () => ({ ok: !!terminals, error: ptyError }))
  on('term:list', () => terminals?.list() ?? [])
  on('term:create', (o) => {
    if (!terminals) return null
    const x = (o ?? {}) as { workspaceId?: unknown; cols?: unknown; rows?: unknown }
    const w = typeof x.workspaceId === 'string' ? store?.get(x.workspaceId) : undefined
    return terminals.create({
      ...(w ? { cwd: w.path, workspaceId: w.id, title: w.name } : {}),
      ...(typeof x.cols === 'number' ? { cols: x.cols } : {}),
      ...(typeof x.rows === 'number' ? { rows: x.rows } : {}),
    })
  })
  on('term:write', (id, data) => { if (typeof data === 'string') terminals?.write(str(id), data); return true })
  on('term:resize', (id, cols, rows) => { terminals?.resize(str(id), Number(cols), Number(rows)); return true })
  on('term:close', (id) => { terminals?.close(str(id)); return true })
}

// --- Yerel yedek: sunucunun şifreli gece yedeğini seçilen klasöre kaydeder (yalnız yönetici hesabıyla).
let localBackups: LocalBackups | null = null
async function setupLocalBackups() {
  localBackups = await new LocalBackups({
    api: STUDIO_API,
    fetch: ((url: string, init?: RequestInit) => session.defaultSession.fetch(url, { ...init, credentials: 'include' })) as typeof fetch,
    configFile: join(app.getPath('userData'), 'yerel-yedek.json'),
    defaultDir: join(app.getPath('documents'), 'Setüstü Studio Yedekleri'),
    onChange: (st) => sendWin('backup:state', st),
  }).load()
  localBackups.start()
  const ok = (e: IpcMainInvokeEvent) => trusted(e) && localBackups
  ipcMain.handle('backup:state', (e) => (ok(e) ? localBackups!.state() : null))
  ipcMain.handle('backup:run', (e) => (ok(e) ? localBackups!.run() : null))
  ipcMain.handle('backup:reveal', async (e) => {
    if (!ok(e)) return false
    const dir = localBackups!.state().dir
    await mkdir(dir, { recursive: true }).catch(() => {})
    return (await shell.openPath(dir)) === ''
  })
  ipcMain.handle('backup:choose', async (e) => {
    if (!ok(e) || !win) return null
    const r = await dialog.showOpenDialog(win, {
      title: 'Yedeklerin kaydedileceği klasör', defaultPath: localBackups!.state().dir,
      properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Bu klasörü kullan',
    })
    if (r.canceled || !r.filePaths[0]) return localBackups!.state()
    return localBackups!.setDir(r.filePaths[0])
  })
}

// --- Otomatik güncelleme: paketlenmiş sürümde Setüstü sunucusundaki /guncelleme/ adresinden.
let updates: UpdateController | null = null
function setupUpdates() {
  const { autoUpdater } = updaterPkg
  const feed = process.env.SETUSTU_UPDATE_URL
  if (feed) autoUpdater.setFeedURL({ provider: 'generic', url: feed })
  updates = new UpdateController({
    updater: autoUpdater,
    version: app.getVersion(),
    disabledReason: app.isPackaged || process.env.SETUSTU_UPDATE_DEV === '1' ? null : 'Geliştirme sürümünde otomatik güncelleme kapalı.',
    onChange: (st) => { if (win && !win.isDestroyed()) win.webContents.send('update:state', st) },
  })
  if (process.env.SETUSTU_UPDATE_DEV === '1') autoUpdater.forceDevUpdateConfig = true
  updates.start()
  const ok = (e: IpcMainInvokeEvent) => trusted(e) && updates
  ipcMain.handle('update:state', (e) => (ok(e) ? updates!.state() : null))
  ipcMain.handle('update:check', (e) => (ok(e) ? updates!.check() : null))
  ipcMain.handle('update:install', (e) => (ok(e) ? updates!.install() : false))
}

function registerIpc() {
  registerGatewayIpc()
  registerWorkspaceIpc()
  handle('browser:attach', (v) => {
    const prev = shown
    shown = v.sid
    if (prev && prev !== v.sid) { const p = views.get(prev); if (p) layout(p) }
    layout(v)
    return v.state
  })
  handle('browser:detach', (v) => {
    if (shown === v.sid) shown = null
    layout(v)
    return null
  })
  handle('browser:bounds', (v, arg) => {
    const r = parseRect(arg)
    if (!r) return null
    v.bounds = r
    layout(v)
    return null
  })
  handle('browser:device', (v, arg) => { setDevice(v, parseDevice(arg)); return null })
  handle('browser:act', async (v, arg) => {
    const a = (arg ?? {}) as { type?: string; url?: unknown }
    const w = wc(v)
    switch (a.type) {
      case 'navigate': {
        if (typeof a.url !== 'string' || a.url.length > 4000) return null
        const url = normalize(a.url)
        if (!allowedScheme(url)) { update(v, { error: 'Yalnız web adresleri açılır.' }); return null }
        update(v, { error: null })
        await w.loadURL(url).catch(() => {}) // hata did-fail-load ile gelir
        layout(v)
        return null
      }
      case 'back': w.navigationHistory.goBack(); return null
      case 'forward': w.navigationHistory.goForward(); return null
      case 'reload': update(v, { error: null }); w.reload(); return null
      case 'stop': w.stop(); return null
      default: return null
    }
  })
}

// --- Ajan bağlantısı: sunucu, hata ayıklama kapısından görünümlere bağlanır.
let registered = false

async function targetId(v: View): Promise<string | undefined> {
  if (v.targetId) return v.targetId
  const dbg = wc(v).debugger
  try {
    if (!dbg.isAttached()) dbg.attach('1.3')
    const info = await dbg.sendCommand('Target.getTargetInfo') as { targetInfo: { targetId: string } }
    v.targetId = info.targetInfo.targetId
  } catch {
    return undefined
  } finally {
    if (dbg.isAttached()) dbg.detach()
  }
  return v.targetId
}

async function post(path: string, body: unknown) {
  const r = await fetch(`${STUDIO_API}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error(`${path}: ${r.status}`)
}

async function registerView(v: View) {
  if (!registered) return
  const id = await targetId(v)
  if (id) await post('/api/desktop/views', { sid: v.sid, targetId: id }).catch(() => {})
}

/** Sunucuya bağlanır, kapıyı ve görünümleri bildirir, ajanın görünüm isteklerini dinler. Kopunca yeniden dener. */
async function connectServer() {
  for (;;) {
    try {
      await post('/api/desktop/register', { port: CDP_PORT })
      registered = true
      await Promise.all([...views.values()].map((v) => registerView(v)))
      const res = await fetch(`${STUDIO_API}/api/desktop/events`, { headers: { accept: 'text/event-stream' } })
      if (!res.ok || !res.body) throw new Error('olay akışı yok')
      const dec = new TextDecoder()
      let buf = ''
      for await (const chunk of res.body) {
        buf += dec.decode(chunk as Uint8Array, { stream: true })
        let i: number
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i)
          buf = buf.slice(i + 2)
          const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('')
          if (!data) continue
          const ev = JSON.parse(data) as { type: string; sid?: string }
          if (ev.type === 'ensure' && typeof ev.sid === 'string' && SID.test(ev.sid)) {
            const v = ensure(ev.sid)
            if (!v.bounds && win) {
              // Panelde hiç gösterilmemiş görünüm: ajan için makul bir masaüstü boyutu.
              v.bounds = { x: 0, y: 0, width: 1280, height: 800 }
              layout(v)
            }
            await registerView(v)
          }
        }
      }
    } catch {
      // sunucu kapalı ya da yeniden başlıyor
    }
    registered = false
    await new Promise((r) => setTimeout(r, 2000))
  }
}

// Uygulama ikonu (assets/icon.png, 1024 px). Paketlenmemiş geliştirme sürümünde Dock ikonu buradan ayarlanır.
const ICON = fileURLToPath(new URL('../assets/icon.png', import.meta.url))

function createWindow() {
  win = new BrowserWindow({
    icon: ICON,
    width: 1440, height: 900, minWidth: 960, minHeight: 600,
    title: 'Setüstü AI Studio',
    backgroundColor: '#0b0b0c',
    webPreferences: {
      preload: fileURLToPath(new URL('./preload.cjs', import.meta.url)),
      additionalArguments: [`--setustu-remote=${REMOTE ? 1 : 0}`],
      contextIsolation: true, sandbox: true, nodeIntegration: false,
    },
  })
  const origin = new URL(STUDIO_URL).origin
  // Arayüz penceresi yalnız Studio'da kalır; dış bağlantılar sistem tarayıcısında açılır.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (new URL(url).origin !== origin) { e.preventDefault(); if (/^https?:/i.test(url)) void shell.openExternal(url) }
  })
  // Pencere kapanınca Gateway de kapanır; pencere yeniden açılınca (Dock) otomatik başlatma açıksa yeniden başlar.
  win.on('closed', () => { win = null; views.clear(); shown = null; gateway?.kill() })
  if (gateway?.state().autostart) void gateway.start()
  // Sunucuya ulaşılamazsa boş hata sayfası yerine açıklama ve yeniden dene.
  win.webContents.on('did-fail-load', (_e, code, desc, url, main) => {
    if (!main || code === -3 || !win) return
    const html = `<!doctype html><meta charset="utf-8"><title>Setüstü AI Studio</title><body style="font:15px system-ui;background:#0b0b0c;color:#eee;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center;max-width:28rem"><h1 style="font-size:18px">Studio sunucusuna ulaşılamıyor</h1><p style="color:#aaa">${STUDIO_URL.replace(/[<>&"]/g, '')} adresine bağlanılamadı (${String(desc).replace(/[<>&"]/g, '')}). İnternet bağlantını kontrol edip yeniden dene.</p><p><a href="${STUDIO_URL}" style="color:#7cc4ff">Yeniden dene</a></p></div>`
    if (url.startsWith('data:')) return
    void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
  })
  void win.loadURL(STUDIO_URL)
}

function guardSession() {
  const s = session.fromPartition(PARTITION)
  // Yerel ve özel ağ adresleri engellenir (ajanın yönlendirilmesine karşı; web sürümüyle aynı kural).
  s.webRequest.onBeforeRequest((d, cb) => cb({ cancel: privateHost(d.url) }))
  s.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
  s.setPermissionCheckHandler(() => false)
  s.on('will-download', (e) => e.preventDefault())
}

app.whenReady().then(async () => {
  console.log(`Setüstü AI Studio masaüstü ${app.getVersion()}: arayüz ${STUDIO_URL}, sunucu ${STUDIO_API}${REMOTE ? ' (uzak)' : `, ajan kapısı 127.0.0.1:${CDP_PORT}`}`)
  app.setName('Setüstü AI Studio')
  if (process.platform === 'darwin') {
    const icon = nativeImage.createFromPath(ICON)
    if (!icon.isEmpty()) app.dock?.setIcon(icon)
  }
  guardSession()
  await setupWorkspaces()
  registerIpc()
  setupUpdates()
  await setupLocalBackups()
  createWindow()
  if (!REMOTE) {
    createGatewayManager()
    void connectServer()
  }
  app.on('activate', () => { if (!win) createWindow() })
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
// Uygulama kapanınca Gateway ve etkin alt süreci de kapanır (kapı boşalır).
app.on('before-quit', () => { gateway?.kill(); bridge?.stop(); terminals?.dispose() })
