// Gömülü tarayıcının kuralları: hangi adresler açılır, panelden gelen girdiler nasıl doğrulanır.
// Electron'a bağımlı değildir; birim testleri düz Node ile çalışır.

export const SID = /^[a-zA-Z0-9-]{8,64}$/

export interface Rect { x: number; y: number; width: number; height: number }
export interface Device { w: number; h: number; mobile: boolean }

/** Panelin bildirdiği dikdörtgen; geçersizse null. */
export function rect(v: unknown): Rect | null {
  if (!v || typeof v !== 'object') return null
  const r = v as Record<string, unknown>
  const n = (k: string, min: number) => {
    const x = Number(r[k])
    return Number.isFinite(x) ? Math.max(min, Math.min(20_000, Math.round(x))) : null
  }
  const x = n('x', 0), y = n('y', 0), width = n('width', 0), height = n('height', 0)
  return x === null || y === null || width === null || height === null ? null : { x, y, width, height }
}

export function device(v: unknown): Device | null {
  if (!v || typeof v !== 'object') return null
  const d = v as Record<string, unknown>
  const w = Number(d.w), h = Number(d.h)
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 200 || h < 200 || w > 3000 || h > 3000) return null
  return { w, h, mobile: d.mobile === true }
}

/** Adres çubuğuna yazılan metni adrese çevirir; şema yoksa https eklenir. */
export function normalize(raw: string): string {
  const t = raw.trim()
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return t
  return `https://${t}`
}

/** Sayfa yalnız web adreslerine gider: http, https ve boş sayfa. */
export function allowedScheme(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' || u.protocol === 'http:' || url === 'about:blank'
  } catch {
    return false
  }
}

/**
 * Yerel ve özel ağdaki adresler (alt kaynaklar dahil) açılmaz; web sürümüyle aynı kural.
 * Yalnız adres metnine bakılır (IP yazımı ve localhost adları); DNS ile özel adrese çözülen adlar
 * burada yakalanmaz.
 */
export function privateHost(url: string): boolean {
  let host: string
  try { host = new URL(url).hostname.toLowerCase() } catch { return false }
  host = host.replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])]
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
  }
  if (host.includes(':')) {
    return host === '::' || host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80') ||
      host.startsWith('::ffff:')
  }
  return false
}
