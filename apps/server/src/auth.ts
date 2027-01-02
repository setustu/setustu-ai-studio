// Studio girişi: e-posta + parola, scrypt ile özetlenmiş parola, HttpOnly oturum çerezi.
// Oturum belirteci yalnız SHA-256 özetiyle saklanır; dosya çalınsa da oturum ele geçirilemez.
// Kayıt arayüzü yok: kullanıcı sunucuda `create-user` komutuyla açılır.
import { createHash, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Context, MiddlewareHandler } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import type { SetprojectData } from './setproject-data.ts'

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
/** SETPROJECT ile açılan oturum kısa tutulur: orada askıya alınan kişi en geç bu sürede düşer. */
const SSO_HOURS = 12
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const sha = (t: string) => createHash('sha256').update(t).digest('hex')
const normEmail = (e: string) => e.trim().toLowerCase()
/** Klavye/terminal farkları aynı parolayı farklı baytlara çevirmesin. */
const normPw = (p: string) => p.normalize('NFC')
const mask = (e: string) => { const i = e.indexOf('@'); return i > 0 ? `${e.slice(0, 2)}…${e.slice(i)}` : '…' }

/** admin: ayarları, model hesaplarını ve kullanıcıları yönetir. Hiçbir kullanıcıda işaret yoksa ilk açılan yöneticidir. */
/** setprojectSub: SETPROJECT ile girişte bağlanan kullanıcı kimliği; böyle açılan hesabın parolası yoktur (hash ''). */
interface User { id: string; email: string; hash: string; createdAt: string; admin?: boolean; setprojectSub?: string; setprojectData?: DataLink }
/** SETPROJECT verisini okuma anahtarı. token: şifreli; boşsa anahtar geçersiz olmuş. */
export interface DataLink { token: string; email: string; until: string }
export interface UserInfo { email: string; admin: boolean; createdAt: string }
/** label: web dışı oturumlarda (CLI) kaynağın adı, ör. "CLI · iMac". */
interface Session { id: string; userId: string; createdAt: string; expiresAt: string; label?: string; /** Tarayıcının kısa adı ve son görülme (saatte bir yazılır). */ device?: string; seenAt?: string }
/** ref: oturumun dışarıya verilen kısa kimliği; belirteç ondan bulunamaz. */
export interface SessionInfo { ref: string; name: string; seenAt: string; expiresAt: string }
const refOf = (id: string) => id.slice(0, 24)
const SEEN_EVERY_MS = 3_600_000

/** Tarayıcı kimliğinden okunur cihaz adı: "Android · Chrome". */
export function deviceName(ua: string | undefined): string {
  const pick = (list: [RegExp, string][], other: string) => list.find(([re]) => re.test(ua ?? ''))?.[1] ?? other
  const os = pick([[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/Macintosh|Mac OS/, 'Mac'], [/Linux/, 'Linux']], 'Bilinmeyen cihaz')
  const app = pick([[/Electron/, 'Masaüstü uygulaması'], [/Edg/, 'Edge'], [/SamsungBrowser/, 'Samsung Internet'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']], '')
  return app ? `${os} · ${app}` : os
}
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

  /** Sırada bekleyen yazım sayısı: bellekteki hâl dosyadan yeniyken dosya yeniden okunmaz. */
  private pending = 0

  /** Dosya başka bir süreçte değiştiyse (ör. sunucu çalışırken kullanıcı açıldı) yeniden okur. */
  private sync(): void {
    if (!this.file || this.pending) return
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

  dataLink(email: string): DataLink | null {
    this.sync()
    return this.data.users.find((x) => x.email === normEmail(email))?.setprojectData ?? null
  }

  async setDataLink(email: string, link: DataLink | null): Promise<boolean> {
    this.sync()
    const u = this.data.users.find((x) => x.email === normEmail(email))
    if (!u) return false
    if (link) u.setprojectData = link
    else delete u.setprojectData
    await this.save()
    return true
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
    if (!EMAIL_RE.test(e)) throw new Error('Geçersiz e-posta')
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

  /** Onaylanmış bir cihaz (CLI) için kullanıcı adına oturum açar; parola sorulmaz, onayı veren zaten girişli. */
  async issue(email: string, label: string): Promise<string | null> {
    this.sync()
    const u = this.data.users.find((x) => x.email === normEmail(email))
    if (!u) return null
    const token = randomBytes(32).toString('base64url')
    const now = Date.now()
    this.data.sessions = this.data.sessions.filter((s) => Date.parse(s.expiresAt) > now)
    this.data.sessions.push({ id: sha(token), userId: u.id, createdAt: new Date(now).toISOString(), expiresAt: new Date(now + SESSION_DAYS * 864e5).toISOString(), label: label.slice(0, 120) })
    await this.save()
    return token
  }

  /**
   * SETPROJECT'in doğruladığı kişi için oturum açar. Kullanıcı önce `sub` ile, ilk girişte aynı
   * e-postayla bulunur ve bağlanır; yoksa parolasız açılır. SETPROJECT yöneticisi Studio yöneticisi
   * olur; yöneticiliği buradan geri alınmaz (son yöneticinin kilitlenmemesi için elle alınır).
   */
  async ssoLogin(p: { sub: string; email: string; admin: boolean }): Promise<string | null> {
    const e = normEmail(p.email)
    if (!/^[\w-]{8,100}$/.test(p.sub) || !EMAIL_RE.test(e)) return null
    this.sync()
    let u = this.data.users.find((x) => x.setprojectSub === p.sub)
    if (u) {
      // E-postası SETPROJECT'te değiştiyse izle; başka bir hesabın adresiyse dokunma.
      if (u.email !== e && !this.data.users.some((x) => x.email === e)) u.email = e
    } else {
      const same = this.data.users.find((x) => x.email === e)
      if (same?.setprojectSub) return null
      u = same ?? { id: randomUUID(), email: e, hash: '', createdAt: new Date().toISOString() }
      u.setprojectSub = p.sub
      if (!same) this.data.users.push(u)
    }
    if (p.admin && !this.adminOf(u)) {
      for (const x of this.data.users.filter((y) => this.adminOf(y))) x.admin = true
      u.admin = true
    }
    const token = randomBytes(32).toString('base64url')
    const now = Date.now()
    this.data.sessions = this.data.sessions.filter((s) => Date.parse(s.expiresAt) > now)
    this.data.sessions.push({ id: sha(token), userId: u.id, createdAt: new Date(now).toISOString(), expiresAt: new Date(now + SSO_HOURS * 36e5).toISOString(), label: 'SETPROJECT' })
    await this.save()
    return token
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

  /** Oturumun hangi cihazdan ve en son ne zaman kullanıldığını yazar; kısa kimliğini döner. */
  touch(token: string | undefined, userAgent: string | undefined, now = Date.now()): string | null {
    const s = token ? this.data.sessions.find((x) => x.id === sha(token)) : undefined
    if (!s) return null
    if (!s.device || now - Date.parse(s.seenAt ?? s.createdAt) >= SEEN_EVERY_MS) {
      s.device = deviceName(userAgent)
      s.seenAt = new Date(now).toISOString()
      void this.save().catch((e) => console.error('Oturum yazılamadı:', (e as Error).message))
    }
    return refOf(s.id)
  }

  /** Kullanıcının açık oturumları, son görülen önce. */
  sessions(email: string): SessionInfo[] {
    this.sync()
    const u = this.data.users.find((x) => x.email === normEmail(email))
    return this.data.sessions.filter((s) => s.userId === u?.id && Date.parse(s.expiresAt) > Date.now())
      .map((s) => ({ ref: refOf(s.id), name: s.label?.startsWith('CLI') ? s.label : s.device ?? 'Bilinmeyen cihaz', seenAt: s.seenAt ?? s.createdAt, expiresAt: s.expiresAt }))
      .sort((a, b) => b.seenAt.localeCompare(a.seenAt))
  }

  async closeSession(email: string, ref: string): Promise<boolean> {
    if (!this.sessions(email).some((s) => s.ref === ref)) return false
    const u = this.data.users.find((x) => x.email === normEmail(email))!
    this.data.sessions = this.data.sessions.filter((s) => s.userId !== u.id || refOf(s.id) !== ref)
    await this.save()
    return true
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
    this.pending++
    this.writes = this.writes.catch(() => {}).then(async () => {
      await mkdir(dirname(file), { recursive: true, mode: 0o700 })
      const tmp = `${file}.${process.pid}.tmp`
      await writeFile(tmp, body, { mode: 0o600 })
      await rename(tmp, file)
      this.mtime = (await stat(file)).mtimeMs
    }).finally(() => { this.pending-- })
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
const OPEN = new Set(['/api/health', '/api/auth/login', '/api/auth/me', '/api/auth/logout', '/api/auth/device', '/api/auth/device/token', '/api/auth/setproject/start', '/api/auth/setproject/callback'])
const SP_COOKIE = 'studio_sp'

/** Oturum belirteci: tarayıcıda çerez, CLI'da `Authorization: Bearer`. */
export function tokenOf(c: Context): string | undefined {
  const h = c.req.header('authorization')
  const m = h ? /^Bearer\s+([\w-]{20,200})$/.exec(h) : null
  return m?.[1] ?? getCookie(c, COOKIE)
}

/**
 * Cihaz koduyla giriş (CLI): terminal kısa bir kod alır, kullanıcı tarayıcıda girişliyken onaylar,
 * terminal bekleyip oturum belirtecini alır. Parola terminale yazılmaz. Bekleyen kodlar bellekte, 10 dakika.
 */
export class DeviceLogins {
  private readonly pending = new Map<string, { userCode: string; name: string; ip: string; createdAt: number; email?: string; denied?: boolean }>()
  static readonly TTL_MS = 10 * 60_000
  private readonly now: () => number
  constructor(now: () => number = Date.now) { this.now = now }

  private sweep(): void {
    const t = this.now()
    for (const [k, v] of this.pending) if (t - v.createdAt > DeviceLogins.TTL_MS) this.pending.delete(k)
  }

  start(name: string, ip: string): { deviceCode: string; userCode: string } | null {
    this.sweep()
    // Kötüye kullanıma karşı: aynı adresten en çok 5, toplam 200 bekleyen kod.
    if (this.pending.size >= 200 || [...this.pending.values()].filter((p) => p.ip === ip).length >= 5) return null
    const deviceCode = randomBytes(32).toString('base64url')
    // Karışan harfler (0/O, 1/I/L) yok: 8 karakter, ABCD-EFGH.
    const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
    const raw = [...randomBytes(8)].map((b) => abc[b % abc.length]).join('')
    const userCode = `${raw.slice(0, 4)}-${raw.slice(4)}`
    this.pending.set(deviceCode, { userCode, name: name.replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 60) || 'CLI', ip, createdAt: this.now() })
    return { deviceCode, userCode }
  }

  private byUser(userCode: string) {
    this.sweep()
    const code = userCode.trim().toUpperCase()
    for (const v of this.pending.values()) if (v.userCode === code && !v.email && !v.denied) return v
    return undefined
  }

  /** Onay sayfası için: hangi cihaz, hangi adresten, ne zaman istedi. */
  info(userCode: string): { name: string; ip: string; createdAt: string } | null {
    const v = this.byUser(userCode)
    return v ? { name: v.name, ip: v.ip, createdAt: new Date(v.createdAt).toISOString() } : null
  }

  decide(userCode: string, email: string, approve: boolean): boolean {
    const v = this.byUser(userCode)
    if (!v) return false
    if (approve) v.email = email
    else v.denied = true
    return true
  }

  /** Terminalin beklediği yanıt; onaylandıysa kod tek kullanımlık olarak düşer. */
  poll(deviceCode: string): { status: 'pending' | 'denied' | 'expired' } | { status: 'approved'; email: string; name: string } {
    this.sweep()
    const v = this.pending.get(deviceCode)
    if (!v) return { status: 'expired' }
    if (v.denied) { this.pending.delete(deviceCode); return { status: 'denied' } }
    if (!v.email) return { status: 'pending' }
    this.pending.delete(deviceCode)
    return { status: 'approved', email: v.email, name: v.name }
  }
}

export interface AuthOptions {
  store: AuthStore
  /** https ise çerez Secure olur; durum değiştiren isteklerde Origin bu kökene eşit olmalı. */
  publicUrl?: string
  /** Mesajlaşmanın ayrı adresi; durum değiştiren istekler buradan da kabul edilir. */
  messengerUrl?: string
  limiter?: LoginLimiter
  devices?: DeviceLogins
  /** "SETPROJECT ile giriş" (OAuth kodu + PKCE). Yoksa düğme görünmez, uçlar 404. */
  setproject?: SetprojectLogin
}

export interface SetprojectLogin {
  /** SETPROJECT web kökü, ör. https://proje.setustu.com */
  url: string
  clientId: string
  clientSecret: string
  fetch?: typeof fetch
}

/** Yalnız site içi yola dönülür (açık yönlendirmeye karşı). */
function safeNext(v: string | undefined): string {
  return v && /^\/(?!\/)[\w\-/?=&.%#]*$/.test(v) && !v.startsWith('/giris') ? v : '/'
}

/** İstek bu adrese mi geldi (ters vekil Host başlığını korur). */
export const isHost = (c: Context, url: string | undefined): boolean => !!url && c.req.header('host') === new URL(url).host

function clientIp(c: Context): string {
  // Ters vekil (Caddy/Cloudflare) arkasında gerçek adres; yalnız 127.0.0.1'e bağlı olduğumuz için güvenilir.
  return c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'yerel'
}

/** /api/* için oturum ve köken denetimi. Arayüz dosyaları ve güncelleme dosyaları açıktır. */
export function requireAuth(o: AuthOptions): MiddlewareHandler {
  const origins = [o.publicUrl, o.messengerUrl].flatMap((u) => (u ? [new URL(u).origin] : []))
  return async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.method !== 'OPTIONS' && origins.length) {
      const from = c.req.header('origin')
      if (from && !origins.includes(from)) return c.json({ error: 'Geçersiz köken' }, 403)
    }
    if (OPEN.has(c.req.path)) return next()
    const u = o.store.user(tokenOf(c))
    if (!u) return c.json({ error: 'Giriş gerekli' }, 401)
    // Rotalar isteği yapan kullanıcıyı bilsin (ör. çalışma alanı sahipliği).
    c.set('userEmail', u.email)
    c.set('userAdmin', u.admin)
    c.set('session', o.store.touch(tokenOf(c), c.req.header('user-agent')) ?? '')
    return next()
  }
}

export function authRoutes(app: { post: Function; get: Function; delete: Function }, o: AuthOptions, data?: SetprojectData): void {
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
    await o.store.logout(tokenOf(c))
    deleteCookie(c, COOKIE, { path: '/', secure })
    return c.json({ ok: true })
  })
  ;(app.get as (p: string, h: (c: Context) => unknown) => void)('/api/auth/me', (c) => {
    const u = o.store.user(tokenOf(c))
    // SETPROJECT yalnız Studio adresine geri döner; ayrı mesajlaşma adresinde düğme çıkmaz.
    const sp = o.setproject && !isHost(c, o.messengerUrl) ? { setproject: true } : {}
    // Başlıktaki "Project" sekmesinin adresi: yalnız girişli kişiye verilir.
    const link = o.setproject && !isHost(c, o.messengerUrl) ? { setprojectUrl: o.setproject.url } : {}
    return u ? c.json({ auth: true, email: u.email, admin: u.admin, ...sp, ...link }) : c.json({ auth: true, email: null, ...sp }, 401)
  })
  setprojectRoutes(app, o, secure, data)
  type H = (p: string, h: (c: Context) => unknown) => void
  const post = app.post as H, get = app.get as H
  const del = (app as unknown as { delete: H }).delete
  // Kendi parolası.
  post('/api/auth/password', async (c) => {
    const b = (await c.req.json().catch(() => null)) as { current?: unknown; next?: unknown } | null
    if (typeof b?.current !== 'string' || typeof b.next !== 'string') return c.json({ error: 'Parolalar gerekli' }, 400)
    try {
      return (await o.store.changePassword(tokenOf(c) ?? '', b.current.slice(0, 500), b.next.slice(0, 500)))
        ? c.json({ ok: true }) : c.json({ error: 'Mevcut parola yanlış' }, 403)
    } catch (e) { return c.json({ error: (e as Error).message }, 400) }
  })
  // Cihaz koduyla giriş (CLI). Başlatma ve bekleme açık; onay girişli kullanıcıya.
  const devices = o.devices ?? new DeviceLogins()
  const deviceLimiter = new LoginLimiter()
  post('/api/auth/device', async (c) => {
    const b = (await c.req.json().catch(() => null)) as { name?: unknown } | null
    const started = devices.start(typeof b?.name === 'string' ? b.name : 'CLI', clientIp(c))
    if (!started) return c.json({ error: 'Çok fazla bekleyen giriş isteği. Biraz sonra yeniden dene.' }, 429)
    const base = o.publicUrl?.replace(/\/$/, '') ?? new URL(c.req.url).origin
    return c.json({ ...started, url: `${base}/cihaz?kod=${started.userCode}`, interval: 3, expiresIn: DeviceLogins.TTL_MS / 1000 })
  })
  post('/api/auth/device/token', async (c) => {
    const b = (await c.req.json().catch(() => null)) as { deviceCode?: unknown } | null
    if (typeof b?.deviceCode !== 'string') return c.json({ error: 'deviceCode gerekli' }, 400)
    const r = devices.poll(b.deviceCode.slice(0, 100))
    if (r.status !== 'approved') return c.json({ status: r.status })
    const token = await o.store.issue(r.email, `CLI · ${r.name}`)
    return token ? c.json({ status: 'approved', token, email: r.email }) : c.json({ status: 'expired' })
  })
  get('/api/auth/device/:code', (c) => {
    const i = devices.info(c.req.param('code') ?? '')
    return i ? c.json(i) : c.json({ error: 'Kod bulunamadı ya da süresi doldu' }, 404)
  })
  post('/api/auth/device/:code', async (c) => {
    const keys = [`ip:${clientIp(c)}`]
    if (deviceLimiter.blocked(...keys)) return c.json({ error: 'Çok fazla deneme. 15 dakika sonra yeniden dene.' }, 429)
    const b = (await c.req.json().catch(() => null)) as { approve?: unknown } | null
    if (typeof b?.approve !== 'boolean') return c.json({ error: 'approve gerekli' }, 400)
    if (!devices.decide(c.req.param('code') ?? '', c.get('userEmail') ?? '', b.approve)) {
      deviceLimiter.fail(...keys)
      return c.json({ error: 'Kod bulunamadı ya da süresi doldu' }, 404)
    }
    return c.json({ ok: true })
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
  interface ContextVariableMap { userEmail?: string; userAdmin?: boolean; /** Oturumun kısa kimliği. */ session?: string }
}

/** Bağlantı denemesinin sonucu Ayarlar'da gösterilir. */
const linkResult = (ok: boolean) => `/ayarlar?baglanti=${ok ? 'tamam' : 'hata'}#setproject`

/** "SETPROJECT ile giriş": tarayıcı SETPROJECT'in izin ekranına gider, kodla geri döner; kod sunucudan sunucuya değiştirilir.
 * `?baglan=1` girişli kullanıcı içindir: oturum açmaz, yalnız şirket verisini okuma anahtarı alır. */
function setprojectRoutes(app: { get: Function; delete: Function }, o: AuthOptions, secure: boolean, data?: SetprojectData): void {
  const sp = o.setproject
  const get = app.get as (p: string, h: (c: Context) => unknown) => void
  const pending = new Map<string, { verifier: string; next: string; at: number; connect?: string }>()
  const TTL = 10 * 60_000
  const base = (c: Context) => o.publicUrl?.replace(/\/$/, '') ?? new URL(c.req.url).origin
  const redirectUri = (c: Context) => `${base(c)}/api/auth/setproject/callback`
  const cookie = { httpOnly: true, secure, sameSite: 'Lax' as const, path: '/api/auth/setproject' }

  get('/api/auth/setproject/start', (c) => {
    if (!sp) return c.json({ error: 'SETPROJECT girişi kapalı' }, 404)
    const connect = data && c.req.query('baglan') === '1' ? o.store.user(tokenOf(c))?.email : undefined
    if (c.req.query('baglan') === '1' && !connect) return c.redirect(`/giris?next=${encodeURIComponent('/ayarlar#setproject')}`)
    const now = Date.now()
    for (const [k, v] of pending) if (now - v.at > TTL || pending.size > 500) pending.delete(k)
    const state = randomBytes(24).toString('base64url')
    const verifier = randomBytes(32).toString('base64url')
    pending.set(state, { verifier, next: safeNext(c.req.query('next')), at: now, ...(connect ? { connect } : {}) })
    // Çerez, dönen isteğin bu tarayıcıdan başlatıldığını kanıtlar (başkasının koduyla giriş yaptırılmasın).
    setCookie(c, SP_COOKIE, state, { ...cookie, maxAge: TTL / 1000 })
    const u = new URL('/oauth/authorize', sp.url)
    u.search = new URLSearchParams({
      response_type: 'code',
      client_id: sp.clientId,
      redirect_uri: redirectUri(c),
      state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      ...(connect ? { scope: 'company.read' } : {}),
    }).toString()
    return c.redirect(u.toString())
  })

  get('/api/auth/setproject/callback', async (c) => {
    if (!sp) return c.json({ error: 'SETPROJECT girişi kapalı' }, 404)
    const state = c.req.query('state') ?? ''
    const code = c.req.query('code') ?? ''
    const fromCookie = getCookie(c, SP_COOKIE)
    deleteCookie(c, SP_COOKIE, cookie)
    const p = pending.get(state)
    pending.delete(state)
    const fail = (why: string) => {
      console.warn(`SETPROJECT ${p?.connect ? 'bağlantısı' : 'girişi'} tamamlanmadı: ${why}`)
      return c.redirect(p?.connect ? linkResult(false) : '/giris?hata=setproject')
    }
    if (!p || Date.now() - p.at > TTL || !fromCookie || fromCookie !== state || !/^[\w-]{20,100}$/.test(code)) return fail('durum eşleşmedi ya da süresi doldu')
    const r = await (sp.fetch ?? fetch)(new URL('/api/oauth/token', sp.url), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(c), client_id: sp.clientId, client_secret: sp.clientSecret, code_verifier: p.verifier }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null)
    if (!r?.ok) return fail(`kod değişimi ${r ? r.status : 'ulaşılamadı'}`)
    const d = (await r.json().catch(() => null)) as { sub?: unknown; email?: unknown; admin?: unknown; access_token?: unknown; expires_in?: unknown } | null
    if (typeof d?.sub !== 'string' || typeof d.email !== 'string') return fail('yanıt eksik')
    if (p.connect) {
      // Arada oturum değiştiyse anahtar başka hesaba yazılmasın.
      if (o.store.user(tokenOf(c))?.email !== p.connect) return fail('oturum değişti')
      const seconds = typeof d.expires_in === 'number' && d.expires_in > 0 ? d.expires_in : 0
      if (typeof d.access_token !== 'string' || !/^[\w-]{20,200}$/.test(d.access_token) || !seconds) return fail('okuma anahtarı gelmedi')
      return c.redirect(linkResult(!!(await data?.connect(p.connect, d.access_token, normEmail(d.email), seconds))))
    }
    const token = await o.store.ssoLogin({ sub: d.sub, email: d.email, admin: d.admin === true })
    if (!token) return fail(`hesap bağlanamadı (${mask(normEmail(d.email))})`)
    setCookie(c, COOKIE, token, { httpOnly: true, secure, sameSite: 'Lax', path: '/', maxAge: SSO_HOURS * 3600 })
    return c.redirect(p.next)
  })

  get('/api/setproject', (c) => c.json(data?.link(c.get('userEmail') ?? '') ?? { state: 'unavailable', host: '', email: null, until: null }))
  ;(app.delete as typeof get)('/api/setproject', async (c) => {
    await data?.disconnect(c.get('userEmail') ?? '')
    return c.json({ ok: true })
  })
}
