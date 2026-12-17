// Masaüstünde otomatik yerel yedek: sunucunun her gece ürettiği ŞİFRELİ kopyayı (age) kullanıcının
// seçtiği klasöre kaydeder. Sunucudaki ve Drive'daki yedeklere ek üçüncü kopyadır; kimsenin
// hatırlaması gerekmez. Yalnız yönetici hesabıyla çalışır (sunucu başkasına 403 verir).
// İnen dosyanın sha256'sı sunucunun bildirdiğiyle tutmazsa dosya tutulmaz.
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

export type LocalBackupStatus = 'idle' | 'checking' | 'ok' | 'none' | 'not-admin' | 'error'

export interface LocalBackupState {
  status: LocalBackupStatus
  /** Yedeklerin kaydedildiği klasör. */
  dir: string
  /** Bu bilgisayara en son kaydedilen yedek. */
  lastSaved: { name: string; at: string } | null
  lastCheck: string | null
  message: string
  /** Klasördeki yedek sayısı. */
  count: number
}

export interface LocalBackupDeps {
  api: string
  /** Oturum çereziyle istek (giriş yapılmış kullanıcı). */
  fetch: typeof fetch
  /** Ayar dosyası (seçilen klasör ve son kayıt). */
  configFile: string
  defaultDir: string
  onChange: (s: LocalBackupState) => void
  now?: () => Date
  setInterval?: (fn: () => void, ms: number) => unknown
  setTimeout?: (fn: () => void, ms: number) => unknown
}

/** Klasörde tutulan en fazla yedek; daha eskiler silinir. */
export const KEEP = 30
const NAME = /^studio-\d{8}-\d{6}\.tar\.gz\.age$/
const FIRST_DELAY_MS = 60_000
const EVERY_MS = 6 * 60 * 60 * 1000

interface Config { dir?: string; lastSaved?: { name: string; at: string } | null }

export class LocalBackups {
  private s: LocalBackupState
  private running: Promise<LocalBackupState> | null = null
  private readonly d: LocalBackupDeps

  constructor(d: LocalBackupDeps) {
    this.d = d
    this.s = { status: 'idle', dir: d.defaultDir, lastSaved: null, lastCheck: null, message: '', count: 0 }
  }

  state(): LocalBackupState { return { ...this.s } }

  async load(): Promise<this> {
    try {
      const c = JSON.parse(await readFile(this.d.configFile, 'utf8')) as Config
      this.s.dir = typeof c.dir === 'string' && c.dir ? c.dir : this.d.defaultDir
      this.s.lastSaved = c.lastSaved ?? null
    } catch { /* ilk açılış */ }
    return this
  }

  start(): void {
    ;(this.d.setTimeout ?? setTimeout)(() => void this.run(), FIRST_DELAY_MS)
    ;(this.d.setInterval ?? setInterval)(() => void this.run(), EVERY_MS)
  }

  /** Klasörü değiştirir: yazılabilir olduğu denenir, sonra hemen bir kayıt denenir. */
  async setDir(dir: string): Promise<LocalBackupState> {
    try {
      await mkdir(dir, { recursive: true })
      const probe = join(dir, '.setustu-yazma-denemesi')
      await writeFile(probe, '')
      await rm(probe, { force: true })
    } catch (e) {
      this.set({ status: 'error', message: `Bu klasöre yazılamıyor: ${(e as Error).message}` })
      return this.state()
    }
    this.s.dir = dir
    await this.save()
    return this.run()
  }

  /** Aynı anda tek çalışma; üst üste çağrılar aynı sonucu bekler. */
  run(): Promise<LocalBackupState> {
    this.running ??= this.once().finally(() => { this.running = null })
    return this.running
  }

  private async once(): Promise<LocalBackupState> {
    this.set({ status: 'checking', message: 'Denetleniyor…' })
    try {
      const r = await this.d.fetch(`${this.d.api}/api/backup-status`)
      if (r.status === 401 || r.status === 403) return this.finish({ status: 'not-admin', message: 'Yerel yedek yalnız yönetici hesabıyla alınır.' })
      if (!r.ok) throw new Error(`Sunucu ${r.status} döndü`)
      const st = (await r.json()) as { download: { name: string; bytes: number; sha256: string } | null }
      const dl = st.download
      if (!dl || !NAME.test(dl.name)) return this.finish({ status: 'none', message: 'Sunucuda indirilebilir yedek yok.' })
      await mkdir(this.s.dir, { recursive: true })
      const target = join(this.s.dir, dl.name)
      const have = await stat(target).catch(() => null)
      if (have?.size === dl.bytes) {
        this.s.lastSaved ??= { name: dl.name, at: this.iso() }
        return this.finish({ status: 'ok', message: 'Bu bilgisayardaki yedek güncel.' })
      }
      await this.download(dl.name, dl.sha256, target)
      this.s.lastSaved = { name: dl.name, at: this.iso() }
      await this.save()
      await this.prune()
      return this.finish({ status: 'ok', message: 'Yeni yedek bu bilgisayara kaydedildi.' })
    } catch (e) {
      return this.finish({ status: 'error', message: (e as Error).message.slice(0, 200) })
    }
  }

  private async download(name: string, sha256: string, target: string): Promise<void> {
    const r = await this.d.fetch(`${this.d.api}/api/backups/latest`)
    if (!r.ok || !r.body) throw new Error(`Yedek indirilemedi (${r.status})`)
    const part = `${target}.part`
    const hash = createHash('sha256')
    const tap = new Transform({ transform(chunk, _enc, cb) { hash.update(chunk); cb(null, chunk) } })
    try {
      await pipeline(Readable.fromWeb(r.body as import('node:stream/web').ReadableStream), tap, createWriteStream(part, { mode: 0o600 }))
      const got = hash.digest('hex')
      const want = r.headers.get('x-backup-sha256') ?? sha256
      if (got !== want) throw new Error('İnen yedeğin sağlama değeri tutmuyor; dosya kaydedilmedi.')
      await rename(part, target)
    } finally {
      await rm(part, { force: true })
    }
  }

  /** Yalnız bizim adlandırdığımız yedeklere dokunur; en yeni KEEP tanesi kalır. */
  private async prune(): Promise<void> {
    const names = (await readdir(this.s.dir)).filter((n) => NAME.test(n)).sort().reverse()
    for (const n of names.slice(KEEP)) await rm(join(this.s.dir, n), { force: true })
  }

  private async finish(p: Partial<LocalBackupState>): Promise<LocalBackupState> {
    const count = await readdir(this.s.dir).then((l) => l.filter((n) => NAME.test(n)).length, () => 0)
    this.set({ ...p, count, lastCheck: this.iso() })
    return this.state()
  }

  private async save(): Promise<void> {
    const tmp = `${this.d.configFile}.tmp`
    await writeFile(tmp, JSON.stringify({ dir: this.s.dir, lastSaved: this.s.lastSaved } satisfies Config, null, 2))
    await rename(tmp, this.d.configFile)
  }

  private set(p: Partial<LocalBackupState>): void {
    this.s = { ...this.s, ...p }
    this.d.onChange(this.state())
  }

  private iso(): string { return (this.d.now?.() ?? new Date()).toISOString() }
}
