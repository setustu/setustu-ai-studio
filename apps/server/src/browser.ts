// Canlı tarayıcı: sunucuda Chromium çalışır, ekran kareleri panele akar, fare ve klavye geri gelir.
// Her panel oturumu kendi tarayıcı bağlamını (çerez, depolama) alır. Ajanla aynı ağ kuralı geçerlidir:
// yerel ve özel ağdaki adreslere giden her istek (alt kaynaklar dahil) engellenir.
import { checkUrl } from '@setustu/agent'
import type { BrowserAction, BrowserState } from '@setustu/shared'
import type { Browser, BrowserContext, CDPSession, Page } from 'playwright-core'

export type BrowserEvent =
  | { type: 'frame'; data: string; width: number; height: number }
  | { type: 'state'; state: BrowserState }
  | { type: 'cursor'; cursor: string }

interface Session {
  context: BrowserContext
  page: Page
  cdp: CDPSession
  listeners: Set<(e: BrowserEvent) => void>
  frame?: Extract<BrowserEvent, { type: 'frame' }>
  state: BrowserState
  idle?: ReturnType<typeof setTimeout> | undefined
  /** Ekran yoğunluğu (Retina'da 2): kareler bu katla üretilir. */
  dpr: number
  /** Keskin kare yakalama sürüyor mu / ardından bir tane daha gerekiyor mu. */
  capturing: boolean
  /** Süren yakalama; ölçü değişikliği bunun bitmesini bekler. */
  captureRun?: Promise<void> | undefined
  resizing: boolean
  /** Ekran akışı açık mı: yalnız izleyen varken akar (işlemci yükü). */
  casting: boolean
  /** Akıştan gelen son kare; aynısı yeniden gelirse sayfa değişmemiştir. */
  lastCast: string
  /** Son kullanıcı girdisi (ms): etkileşimde akış hızlanır. */
  inputAt: number
  /** Keskin kare, ekran akışı durulunca alınır. */
  sharpTimer?: ReturnType<typeof setTimeout> | undefined
  /** Fare imleci: imlecin üstündeki öğeye göre (el, yazı imleci…). */
  cursor: string
  cursorAt?: { x: number; y: number } | undefined
  cursorBusy: boolean
  /** Mobil cihaz öykünmesi açık mı; masaüstü kimliğine dönmek için ilk kimlik saklanır. */
  mobile: boolean
  desktopUA: string
  pending: boolean
  closed: boolean
}

export interface BrowserOptions {
  /** Chromium'u başlatır; testlerde değiştirilir. */
  launch?: () => Promise<Browser>
  /** Dinleyicisi kalmayan oturum bu kadar sonra kapanır. */
  idleMs?: number
  maxSessions?: number
}

const HOME = 'about:blank'
type Size = { w: number; h: number; dpr: number }
/** Sayfada çalışır (sunucuda DOM tipleri yok, metin olarak): noktadaki öğenin imleci.
 * Bağlantı ve düğmede el, yazı alanında yazı imleci; aynı kaynaklı iframe içine iner. */
const PAGE_CURSOR = `([x, y]) => {
  let el = document.elementFromPoint(x, y)
  while (el && el.tagName === 'IFRAME') {
    let doc = null
    try { doc = el.contentDocument } catch { doc = null }
    if (!doc) break
    const r = el.getBoundingClientRect()
    const inner = doc.elementFromPoint(x - r.left, y - r.top)
    if (!inner) break
    x -= r.left; y -= r.top; el = inner
  }
  if (!el) return 'default'
  const c = getComputedStyle(el).cursor
  if (c && c !== 'auto') return c
  for (let e = el; e; e = e.parentElement) {
    if (e.matches('a[href], button, [role="button"], [role="link"], summary, select, label[for]')) return 'pointer'
    if (e.matches('textarea, [contenteditable=""], [contenteditable="true"], input:not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]):not([type="range"])')) return 'text'
  }
  return 'default'
}`
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/160.0.0.0 Mobile Safari/537.36'

export class RemoteBrowsers {
  private browser?: Promise<Browser> | undefined
  private readonly sessions = new Map<string, Promise<Session>>()
  private readonly allowed = new Map<string, { ok: boolean; at: number }>()
  private readonly o: Required<BrowserOptions>

  constructor(o: BrowserOptions = {}) {
    this.o = {
      launch: o.launch ?? (async () => (await import('playwright-core')).chromium.launch({ headless: true })),
      idleMs: o.idleMs ?? 120_000,
      maxSessions: o.maxSessions ?? 6,
    }
  }

  /** Ajanın kullandığı sayfa: oturum yoksa açılır. Panel aynı oturumu izler. */
  async agentPage(id: string): Promise<Page> {
    const s = await this.session(id, { w: 1280, h: 800, dpr: 2 })
    // İzleyen yoksa oturum boşta sayılır; her kullanım süreyi yeniler.
    if (!s.listeners.size) {
      clearTimeout(s.idle)
      s.idle = setTimeout(() => void this.close(id), this.o.idleMs * 5)
      s.idle.unref?.()
    }
    return s.page
  }

  /** Oturuma abone olur; yoksa açar. Son kare ve durum hemen gönderilir. */
  async attach(id: string, size: Size, on: (e: BrowserEvent) => void): Promise<() => void> {
    const s = await this.session(id, size)
    if (s.idle) { clearTimeout(s.idle); s.idle = undefined }
    s.listeners.add(on)
    on({ type: 'state', state: s.state })
    if (s.frame) on(s.frame)
    if (!s.casting && !s.resizing) await this.startScreencast(s)
    if (s.dpr > 1) void this.capture(s)
    return () => {
      s.listeners.delete(on)
      if (!s.listeners.size) { void this.stopScreencast(s); s.idle = setTimeout(() => void this.close(id), this.o.idleMs); s.idle.unref?.() }
    }
  }

  async act(id: string, a: BrowserAction): Promise<void> {
    const p = this.sessions.get(id)
    if (!p) throw new Error('Tarayıcı oturumu yok')
    const s = await p
    const { page } = s
    const mods = 'mods' in a ? a.mods : []
    if (a.type !== 'resize') s.inputAt = Date.now()
    switch (a.type) {
      case 'navigate': {
        const url = normalize(a.url)
        try { await checkUrl(url) } catch (e) { this.update(s, { error: (e as Error).message }); return }
        this.update(s, { error: null, url })
        await page.goto(url, { waitUntil: 'commit', timeout: 30_000 }).catch((e: Error) => this.navError(s, e))
        return
      }
      case 'back': await page.goBack({ waitUntil: 'commit' }).catch(() => {}); return
      case 'forward': await page.goForward({ waitUntil: 'commit' }).catch(() => {}); return
      case 'reload': this.update(s, { error: null }); await page.reload({ waitUntil: 'commit' }).catch((e: Error) => this.navError(s, e)); return
      case 'stop': await s.cdp.send('Page.stopLoading').catch(() => {}); return
      case 'move': await page.mouse.move(a.x, a.y); this.probeCursor(s, a.x, a.y); return
      case 'down':
      case 'up': {
        for (const m of mods) await page.keyboard.down(m)
        await page.mouse.move(a.x, a.y)
        await (a.type === 'down' ? page.mouse.down({ button: a.button, clickCount: a.clickCount }) : page.mouse.up({ button: a.button, clickCount: a.clickCount }))
        for (const m of mods) await page.keyboard.up(m)
        return
      }
      case 'wheel': await page.mouse.move(a.x, a.y); await page.mouse.wheel(a.dx, a.dy); return
      case 'key': await page.keyboard.press([...mods, a.key].join('+')).catch(() => {}); return
      case 'text': await page.keyboard.insertText(a.text); return
      case 'resize': await this.resize(s, a.w, a.h, a.mobile); return
    }
  }

  async close(id: string): Promise<void> {
    const p = this.sessions.get(id)
    if (!p) return
    this.sessions.delete(id)
    const s = await p.catch(() => undefined)
    if (!s) return
    s.closed = true
    clearTimeout(s.idle)
    clearTimeout(s.sharpTimer)
    await s.context.close().catch(() => {})
  }

  async shutdown(): Promise<void> {
    await Promise.all([...this.sessions.keys()].map((id) => this.close(id)))
    const b = await this.browser?.catch(() => undefined)
    await b?.close().catch(() => {})
  }

  private session(id: string, size: Size): Promise<Session> {
    const existing = this.sessions.get(id)
    if (existing) return existing
    if (this.sessions.size >= this.o.maxSessions) void this.evict()
    const p = this.open(size)
    this.sessions.set(id, p)
    p.catch(() => this.sessions.delete(id))
    return p
  }

  /** Yer açmak için en eski izlenmeyen oturumu, yoksa en eskisini kapatır. */
  private async evict() {
    let victim: string | undefined
    for (const [id, p] of this.sessions) {
      const s = await p.catch(() => undefined)
      if (!s || !s.listeners.size) { victim = id; break }
    }
    victim ??= this.sessions.keys().next().value
    if (victim) await this.close(victim)
  }

  private async getBrowser(): Promise<Browser> {
    this.browser ??= this.o.launch().then((b) => {
      b.on('disconnected', () => { this.browser = undefined; this.sessions.clear() })
      return b
    })
    // Başlatılamadıysa hata saklanmaz; sonraki istek yeniden dener.
    this.browser.catch(() => { this.browser = undefined })
    return this.browser
  }

  private async open(size: Size): Promise<Session> {
    const browser = await this.getBrowser()
    const context = await browser.newContext({
      viewport: { width: size.w, height: size.h },
      deviceScaleFactor: size.dpr,
      acceptDownloads: false,
      // Sürekli dönen animasyonlar işlemciyi boşuna yorar; siteler bu tercihe uyup sadeleşir.
      reducedMotion: 'reduce',
      locale: 'tr-TR',
      timezoneId: 'Europe/Istanbul',
    })
    await context.route('**/*', async (route) => {
      const url = route.request().url()
      if (await this.isAllowed(url)) await route.continue().catch(() => {})
      else await route.abort('blockedbyclient').catch(() => {})
    })
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    const s: Session = {
      context, page, cdp, listeners: new Set(), closed: false, dpr: size.dpr, capturing: false, resizing: false, casting: false, lastCast: '', inputAt: 0, pending: false, cursor: 'default', cursorBusy: false, mobile: false, desktopUA: await page.evaluate(() => navigator.userAgent).catch(() => ''),
      state: { url: HOME, title: '', loading: false, canGoBack: false, canGoForward: false, error: null, width: size.w, height: size.h },
    }
    // Yeni pencere açan bağlantılar aynı sekmede açılır.
    context.on('page', (p) => {
      if (p === page) return
      const target = p.url()
      void p.close().catch(() => {})
      if (target && target !== HOME) void this.act2(s, target)
    })
    // Yükleniyor durumu Chromium'un kendi olaylarından gelir (tarayıcıların çubuğu gibi). Adres yalnız sayfa
    // içinde değişince (#bölüm, pushState) framenavigated da gelir ama yükleme olmaz; çubuk takılı kalırdı.
    await cdp.send('Page.enable').catch(() => {})
    const tree = await cdp.send('Page.getFrameTree').catch(() => null)
    const mainId = tree?.frameTree.frame.id
    cdp.on('Page.frameStartedLoading', (e) => { if (e.frameId === mainId) this.update(s, { loading: true, error: null }) })
    cdp.on('Page.frameStoppedLoading', (e) => { if (e.frameId === mainId) void this.refresh(s, { loading: false }) })
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) void this.refresh(s, {}) })
    page.on('domcontentloaded', () => void this.refresh(s, {}))
    // Başsız Chromium'un ekran akışı kareleri her zaman 1x üretir; Retina'da biraz yumuşak görünür.
    // Hareket sırasında bu hızlı kareler hemen gönderilir; akış durulunca ekran yoğunluğunda
    // keskin bir kare alınır. Böylece kaydırma akıcı, duran sayfa net olur.
    cdp.on('Page.screencastFrame', (f) => {
      // Sonraki kare onaydan sonra gelir: onayı bekletmek kare hızını sınırlar. Kullanıcı etkileşirken bekletilmez.
      const ack = () => { cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}) }
      if (Date.now() - s.inputAt < 1500) ack()
      else setTimeout(ack, 150).unref?.()
      // Ölçü değişirken eski boyutta kare gelebilir; panelde sıkışık görünürdü.
      const { deviceWidth: w, deviceHeight: h } = f.metadata
      if (s.resizing || (h && Math.abs(w / h - s.state.width / s.state.height) > 0.02)) return
      // Keskin kare almak da akışı tetikler: değişmeyen kare yok sayılmazsa ikisi birbirini sonsuza dek çağırır.
      if (f.data === s.lastCast) return
      s.lastCast = f.data
      this.emitFrame(s, f.data)
      if (s.dpr === 1) return
      clearTimeout(s.sharpTimer)
      s.sharpTimer = setTimeout(() => void this.capture(s), 180)
    })
    return s
  }

  private async act2(s: Session, url: string) {
    try { await checkUrl(url) } catch (e) { this.update(s, { error: (e as Error).message }); return }
    await s.page.goto(url, { waitUntil: 'commit' }).catch((e: Error) => this.navError(s, e))
  }

  private async startScreencast(s: Session) {
    s.casting = true
    s.lastCast = ''
    await s.cdp.send('Page.startScreencast', { format: 'jpeg', quality: 75, maxWidth: s.state.width, maxHeight: s.state.height }).catch(() => {})
  }

  private async stopScreencast(s: Session) {
    s.casting = false
    clearTimeout(s.sharpTimer)
    await s.cdp.send('Page.stopScreencast').catch(() => {})
  }

  private capture(s: Session): Promise<void> {
    if (s.capturing || s.resizing) { s.pending = true; return Promise.resolve() }
    s.capturing = true
    return (s.captureRun = this.captureLoop(s))
  }

  private async captureLoop(s: Session) {
    try {
      do {
        s.pending = false
        if (s.closed || s.resizing || !s.listeners.size) break
        // Playwright'ın kendi ekran görüntüsü bağlamın yoğunluğunu (deviceScaleFactor) kullanır;
        // ayrı CDP oturumundan alınan görüntü görünüm alanı değişikliğini izlemiyor.
        const shot = await s.page.screenshot({ type: 'jpeg', quality: 82, scale: 'device', animations: 'allow', caret: 'initial', timeout: 3000 })
          .then((b) => b.toString('base64')).catch(() => null)
        if (shot) this.emitFrame(s, shot)
      } while (s.pending)
    } finally {
      s.capturing = false
    }
  }

  /** İmlecin altındaki öğenin imlecini bulur; değişince izleyicilere bildirir. Son konum kazanır. */
  private probeCursor(s: Session, x: number, y: number) {
    s.cursorAt = { x, y }
    if (s.cursorBusy) return
    s.cursorBusy = true
    void (async () => {
      try {
        while (s.cursorAt && !s.closed) {
          const at = s.cursorAt
          s.cursorAt = undefined
          const c = await s.page.evaluate<string>(`(${PAGE_CURSOR})([${at.x}, ${at.y}])`).catch(() => null)
          if (c && c !== s.cursor) {
            s.cursor = c
            for (const l of s.listeners) l({ type: 'cursor', cursor: c })
          }
        }
      } finally {
        s.cursorBusy = false
      }
    })()
  }

  private emitFrame(s: Session, data: string) {
    const ev: BrowserEvent = { type: 'frame', data, width: s.state.width, height: s.state.height }
    s.frame = ev
    for (const l of s.listeners) l(ev)
  }

  private async resize(s: Session, w: number, h: number, mobile = false) {
    if (w === s.state.width && h === s.state.height && mobile === s.mobile) return
    // Yakalama sürerken ölçü değişirse akış eski boyutta takılı kalıyor: önce akış ve yakalama durur.
    s.resizing = true
    try {
      await this.stopScreencast(s)
      await s.captureRun
      await this.applySize(s, w, h, mobile)
    } finally {
      s.resizing = false
    }
    if (s.listeners.size) await this.startScreencast(s)
    // Durağan sayfada yeni ölçüde kare gelmez; yerleşim oturunca bir kare elle alınır.
    if (s.dpr > 1) setTimeout(() => void this.capture(s), 120)
  }

  private async applySize(s: Session, w: number, h: number, mobile: boolean) {
    if (mobile !== s.mobile) {
      // Mobil görünüm: dokunmatik, mobil tarayıcı kimliği; siteler mobil sürümünü sunar.
      s.mobile = mobile
      await s.cdp.send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 0 }).catch(() => {})
      await s.cdp.send('Network.setUserAgentOverride', { userAgent: mobile ? MOBILE_UA : s.desktopUA, acceptLanguage: 'tr-TR,tr;q=0.9' }).catch(() => {})
    }
    await s.page.setViewportSize({ width: w, height: h })
    this.update(s, { width: w, height: h })
  }

  private navError(s: Session, e: Error) {
    if (s.closed) return
    const m = e.message
    const msg = /ERR_BLOCKED_BY_CLIENT/.test(m) ? 'Yerel veya özel ağdaki adresler açılmaz'
      : /ERR_NAME_NOT_RESOLVED/.test(m) ? 'Alan adı bulunamadı'
      : /ERR_CONNECTION_REFUSED|ERR_CONNECTION_RESET|ERR_CONNECTION_CLOSED/.test(m) ? 'Siteye bağlanılamadı'
      : /ERR_ABORTED|frame was detached|interrupted by another navigation/i.test(m) ? null
      : /Timeout/i.test(m) ? 'Sayfa zamanında yanıt vermedi'
      : m.split('\n')[0] ?? 'Sayfa açılamadı'
    if (msg) this.update(s, { error: msg, loading: false })
  }

  private async refresh(s: Session, patch: Partial<BrowserState>) {
    if (s.closed) return
    const h = await s.cdp.send('Page.getNavigationHistory').catch(() => null)
    const title = await s.page.title().catch(() => s.state.title)
    this.update(s, {
      ...patch,
      url: s.page.url(),
      title,
      ...(h ? { canGoBack: h.currentIndex > 0, canGoForward: h.currentIndex < h.entries.length - 1 } : {}),
    })
  }

  private update(s: Session, patch: Partial<BrowserState>) {
    s.state = { ...s.state, ...patch }
    for (const l of s.listeners) l({ type: 'state', state: s.state })
  }

  /** Alt kaynaklar dahil her isteği ajanın ağ kuralıyla denetler; ana makine sonucu bir dakika saklanır. */
  private async isAllowed(raw: string): Promise<boolean> {
    let u: URL
    try { u = new URL(raw) } catch { return false }
    if (u.protocol === 'data:' || u.protocol === 'blob:' || raw === HOME) return true
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
    const key = u.host
    const hit = this.allowed.get(key)
    if (hit && Date.now() - hit.at < 60_000) return hit.ok
    const ok = await checkUrl(`${u.protocol}//${u.host}/`).then(() => true, () => false)
    this.allowed.set(key, { ok, at: Date.now() })
    return ok
  }
}

/** Adres çubuğuna yazılanı tam adrese çevirir: şema yoksa https eklenir. */
export function normalize(raw: string): string {
  const t = raw.trim()
  return /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`
}
