// Masaüstü uygulamasının gömülü tarayıcı görünümleri. Uygulama, yalnız 127.0.0.1'de dinleyen hata ayıklama
// kapısını ve her görünümün CDP hedef kimliğini bildirir; ajan araçları o görünümün sayfasını Playwright ile
// (connectOverCDP) kullanır. Görünüm yoksa uygulamadan açması istenir.
import type { Browser, Page } from 'playwright-core'

type Connect = (endpoint: string) => Promise<Browser>
export type DesktopEvent = { type: 'ensure'; sid: string }

export class DesktopBrowsers {
  private port: number | null = null
  private browser: Promise<Browser> | undefined
  private readonly targets = new Map<string, string>()
  // Bulunan sayfa nesnesi hedef başına saklanır. Aynı bağlantıda bir hedef için birden çok sayfa nesnesi
  // görülebiliyor; öğe numaraları ([ref=...]) nesneye bağlı olduğundan görüntü ve tıklama aynı nesneyle yapılmalı.
  private readonly pages = new Map<string, Page>()
  private readonly waiters = new Map<string, Array<() => void>>()
  private readonly listeners = new Set<(e: DesktopEvent) => void>()
  private readonly connect: Connect
  private readonly waitMs: number

  constructor(o: { connect?: Connect; waitMs?: number } = {}) {
    this.connect = o.connect ?? (async (endpoint) => (await import('playwright-core')).chromium.connectOverCDP(endpoint))
    this.waitMs = o.waitMs ?? 10_000
  }

  /** Uygulama bağlı ve olay akışını dinliyor mu. Değilse ajan sunucu tarayıcısını kullanır. */
  get ready(): boolean {
    return this.port !== null && this.listeners.size > 0
  }

  register(port: number) {
    if (port === this.port) return
    this.port = port
    this.targets.clear()
    void this.disconnect()
  }

  view(sid: string, targetId: string) {
    this.targets.set(sid, targetId)
    for (const w of this.waiters.get(sid) ?? []) w()
    this.waiters.delete(sid)
  }

  /** Uygulamanın olay akışı (görünüm açma istekleri). Dönen işlev aboneliği bitirir. */
  subscribe(on: (e: DesktopEvent) => void): () => void {
    this.listeners.add(on)
    return () => this.listeners.delete(on)
  }

  async agentPage(sid: string): Promise<Page> {
    if (this.port === null) throw new Error('Masaüstü uygulaması bağlı değil')
    let target = this.targets.get(sid)
    if (!target) {
      for (const l of this.listeners) l({ type: 'ensure', sid })
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('Masaüstü uygulaması tarayıcı görünümünü açmadı')), this.waitMs)
        const list = this.waiters.get(sid) ?? []
        list.push(() => { clearTimeout(t); resolve() })
        this.waiters.set(sid, list)
      })
      target = this.targets.get(sid)!
    }
    const page = await this.find(target)
    if (page) return page
    // Bağlantı eskimiş olabilir (uygulama yeniden başladı): bir kez yeniden bağlan.
    await this.disconnect()
    const again = await this.find(target)
    if (!again) throw new Error('Tarayıcı görünümü bulunamadı')
    return again
  }

  async shutdown() { await this.disconnect() }

  private async find(target: string): Promise<Page | undefined> {
    const known = this.pages.get(target)
    if (known && !known.isClosed()) return known
    const b = await this.getBrowser()
    for (const ctx of b.contexts()) {
      for (const p of ctx.pages()) {
        const s = await ctx.newCDPSession(p).catch(() => null)
        if (!s) continue
        const info = await s.send('Target.getTargetInfo').catch(() => null)
        await s.detach().catch(() => {})
        if (info?.targetInfo.targetId === target) {
          this.pages.set(target, p)
          p.once('close', () => { if (this.pages.get(target) === p) this.pages.delete(target) })
          return p
        }
      }
    }
    return undefined
  }

  private getBrowser(): Promise<Browser> {
    if (this.port === null) return Promise.reject(new Error('Masaüstü uygulaması bağlı değil'))
    this.browser ??= this.connect(`http://127.0.0.1:${this.port}`).then((b) => {
      b.on('disconnected', () => { this.browser = undefined; this.pages.clear() })
      return b
    })
    this.browser.catch(() => { this.browser = undefined })
    return this.browser
  }

  private async disconnect() {
    const b = await this.browser?.catch(() => undefined)
    this.browser = undefined
    this.pages.clear()
    // connectOverCDP bağlantısında close yalnız bağlantıyı kapatır, uygulamayı değil.
    await b?.close().catch(() => {})
  }
}
