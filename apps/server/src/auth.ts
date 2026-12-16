// Studio girişi: e-posta + parola, scrypt ile özetlenmiş parola, HttpOnly oturum çerezi.
// Oturum belirteci yalnız SHA-256 özetiyle saklanır; dosya çalınsa da oturum ele geçirilemez.
// Kayıt arayüzü yok: kullanıcı sunucuda `create-user` komutuyla açılır.
import { createHash, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Context, MiddlewareHandler } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'

const scrypt = (pw: string, salt: Buffer, len: number, o: ScryptOptions) =>
  new Promise<Buffer>((res, rej) => scryptCb(pw, salt, len, o, (e, k) => (e ? rej(e) : res(k))))
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await scrypt(pw, salt, 32, SCRYPT)
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, hash] = stored.split('$')
  if (kind !== 'scrypt' || !salt || !hash) return false
  const want = Buffer.from(hash, 'base64')
  const got = await scrypt(pw, Buffer.from(salt, 'base64'), want.length, { N: Number(n), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem })
  return got.length === want.length && timingSafeEqual(got, want)
}

export const MIN_PASSWORD = 10
const SESSION_DAYS = 30
const sha = (t: string) => createHash('sha256').update(t).digest('hex')
const normEmail = (e: string) => e.trim().toLowerCase()
/** Klavye/terminal farkları aynı parolayı farklı baytlara çevirmesin. */
const normPw = (p: string) => p.normalize('NFC')
const mask = (e: string) => { const i = e.indexOf('@'); return i > 0 ? `${e.slice(0, 2)}…${e.slice(i)}` : '…' }

/** admin: ayarları, model hesaplarını ve kullanıcıları yönetir. Hiçbir kullanıcıda işaret yoksa ilk açılan yöneticidir. */
interface User { id: string; email: string; hash: string; createdAt: string; admin?: boolean }
export interface UserInfo { email: string; admin: boolean; createdAt: string }
interface Session { id: string; userId: string; createdAt: string; expiresAt: string }
interface Data { users: User[]; sessions: Session[] }

function parse(text: string): Data {
  const d = JSON.parse(text) as Partial<Data>
  return { users: Array.isArray(d.users) ? d.users : [], sessions: Array.isArray(d.sessions) ? d.sessions : [] }
}

export class AuthStore {
  private data: Data = { users: [], sessions: [] }
  private writes: Promise<void> = Promise.resolve()
  private readonly file: string | undefined
  /** Son okunan ya da yazılan dosyanın değişme zamanı; başka süreç (create-user) yazınca farklılaşır. */
  private mtime = 0
  private constructor(file: string | undefined) { this.file = file }

  /** Dosya başka bir süreçte değiştiyse (ör. sunucu çalışırken kullanıcı açıldı) yeniden okur. */
  private sync(): void {
    if (!this.file) return
    let m: number
    try { m = statSync(this.file).mtimeMs } catch { return }
    if (m === this.mtime) return
    try { this.data = parse(readFileSync(this.file, 'utf8')); this.mtime = m } catch { /* yarım yazım: sonraki istekte */ }
  }

  static memory(): AuthStore { return new AuthStore(undefined) }
  static async load(file: string): Promise<AuthStore> {
    const s = new AuthStore(file)
    try {
      s.data = parse(await readFile(file, 'utf8'))
      s.mtime = (await stat(file)).mtimeMs
    } catch { /* yok: boş */ }
    return s
  }

  hasUsers(): boolean { this.sync(); return this.data.users.length > 0 }
  emails(): string[] { this.sync(); return this.data.users.map((u) => u.email) }

  private adminOf(u: User): boolean {
    if (this.data.users.some((x) => x.admin === true)) return u.admin === true
    const first = [...this.data.users].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0]
    return first?.id === u.id
  }

  isAdmin(email: string): boolean {
    this.sync()
    const u = this.data.users.find((x) => x.email === normEmail(email))
    return !!u && this.adminOf(u)
  }

  users(): UserInfo[] {
    this.sync()
    return this.data.users.map((u) => ({ email: u.email, admin: this.adminOf(u), createdAt: u.createdAt }))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  }

  /** Yönetici işaretini değiştirir. Son yönetici yetkisini bırakamaz. */
  async setAdmin(email: string, admin: boolean): Promise<void> {
    this.sync()
    const u = this.data.users.find((x) => x.email === normEmail(email))
    if (!u) throw new Error('Kullanıcı yok')
    const admins = this.data.users.filter((x) => this.adminOf(x))
    if (!admin && admins.length === 1 && admins[0] === u) throw new Error('Son yönetici yetkisini bırakamaz')
    // Örtük ilk yöneticiyi açık işarete çevir; yoksa başka birini yönetici yapınca ilk kullanıcı yetkisini kaybeder.
    for (const x of admins) x.admin = true
    u.admin = admin
    await this.save()
  }

  /** Kendi parolasını değiştirir; diğer oturumlar kapanır, bu oturum kalır. */
  async changePassword(token: string, current: string, next: string): Promise<boolean> {
    this.sync()
    const s = this.data.sessions.find((x) => x.id === sha(token))
    const u = s && this.data.users.find((x) => x.id === s.userId)
    if (!u || !(await verifyPassword(normPw(current), u.hash))) return false
    if (next.length < MIN_PASSWORD) throw new Error(`Parola en az ${MIN_PASSWORD} karakter olmalı`)
    u.hash = await hashPassword(normPw(next))
    this.data.sessions = this.data.sessions.filter((x) => x.userId !== u.id || x.id === s.id)
    await this.save()
    return true
  }

  /** Kullanıcı açar ya da parolasını değiştirir (tüm oturumları kapatır). */
  async setUser(email: string, password: string, opts: { admin?: boolean } = {}): Promise<void> {
    const e = normEmail(email)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Error('Geçersiz e-posta')
    if (password.length < MIN_PASSWORD) throw new Error(`Parola en az ${MIN_PASSWORD} karakter olmalı`)
    const hash = await hashPassword(normPw(password))
    this.sync()
    const u = this.data.users.find((x) => x.email === e)
    if (u) {
      u.hash = hash
      this.data.sessions = this.data.sessions.filter((s) => s.userId !== u.id)
      if (opts.admin !== undefined) u.admin = opts.admin
    } else this.data.users.push({ id: randomUUID(), email: e, hash, createdAt: new Date().toISOString(), ...(opts.admin !== undefined ? { admin: opts.admin } : {}) })
    await this.save()
  }

  async removeUser(email: string): Promise<boolean> {
    this.sync()
    const u = this.data.users.find((x) => x.email === normEmail(email))
    if (!u) return false
    this.data.users = this.data.users.filter((x) => x !== u)
    this.data.sessions = this.data.sessions.filter((s) => s.userId !== u.id)
    await this.save()
    return true
  }

  /** Doğruysa yeni oturum belirteci döner. Kullanıcı yoksa da aynı sürede yanıt verir. */
  async login(email: string, password: string): Promise<string | null> {
    this.sync()
    const u = this.data.users.find((x) => x.email === normEmail(email))
    const ok = await verifyPassword(normPw(password), u?.hash ?? 'scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=')
    if (!u || !ok) {
      // Parola ya da uzunluğu yazılmaz; yalnız hangi adımda düştüğü.
      console.warn(`Giriş reddedildi (${mask(normEmail(email))}): ${u ? 'parola uyuşmadı' : 'bu e-postada kullanıcı yok'}`)
      return null
    }
    const token = randomBytes(32).toString('base64url')
    const now = Date.now()
    this.data.sessions = this.data.sessions.filter((s) => Date.parse(s.expiresAt) > now)
    this.data.sessions.push({ id: sha(token), userId: u.id, createdAt: new Date(now).toISOString(), expiresAt: new Date(now + SESSION_DAYS * 864e5).toISOString() })
    await this.save()
    return token
  }

  user(token: string | undefined): { email: string; admin: boolean } | null {
    if (!token) return null
    this.sync()
    const s = this.data.sessions.find((x) => x.id === sha(token))
    if (!s || Date.parse(s.expiresAt) <= Date.now()) return null
    const u = this.data.users.find((x) => x.id === s.userId)
    return u ? { email: u.email, admin: this.adminOf(u) } : null
  }

  async logout(token: string | undefined): Promise<void> {
    if (!token) return
    this.sync()
    const before = this.data.sessions.length
    this.data.sessions = this.data.sessions.filter((s) => s.id !== sha(token))
    if (this.data.sessions.length !== before) await this.save()
  }

  private save(): Promise<void> {
    const file = this.file
    if (!file) return Promise.resolve()
    const body = JSON.stringify(this.data, null, 2)
    this.writes = this.writes.catch(() => {}).then(async () => {
      await mkdir(dirname(file), { recursive: true, mode: 0o700 })
      const tmp = `${file}.${process.pid}.tmp`
      await writeFile(tmp, body, { mode: 0o600 })
      await rename(tmp, file)
      this.mtime = (await stat(file)).mtimeMs
    })
    return this.writes
  }
}

/** Kaba kuvvete karşı: aynı adres ya da e-posta için 15 dakikada en çok 8 başarısız deneme. */
export class LoginLimiter {
  private fails = new Map<string, { n: number; until: number }>()
  private readonly max: number
  private readonly windowMs: number
  private readonly now: () => number
  constructor(max = 8, windowMs = 15 * 60_000, now = () => Date.now()) { this.max = max; this.windowMs = windowMs; this.now = now }
  blocked(...keys: string[]): boolean {
    return keys.some((k) => { const f = this.fails.get(k); return !!f && f.until > this.now() && f.n >= this.max })
  }
  fail(...keys: string[]): void {
    for (const k of keys) {
      const f = this.fails.get(k)
      if (!f || f.until <= this.now()) this.fails.set(k, { n: 1, until: this.now() + this.windowMs })
      else f.n++
    }
  }
  reset(...keys: string[]): void { for (const k of keys) this.fails.delete(k) }
}

export const COOKIE = 'studio_oturum'
const OPEN = new Set(['/api/health', '/api/auth/login', '/api/auth/me', '/api/auth/logout'])

export interface AuthOptions {
  store: AuthStore
  /** https ise çerez Secure olur; durum değiştiren isteklerde Origin bu kökene eşit olmalı. */
  publicUrl?: string
  limiter?: LoginLimiter
}

function clientIp(c: Context): string {
  // Ters vekil (Caddy/Cloudflare) arkasında gerçek adres; yalnız 127.0.0.1'e bağlı olduğumuz için güvenilir.
  return c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'yerel'
}

/** /api/* için oturum ve köken denetimi. Arayüz dosyaları ve güncelleme dosyaları açıktır. */
export function requireAuth(o: AuthOptions): MiddlewareHandler {
  const origin = o.publicUrl ? new URL(o.publicUrl).origin : null
  return async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.method !== 'OPTIONS' && origin) {
      const from = c.req.header('origin')
      if (from && from !== origin) return c.json({ error: 'Geçersiz köken' }, 403)
    }
    if (OPEN.has(c.req.path)) return next()
    const u = o.store.user(getCookie(c, COOKIE))
    if (!u) return c.json({ error: 'Giriş gerekli' }, 401)
    // Rotalar isteği yapan kullanıcıyı bilsin (ör. çalışma alanı sahipliği).
    c.set('userEmail', u.email)
    c.set('userAdmin', u.admin)
    return next()
  }
}

export function authRoutes(app: { post: Function; get: Function; delete: Function }, o: AuthOptions): void {
  const limiter = o.limiter ?? new LoginLimiter()
  const secure = o.publicUrl?.startsWith('https://') ?? false
  ;(app.post as (p: string, h: (c: Context) => unknown) => void)('/api/auth/login', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { email?: unknown; password?: unknown } | null
    const email = typeof body?.email === 'string' ? body.email.slice(0, 200) : ''
    const password = typeof body?.password === 'string' ? body.password.slice(0, 500) : ''
    const keys = [`ip:${clientIp(c)}`, `e:${normEmail(email)}`]
    if (limiter.blocked(...keys)) return c.json({ error: 'Çok fazla başarısız deneme. 15 dakika sonra yeniden dene.' }, 429)
    const token = email && password ? await o.store.login(email, password) : null
    if (!token) {
      limiter.fail(...keys)
      return c.json({ error: 'E-posta ya da parola yanlış' }, 401)
    }
    limiter.reset(...keys)
    setCookie(c, COOKIE, token, { httpOnly: true, secure, sameSite: 'Lax', path: '/', maxAge: SESSION_DAYS * 86400 })
    return c.json({ email: normEmail(email) })
  })
  ;(app.post as (p: string, h: (c: Context) => unknown) => void)('/api/auth/logout', async (c) => {
    await o.store.logout(getCookie(c, COOKIE))
    deleteCookie(c, COOKIE, { path: '/', secure })
    return c.json({ ok: true })
  })
  ;(app.get as (p: string, h: (c: Context) => unknown) => void)('/api/auth/me', (c) => {
    const u = o.store.user(getCookie(c, COOKIE))
    return u ? c.json({ auth: true, email: u.email, admin: u.admin }) : c.json({ auth: true, email: null }, 401)
  })
  type H = (p: string, h: (c: Context) => unknown) => void
  const post = app.post as H, get = app.get as H
  const del = (app as unknown as { delete: H }).delete
  // Kendi parolası.
  post('/api/auth/password', async (c) => {
    const b = (await c.req.json().catch(() => null)) as { current?: unknown; next?: unknown } | null
    if (typeof b?.current !== 'string' || typeof b.next !== 'string') return c.json({ error: 'Parolalar gerekli' }, 400)
    try {
      return (await o.store.changePassword(getCookie(c, COOKIE) ?? '', b.current.slice(0, 500), b.next.slice(0, 500)))
        ? c.json({ ok: true }) : c.json({ error: 'Mevcut parola yanlış' }, 403)
    } catch (e) { return c.json({ error: (e as Error).message }, 400) }
  })
  // Kullanıcı yönetimi: yalnız yönetici.
  const admin = (c: Context) => c.get('userAdmin') === true
  const forbid = (c: Context) => c.json({ error: 'Bu işlem yalnız yöneticiye açık' }, 403)
  get('/api/users', (c) => (admin(c) ? c.json(o.store.users()) : forbid(c)))
  post('/api/users', async (c) => {
    if (!admin(c)) return forbid(c)
    const b = (await c.req.json().catch(() => null)) as { email?: unknown; password?: unknown; admin?: unknown } | null
    if (typeof b?.email !== 'string' || typeof b.password !== 'string') return c.json({ error: 'E-posta ve parola gerekli' }, 400)
    if (o.store.emails().includes(normEmail(b.email))) return c.json({ error: 'Bu e-postayla kullanıcı var' }, 409)
    try {
      await o.store.setUser(b.email.slice(0, 200), b.password.slice(0, 500), { admin: b.admin === true })
      return c.json(o.store.users().find((u) => u.email === normEmail(b.email as string)), 201)
    } catch (e) { return c.json({ error: (e as Error).message }, 400) }
  })
  post('/api/users/:email/reset', async (c) => {
    if (!admin(c)) return forbid(c)
    const b = (await c.req.json().catch(() => null)) as { password?: unknown } | null
    const email = normEmail(c.req.param('email') ?? '')
    if (!o.store.emails().includes(email)) return c.json({ error: 'Bulunamadı' }, 404)
    if (typeof b?.password !== 'string') return c.json({ error: 'Parola gerekli' }, 400)
    try { await o.store.setUser(email, b.password.slice(0, 500)); return c.json({ ok: true }) } catch (e) { return c.json({ error: (e as Error).message }, 400) }
  })
  post('/api/users/:email/admin', async (c) => {
    if (!admin(c)) return forbid(c)
    const b = (await c.req.json().catch(() => null)) as { admin?: unknown } | null
    if (typeof b?.admin !== 'boolean') return c.json({ error: 'admin gerekli' }, 400)
    try { await o.store.setAdmin(c.req.param('email') ?? '', b.admin); return c.json({ ok: true }) } catch (e) { return c.json({ error: (e as Error).message }, 400) }
  })
  del('/api/users/:email', async (c) => {
    if (!admin(c)) return forbid(c)
    const email = normEmail(c.req.param('email') ?? '')
    if (email === c.get('userEmail')) return c.json({ error: 'Kendi hesabını silemezsin' }, 400)
    if (o.store.isAdmin(email) && o.store.users().filter((u) => u.admin).length === 1) return c.json({ error: 'Son yönetici silinemez' }, 400)
    return (await o.store.removeUser(email)) ? c.json({ ok: true }) : c.json({ error: 'Bulunamadı' }, 404)
  })
}

declare module 'hono' {
  interface ContextVariableMap { userEmail?: string; userAdmin?: boolean }
}
