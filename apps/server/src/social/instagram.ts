// Instagram API (Instagram Login, graph.instagram.com). Anahtar yalnız bu adrese gider ve hata metinlerine yazılmaz.
// Belge: developers.facebook.com/docs/instagram-platform/content-publishing (24 Aralık 2026'da okundu).
import type { Account, SocialClient, SocialPost } from './platforms.ts'

const API = 'https://graph.instagram.com'
const VERSION = 'v27.0'

export class InstagramError extends Error {}

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export class Instagram implements SocialClient {
  private readonly token: string
  private readonly f: typeof fetch
  private readonly wait: (ms: number) => Promise<void>
  constructor(token: string, f: typeof fetch = fetch, wait: (ms: number) => Promise<void> = pause) { this.token = token; this.f = f; this.wait = wait }

  private async call(path: string, o: { method?: 'GET' | 'POST'; params?: Record<string, string>; what: string }): Promise<Record<string, unknown>> {
    const params = new URLSearchParams(o.params)
    const post = o.method === 'POST'
    let res: Response
    try {
      res = await this.f(`${API}${path}${!post && params.size ? `?${params}` : ''}`, {
        method: o.method ?? 'GET', redirect: 'error', signal: AbortSignal.timeout(60_000),
        headers: { authorization: `Bearer ${this.token}` }, ...(post ? { body: params } : {}),
      })
    } catch { throw new InstagramError(`${o.what}: Instagram'a ulaşılamadı.`) }
    const body = await res.json().catch(() => ({})) as Record<string, unknown>
    if (res.ok && !body.error) return body
    const e = (body.error ?? {}) as { message?: unknown; code?: unknown; error_user_msg?: unknown }
    const text = String(e.error_user_msg ?? e.message ?? '').replaceAll(this.token, '…').slice(0, 300)
    throw new InstagramError(`${o.what}: ${e.code === 190 ? 'anahtar geçersiz ya da süresi dolmuş, yeni anahtar girin.' : text || `HTTP ${res.status}`}`)
  }

  /** Belgenin örnek yanıtı data dizisi içinde, açıklaması düz nesne; ikisi de okunur. */
  async me(): Promise<Account> {
    const r = await this.call(`/${VERSION}/me`, { params: { fields: 'user_id,username' }, what: 'Hesap okunamadı' })
    const a = (Array.isArray(r.data) ? r.data[0] : r) as { user_id?: unknown; username?: unknown } | undefined
    if (!a?.user_id || !a.username) throw new InstagramError('Hesap okunamadı: yanıtta kullanıcı adı yok.')
    return { id: String(a.user_id), username: String(a.username) }
  }

  /** Yeni anahtar ve geçerlilik süresi (saniye). En az 24 saatlik anahtar ister. */
  async refresh(): Promise<{ token: string; seconds: number }> {
    const r = await this.call('/refresh_access_token', { params: { grant_type: 'ig_refresh_token', access_token: this.token }, what: 'Anahtar yenilenemedi' })
    if (typeof r.access_token !== 'string' || !(Number(r.expires_in) > 0)) throw new InstagramError('Anahtar yenilenemedi: beklenmeyen yanıt.')
    return { token: r.access_token, seconds: Number(r.expires_in) }
  }

  /** Hesaptaki son gönderilerin metinleri: elle paylaşılanlar da yinelenmesin. */
  async recent(id: string): Promise<string[]> {
    const r = await this.call(`/${VERSION}/${id}/media`, { params: { fields: 'caption', limit: '30' }, what: 'Son gönderiler okunamadı' })
    return (Array.isArray(r.data) ? r.data as { caption?: unknown }[] : []).flatMap((m) => (typeof m.caption === 'string' && m.caption.trim() ? [m.caption] : []))
  }

  /**
   * Yayımlar ve adresini döner (okunamadıysa null). Yayın isteği yanıtsız kalırsa sonuç kabın durumundan
   * okunur; istek asla yinelenmez ki çift gönderi olmasın.
   */
  async publish(id: string, p: SocialPost, signal?: AbortSignal): Promise<string | null> {
    const made = await this.call(`/${VERSION}/${id}/media`, {
      method: 'POST', what: 'Görsel gönderilemedi',
      params: { image_url: p.imageUrl, caption: p.caption, alt_text: p.alt, ...(p.ai ? { is_ai_generated: 'true' } : {}) },
    })
    if (!made.id) throw new InstagramError('Görsel gönderilemedi: beklenmeyen yanıt.')
    const box = String(made.id)
    const status = async () => String((await this.call(`/${VERSION}/${box}`, { params: { fields: 'status_code' }, what: 'Gönderinin durumu okunamadı' })).status_code)
    for (let i = 0; ; i++) {
      const st = await status()
      if (st === 'FINISHED') break
      if (st !== 'IN_PROGRESS' || i >= 10) throw new InstagramError(`Instagram görseli işleyemedi (${st}).`)
      await this.wait(i < 3 ? 5_000 : 30_000)
    }
    signal?.throwIfAborted()
    let media = ''
    try {
      media = String((await this.call(`/${VERSION}/${id}/media_publish`, { method: 'POST', params: { creation_id: box }, what: 'Gönderi yayımlanamadı' })).id ?? '')
    } catch (e) {
      await this.wait(10_000)
      if (await status().catch(() => '') !== 'PUBLISHED') throw e
    }
    if (!media) return null
    const link = await this.call(`/${VERSION}/${media}`, { params: { fields: 'permalink' }, what: 'Adres okunamadı' }).catch((): Record<string, unknown> => ({}))
    return typeof link.permalink === 'string' ? link.permalink : null
  }
}
