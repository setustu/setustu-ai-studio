// Canlı tarayıcı: sunucuda Chromium çalışır, ekran kareleri panele akar, fare ve klavye geri gelir.
// Her panel oturumu kendi tarayıcı bağlamını (çerez, depolama) alır. Ajanla aynı ağ kuralı geçerlidir:
// yerel ve özel ağdaki adreslere giden her istek (alt kaynaklar dahil) engellenir.
import { checkUrl } from '@setustu/agent'
import type { BrowserAction, BrowserState } from '@setustu/shared'
import type { Browser, BrowserContext, CDPSession, Page } from 'playwright-core'

export type BrowserEvent =
  | { type: 'frame'; data: string; width: number; height: number }
  | { type: 'state'; state: BrowserState }

interface Session {
  context: BrowserContext
  page: Page
  cdp: CDPSession
  listeners: Set<(e: BrowserEvent) => void>
  frame?: Extract<BrowserEvent, { type: 'frame' }>
  state: BrowserState
  idle?: ReturnType<typeof setTimeout> | undefined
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

export class RemoteBrowsers {
  private browser?: Promise<Browser> | undefined
  private readonly sessions = new Map<string, Promise<Session>>()
  private readonly allowed = new Map<string, { ok: boolean; at: number }>()
  private readonly o: Required<BrowserOptions>

  constructor(o: BrowserOptions = {}) {
    this.o = {
      launch: o.launch ?? (async () => (await import('playwright-core')).chromium.launch({ headless: true })),
      idleMs: o.idleMs ?? 120_000,
      maxSessions: o.maxSessions ?? 4,
    }
  }

  /** Oturuma abone olur; yoksa açar. Son kare ve durum hemen gönderilir. */
  async attach(id: string, size: { w: number; h: number }, on: (e: BrowserEvent) => void): Promise<() => void> {
    const s = await this.session(id, size)
    if (s.idle) { clearTimeout(s.idle); s.idle = undefined }
    s.listeners.add(on)
    on({ type: 'state', state: s.state })
    if (s.frame) on(s.frame)
    return () => {
      s.listeners.delete(on)
      if (!s.listeners.size) s.idle = setTimeout(() => void this.close(id), this.o.idleMs)
    }
  }

  async act(id: string, a: BrowserAction): Promise<void> {
    const p = this.sessions.get(id)
    if (!p) throw new Error('Tarayıcı oturumu yok')
    const s = await p
    const { page } = s
    const mods = 'mods' in a ? a.mods : []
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
      case 'move': await page.mouse.move(a.x, a.y); return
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
      case 'resize': await this.resize(s, a.w, a.h); return
    }
  }

  async close(id: string): Promise<void> {
    const p = this.sessions.get(id)
    if (!p) return
    this.sessions.delete(id)
    const s = await p.catch(() => undefined)
    if (!s) return
    s.closed = true
    await s.context.close().catch(() => {})
  }

  async shutdown(): Promise<void> {
    await Promise.all([...this.sessions.keys()].map((id) => this.close(id)))
    const b = await this.browser?.catch(() => undefined)
    await b?.close().catch(() => {})
  }

  private session(id: string, size: { w: number; h: number }): Promise<Session> {
    const existing = this.sessions.get(id)
    if (existing) return existing
    if (this.sessions.size >= this.o.maxSessions) {
      // En eski oturumu kapat (paneli kapatılmış sekmeler).
      const oldest = this.sessions.keys().next().value
      if (oldest) void this.close(oldest)
    }
    const p = this.open(size)
    this.sessions.set(id, p)
    p.catch(() => this.sessions.delete(id))
    return p
  }

  private async getBrowser(): Promise<Browser> {
    this.browser ??= this.o.launch().then((b) => {
      b.on('disconnected', () => { this.browser = undefined; this.sessions.clear() })
      return b
    })
    return this.browser
  }

  private async open(size: { w: number; h: number }): Promise<Session> {
    const browser = await this.getBrowser()
    const context = await browser.newContext({
      viewport: { width: size.w, height: size.h },
      acceptDownloads: false,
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
      context, page, cdp, listeners: new Set(), closed: false,
      state: { url: HOME, title: '', loading: false, canGoBack: false, canGoForward: false, error: null, width: size.w, height: size.h },
    }
    // Yeni pencere açan bağlantılar aynı sekmede açılır.
    context.on('page', (p) => {
      if (p === page) return
      const target = p.url()
      void p.close().catch(() => {})
      if (target && target !== HOME) void this.act2(s, target)
    })
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) void this.refresh(s, { loading: true, error: null }) })
    page.on('domcontentloaded', () => void this.refresh(s, { loading: false }))
    page.on('load', () => void this.refresh(s, { loading: false }))
    cdp.on('Page.screencastFrame', (f) => {
      cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {})
      const ev: BrowserEvent = { type: 'frame', data: f.data, width: f.metadata.deviceWidth, height: f.metadata.deviceHeight }
      s.frame = ev
      for (const l of s.listeners) l(ev)
    })
    await this.startScreencast(s)
    return s
  }

  private async act2(s: Session, url: string) {
    try { await checkUrl(url) } catch (e) { this.update(s, { error: (e as Error).message }); return }
    await s.page.goto(url, { waitUntil: 'commit' }).catch((e: Error) => this.navError(s, e))
  }

  private async startScreencast(s: Session) {
    await s.cdp.send('Page.startScreencast', { format: 'jpeg', quality: 72, maxWidth: s.state.width, maxHeight: s.state.height }).catch(() => {})
  }

  private async resize(s: Session, w: number, h: number) {
    if (w === s.state.width && h === s.state.height) return
    await s.page.setViewportSize({ width: w, height: h })
    await s.cdp.send('Page.stopScreencast').catch(() => {})
    this.update(s, { width: w, height: h })
    await this.startScreencast(s)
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
