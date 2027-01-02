// Sunucu adresi ve istemci: tüm sayfalar aynı istemciyi kullanır.
// Boş adres: arayüz ve API aynı kökenden gelir (yayın ve masaüstü paketi).
import { createClient, type Workspace } from '@setustu/shared'
import { isLogin, loginPath } from './login-path'

export const API = process.env.NEXT_PUBLIC_STUDIO_API ?? 'http://127.0.0.1:8787'

/** Oturum düşerse (401) giriş sayfasına gider; dönüşte kalınan sayfaya geri gelinir. */
export function toLogin(): void {
  if (typeof window === 'undefined' || isLogin(window.location.pathname)) return
  const next = window.location.pathname + window.location.search + window.location.hash
  window.location.assign(`${loginPath(window.location.pathname)}?next=${encodeURIComponent(next)}`)
}

const guarded: typeof fetch = async (input, init) => {
  const res = await fetch(input, { credentials: 'include', ...init })
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (res.status === 401 && !url.includes('/api/auth/')) toLogin()
  return res
}

export const api = createClient(API, guarded)

/** admin: ayarları, model hesaplarını ve kullanıcıları yönetebilir. Giriş kapalıysa (yerel) yoktur. */
/** setproject: sunucuda "SETPROJECT ile giriş" açık. setprojectUrl: SETPROJECT'in adresi, yalnız girişli kişiye gelir. */
export interface Me { auth: boolean; email: string | null; admin?: boolean; setproject?: boolean; setprojectUrl?: string }

export async function me(): Promise<Me | null> {
  const r = await fetch(`${API}/api/auth/me`, { credentials: 'include' }).catch(() => null)
  if (!r) return null
  return (await r.json().catch(() => null)) as Me | null
}

/** Yönetici: iş başlatır, görev zamanlar. Giriş kapalıysa (yerel) tek kullanıcı yöneticidir. */
export const isAdmin = (m: Me | null): boolean => !!m && (!m.auth || m.admin === true)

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
  window.location.assign(loginPath(window.location.pathname))
}

// Model hesapları (Claude, ChatGPT): sunucudaki CLI oturumları.
export type Provider = 'claude' | 'chatgpt'
export interface LoginFlow {
  provider: Provider
  state: 'waiting' | 'checking' | 'done' | 'failed'
  url: string | null
  userCode: string | null
  needsCode: boolean
  message: string | null
}
export interface Account { provider: Provider; connected: boolean; method: string | null; expiresAt: string | null; flow: LoginFlow | null }

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await guarded(`${API}${path}`, { ...init, headers: { 'content-type': 'application/json', ...init?.headers } })
  const d = (await r.json().catch(() => null)) as (T & { error?: string }) | null
  if (!r.ok) throw new Error(d?.error ?? `HTTP ${r.status}`)
  return d as T
}

export const accountsApi = {
  list: () => call<Account[]>('/api/accounts'),
  start: (p: Provider) => call<LoginFlow>(`/api/accounts/${p}/login`, { method: 'POST' }),
  flow: (p: Provider) => call<LoginFlow | null>(`/api/accounts/${p}/login`),
  cancel: (p: Provider) => call<{ ok: true }>(`/api/accounts/${p}/login`, { method: 'DELETE' }),
  code: (code: string) => call<LoginFlow>('/api/accounts/claude/code', { method: 'POST', body: JSON.stringify({ code }) }),
  logout: (p: Provider) => call<Omit<Account, 'flow'>>(`/api/accounts/${p}/logout`, { method: 'POST' }),
}

// Kullanıcılar (yalnız yönetici) ve kendi parolası.
export interface StudioUser { email: string; admin: boolean; createdAt: string }
const enc = encodeURIComponent
export const usersApi = {
  list: () => call<StudioUser[]>('/api/users'),
  create: (email: string, password: string, admin: boolean) => call<StudioUser>('/api/users', { method: 'POST', body: JSON.stringify({ email, password, admin }) }),
  remove: (email: string) => call<{ ok: true }>(`/api/users/${enc(email)}`, { method: 'DELETE' }),
  setAdmin: (email: string, admin: boolean) => call<{ ok: true }>(`/api/users/${enc(email)}/admin`, { method: 'POST', body: JSON.stringify({ admin }) }),
  reset: (email: string, password: string) => call<{ ok: true }>(`/api/users/${enc(email)}/reset`, { method: 'POST', body: JSON.stringify({ password }) }),
  changeOwn: (current: string, next: string) => call<{ ok: true }>('/api/auth/password', { method: 'POST', body: JSON.stringify({ current, next }) }),
}

// Gecelik yedeğin durumu (yalnız yönetici). state 'off': bu sunucuda yedek düzeni yok.
export interface BackupStatus {
  state: 'ok' | 'problem' | 'off'
  problems: string[]
  lastRun: string | null
  lastSuccess: string | null
  archive: string | null
  bytes: number
  localCount: number
  drill: string | null
  remote: { enabled: boolean; target: string | null; lastSuccess: string | null; count: number }
  /** Uygulamadan indirilebilen en yeni şifreli kopya. */
  download: { name: string; createdAt: string; bytes: number; sha256: string } | null
}
export const backupApi = {
  status: () => call<BackupStatus>('/api/backup-status'),
  /** Tarayıcı indirmesi için adres (oturum çereziyle). */
  downloadUrl: `${API}/api/backups/latest`,
}

// Yerel çalışma alanları: masaüstü uygulamalarının sunucuya bildirdiği klasörler (çevrimiçi olanlar kullanılabilir).
export const workspacesApi = {
  list: () => call<Workspace[]>('/api/workspaces'),
}
