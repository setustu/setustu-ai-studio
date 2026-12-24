// setustu.com yayın ucu (setustu-web src/app/api/haber). Anahtar yalnız kayıtlı siteye gider, yönlendirme izlenmez.
import type { NewsCategory } from '@setustu/shared'

export interface MissingCover { locale: string; slug: string; title: string; excerpt: string }
export interface SiteState { /** Yayında olup kapağı olmayan haberler. */ missingCovers?: MissingCover[]; enabled: boolean; remainingToday: number; publishedToday: number; recent: { title: string; category: string; sourceKey: string; publishedAt: string }[] }
export interface SiteStory {
  locale: 'tr'; title: string; excerpt: string; category: NewsCategory; tags: string[]; coverAlt: string
  body: Record<string, unknown>[]
  sources: { title: string; publisher: string; url: string; primary: boolean }[]
}
export type PublishResult = { ok: true; url: string } | { ok: false; status: number; error: string }

export class NewsSite {
  private readonly url: string
  private readonly key: string
  private readonly f: typeof fetch
  constructor(url: string, key: string, f: typeof fetch = fetch) { this.url = url; this.key = key; this.f = f }

  private call(path: string, init: RequestInit = {}, ms = 20_000) {
    return this.f(`${this.url}${path}`, { ...init, redirect: 'error', signal: AbortSignal.timeout(ms), headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${this.key}` } })
  }

  async state(): Promise<SiteState> {
    let res: Response
    try { res = await this.call('/api/haber') } catch { throw new Error('Siteye ulaşılamadı.') }
    if (res.status === 401) throw new Error('Site anahtarı kabul etmedi. Panelden yeni anahtar alıp Haber akışı ekranına girin.')
    if (!res.ok) throw new Error(`Site yanıt vermedi (HTTP ${res.status}).`)
    return await res.json() as SiteState
  }

  async publish(story: SiteStory, images: Map<string, Uint8Array>): Promise<PublishResult> {
    const form = new FormData()
    form.set('haber', JSON.stringify(story))
    for (const [name, bytes] of images) form.set(name, new File([new Uint8Array(bytes)], `${name}.jpg`, { type: 'image/jpeg' }))
    const res = await this.call('/api/haber', { method: 'POST', body: form }, 120_000)
    const body = await res.json().catch(() => ({})) as { url?: string; error?: string; problems?: string[] }
    if (res.status === 201 && body.url) return { ok: true, url: body.url }
    return { ok: false, status: res.status, error: [body.error ?? `HTTP ${res.status}`, ...(body.problems ?? [])].join(' ') }
  }

  /** Yalnız kapağı boş haberi doldurur; var olan kapağın üstüne yazmaz. */
  async setCover(m: MissingCover, bytes: Uint8Array, alt: string): Promise<void> {
    const form = new FormData()
    for (const [k, v] of Object.entries({ locale: m.locale, slug: m.slug, alt })) form.set(k, v)
    form.set('kapak', new File([new Uint8Array(bytes)], 'kapak.jpg', { type: 'image/jpeg' }))
    const res = await this.call('/api/haber/kapak', { method: 'POST', body: form }, 60_000)
    // 409: kapak bu arada panelden eklenmiş.
    if (!res.ok && res.status !== 409) throw new Error(`Kapak siteye gönderilemedi (HTTP ${res.status}).`)
  }

  /** Yayımlanmayanların nedeni sitenin panelinde de görünsün; başarısızlığı akışı etkilemez. */
  async log(entries: { kind: 'skipped' | 'error'; title: string; detail: string }[]): Promise<void> {
    if (!entries.length) return
    await this.call('/api/haber/gunluk', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(entries.slice(0, 50).map((e) => ({ ...e, title: e.title.slice(0, 300), detail: e.detail.slice(0, 1000) }))) }).catch(() => {})
  }
}
