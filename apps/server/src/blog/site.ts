// setustu.com blog ucu (setustu-web src/app/api/blog). Anahtar yalnız kayıtlı siteye gider, yönlendirme izlenmez.
import type { BlogArea } from '@setustu/shared'

export interface BlogSiteState { enabled: boolean; weeklyLimit: number; remainingThisWeek: number; posts: { slug: string; title: string; category: string | null; publishedAt: string | null }[] }
export interface SiteVersion { title: string; slug: string; excerpt: string; tags: string[]; body: Record<string, unknown>[]; coverAlt: string }
export interface SiteArticle { area: BlogArea; tr: SiteVersion; en: SiteVersion; sources: { title: string; publisher: string; url: string; primary: boolean }[] }

export class BlogSite {
  readonly url: string
  private readonly key: string
  private readonly f: typeof fetch
  constructor(url: string, key: string, f: typeof fetch = fetch) { this.url = url; this.key = key; this.f = f }

  private async call(path: string, init: RequestInit = {}, ms = 20_000) {
    let res: Response
    try { res = await this.f(`${this.url}${path}`, { ...init, redirect: 'error', signal: AbortSignal.timeout(ms), headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${this.key}` } }) } catch { throw new Error('Siteye ulaşılamadı.') }
    if (res.status === 401) throw new Error('Site anahtarı kabul etmedi. Panelden yeni anahtar alıp Haber akışı ekranına girin.')
    return res
  }

  async state(): Promise<BlogSiteState> {
    const res = await this.call('/api/blog')
    if (!res.ok) throw new Error(`Sitenin blog bölümü yanıt vermedi (HTTP ${res.status}).`)
    return await res.json() as BlogSiteState
  }

  async publish(article: SiteArticle, cover: Uint8Array | null): Promise<{ ok: true; url: string; urlEn: string | null } | { ok: false; status: number; error: string }> {
    const form = new FormData()
    form.set('makale', JSON.stringify(article))
    if (cover) form.set('kapak', new File([new Uint8Array(cover)], 'kapak.jpg', { type: 'image/jpeg' }))
    const res = await this.call('/api/blog', { method: 'POST', body: form }, 120_000)
    const b = await res.json().catch(() => ({})) as { url?: string; urlEn?: string | null; error?: string; problems?: string[] }
    if (res.status === 201 && b.url) return { ok: true, url: b.url, urlEn: b.urlEn ?? null }
    return { ok: false, status: res.status, error: [b.error ?? `HTTP ${res.status}`, ...(b.problems ?? [])].join(' ') }
  }
}
