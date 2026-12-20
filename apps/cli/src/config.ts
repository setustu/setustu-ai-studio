// CLI ayarları: sunucu adresi, oturum anahtarı ve bu kurulumun cihaz kimliği.
// Dosya yalnız kullanıcıya açık (0600) yazılır. SETUSTU_API / SETUSTU_TOKEN ortam değişkenleri dosyanın önüne geçer.
import { randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const DEFAULT_API = 'https://studio.esensogutma.com'

export interface Config { api: string; token: string | null; email: string | null; device: string }

/** Ayar klasörü: Windows'ta %APPDATA%\setustu, diğerlerinde $XDG_CONFIG_HOME/setustu ya da ~/.config/setustu. */
export function configDir(env: NodeJS.ProcessEnv = process.env, platform = process.platform): string {
  if (env.SETUSTU_HOME) return env.SETUSTU_HOME
  if (platform === 'win32' && env.APPDATA) return join(env.APPDATA, 'setustu')
  return join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'setustu')
}

export const normApi = (u: string) => {
  const s = u.trim().replace(/\/+$/, '')
  if (!/^https?:\/\/[^\s/]+/.test(s)) throw new Error(`Geçersiz sunucu adresi: ${u}`)
  return s
}

export class ConfigFile {
  readonly file: string
  private readonly env: NodeJS.ProcessEnv
  constructor(dir: string = configDir(), env: NodeJS.ProcessEnv = process.env) {
    this.file = join(dir, 'cli.json')
    this.env = env
  }

  async read(): Promise<Config> {
    let c: Partial<Config> = {}
    try { c = JSON.parse(await readFile(this.file, 'utf8')) as Partial<Config> } catch { /* ilk kullanım */ }
    const fresh = typeof c.device !== 'string' || !c.device
    const cfg: Config = {
      api: normApi(this.env.SETUSTU_API || (typeof c.api === 'string' ? c.api : DEFAULT_API)),
      token: this.env.SETUSTU_TOKEN || (typeof c.token === 'string' ? c.token : null),
      email: typeof c.email === 'string' ? c.email : null,
      device: fresh ? `cli-${randomUUID()}` : c.device!,
    }
    if (fresh) await this.write({ ...c, device: cfg.device })
    return cfg
  }

  async write(patch: Partial<Config>): Promise<void> {
    let c: Partial<Config> = {}
    try { c = JSON.parse(await readFile(this.file, 'utf8')) as Partial<Config> } catch { /* yok */ }
    const next = { ...c, ...patch }
    await mkdir(dirname(this.file), { recursive: true, mode: 0o700 })
    const tmp = `${this.file}.${process.pid}.tmp`
    await writeFile(tmp, JSON.stringify(next, null, 2), { mode: 0o600 })
    await rename(tmp, this.file)
    await chmod(this.file, 0o600).catch(() => {})
  }
}

/** Oturum anahtarını her isteğe ekleyen fetch. */
export function authedFetch(token: string | null, base: typeof fetch = fetch): typeof fetch {
  return ((input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    if (token) headers.set('authorization', `Bearer ${token}`)
    if (!headers.has('user-agent')) headers.set('user-agent', 'setustu-cli')
    return base(input, { ...init, headers })
  }) as typeof fetch
}
