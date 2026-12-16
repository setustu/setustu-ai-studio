// Sunucu adresi ve istemci: tüm sayfalar aynı istemciyi kullanır.
// Boş adres: arayüz ve API aynı kökenden gelir (yayın ve masaüstü paketi).
import { createClient } from '@setustu/shared'

export const API = process.env.NEXT_PUBLIC_STUDIO_API ?? 'http://127.0.0.1:8787'

/** Oturum düşerse (401) giriş sayfasına gider; dönüşte kalınan sayfaya geri gelinir. */
export function toLogin(): void {
  if (typeof window === 'undefined' || window.location.pathname.startsWith('/giris')) return
  const next = window.location.pathname + window.location.search + window.location.hash
  window.location.assign(`/giris?next=${encodeURIComponent(next)}`)
}

const guarded: typeof fetch = async (input, init) => {
  const res = await fetch(input, { credentials: 'include', ...init })
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (res.status === 401 && !url.includes('/api/auth/')) toLogin()
  return res
}

export const api = createClient(API, guarded)

export interface Me { auth: boolean; email: string | null }

export async function me(): Promise<Me | null> {
  const r = await fetch(`${API}/api/auth/me`, { credentials: 'include' }).catch(() => null)
  if (!r) return null
  return (await r.json().catch(() => null)) as Me | null
}

export async function login(email: string, password: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await fetch(`${API}/api/auth/login`, {
    method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }),
  }).catch(() => null)
  if (!r) return { ok: false, error: 'Sunucuya ulaşılamıyor.' }
  if (r.ok) return { ok: true }
  const d = (await r.json().catch(() => null)) as { error?: string } | null
  return { ok: false, error: d?.error ?? `Giriş yapılamadı (${r.status}).` }
}

export async function logout(): Promise<void> {
  await fetch(`${API}/api/auth/logout`, { method: 'POST', credentials: 'include' }).catch(() => {})
  window.location.assign('/giris')
}
