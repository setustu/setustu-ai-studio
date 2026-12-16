// Setüstü AI Gateway'in masaüstü uygulamasındaki yaşam döngüsü: başlatma, hazır olmayı bekleme, durdurma,
// anahtar, model listesi ve bağlantı testi. Electron'a bağımlı değildir (komut ve HTTP dışarıdan verilir).
import type { ChildProcess, SpawnOptions } from 'node:child_process'

export type GatewayStatus = 'stopped' | 'starting' | 'running' | 'error'
export interface GatewayState {
  status: GatewayStatus
  message: string
  url: string | null
  port: number
  maskedKey: string | null
  autostart: boolean
  apiKeySet: boolean
  testing: boolean
}
export interface TestResult { ok: boolean; message: string; reply?: string }

export interface ManagerDeps {
  /** Gateway giriş dosyası (packages/gateway/src/main.ts ya da paketteki gateway.mjs). */
  entry: string
  /** Çalıştırıcı; verilmezse PATH'teki node. Pakette Electron'un kendisi (ELECTRON_RUN_AS_NODE). */
  node?: { command: string; env?: NodeJS.ProcessEnv }
  platform?: NodeJS.Platform
  port: number
  spawn: (cmd: string, args: string[], o: SpawnOptions) => ChildProcess
  readFile: (path: string) => string
  fetch: typeof fetch
  env: NodeJS.ProcessEnv
  home: string
  autostart: boolean
  saveAutostart: (on: boolean) => void
  onChange: (s: GatewayState) => void
  testTimeoutMs?: number
}

const REASONS: Record<string, string> = {
  'port-in-use': 'kapısı kullanımda. Başka bir Gateway (ör. ayrı Setüstü AI Gateway uygulaması) çalışıyor olabilir; onu kapatıp yeniden başlat.',
  'port-denied': 'kapısında dinleme izni yok.',
  'key-file': 'Gateway anahtar dosyası oluşturulamadı ya da okunamadı.',
  'bad-port': 'Geçersiz kapı numarası.',
  listen: 'Gateway dinlemeye başlayamadı.',
}

export function mask(key: string): string {
  return key.length < 12 ? '••••' : `${key.slice(0, 4)}••••••••${key.slice(-4)}`
}

/** Finder'dan açılışta PATH kısa olur; CLI'ların ve Node'un bulunduğu dizinler eklenir. */
export function gatewayPath(home: string, current = '', platform: NodeJS.Platform = process.platform): string {
  if (platform === 'win32') return current
  const dirs = [`${home}/.local/bin`, '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', ...current.split(':')]
  return [...new Set(dirs.filter(Boolean))].join(':')
}

export class GatewayManager {
  private child: ChildProcess | null = null
  private exited: Promise<void> = Promise.resolve()
  private status: GatewayStatus = 'stopped'
  private message = 'Kapalı'
  private url: string | null = null
  private key: string | null = null
  private apiKey: string | null = null
  private autostart: boolean
  private stopping = false
  private test: AbortController | null = null
  private readonly d: ManagerDeps

  constructor(d: ManagerDeps) {
    this.d = d
    this.autostart = d.autostart
  }

  state(): GatewayState {
    return {
      status: this.status, message: this.message, url: this.url, port: this.d.port,
      maskedKey: this.key ? mask(this.key) : null, autostart: this.autostart, apiKeySet: !!this.apiKey, testing: !!this.test,
    }
  }

  /** Servis hazırken anahtar (yalnız ana süreçte kullanılır: panoya kopyalama, bağlantı testi). */
  secret(): string | null { return this.status === 'running' ? this.key : null }

  private set(status: GatewayStatus, message: string) {
    this.status = status
    this.message = message
    this.d.onChange(this.state())
  }

  async start(): Promise<void> {
    // Durdurma sürerken gelen başlatma, önceki süreç kapanınca yapılır.
    if ((this.status === 'starting' || this.status === 'running') && !this.stopping) return
    // Önceki süreç kapanmadan yenisi başlatılmaz.
    await this.exited
    // Aynı anda gelen ikinci başlatma ikinci süreç açmaz.
    if (this.child) return
    this.key = null
    this.url = null
    this.stopping = false
    this.set('starting', 'Başlıyor…')
    const env: NodeJS.ProcessEnv = {
      ...this.d.env,
      PATH: gatewayPath(this.d.home, this.d.env.PATH, this.d.platform),
      ...this.d.node?.env,
      SETUSTU_GATEWAY_PORT: String(this.d.port),
      SETUSTU_GATEWAY_PARENT: '1',
    }
    delete env.OPENAI_API_KEY
    delete env.CODEX_API_KEY
    if (this.apiKey) env.OPENAI_API_KEY = this.apiKey
    const child = this.d.node
      ? this.d.spawn(this.d.node.command, [this.d.entry], { env, cwd: this.d.home, stdio: ['pipe', 'pipe', 'pipe'] })
      : this.d.spawn('/usr/bin/env', ['node', this.d.entry], { env, cwd: this.d.home, stdio: ['pipe', 'pipe', 'pipe'] })
    this.child = child
    let reason = ''
    let out = ''
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (s: string) => {
      // Satır parçalı ya da birleşik gelebilir; tam satırlar işlenir.
      out += s
      let i: number
      while ((i = out.indexOf('\n')) >= 0) {
        const line = out.slice(0, i).trim()
        out = out.slice(i + 1)
        this.ready(line)
      }
    })
    let err = ''
    child.stderr?.setEncoding('utf8')
    child.stderr?.on('data', (s: string) => {
      err = (err + s).slice(-2000)
      const m = /GATEWAY_ERROR (\S+)/.exec(err)
      if (m) reason = m[1]!
    })
    child.stdin?.on('error', () => {})
    this.exited = new Promise<void>((resolve) => {
      const done = (code: number | null, spawnError?: Error) => {
        if (this.child === child) this.child = null
        this.key = null
        this.url = null
        this.cancelTest()
        if (this.stopping) this.set('stopped', 'Kapalı')
        else if (spawnError || code === 127) this.set('error', 'Node.js bulunamadı. Node.js 22.18 ya da üstünü kur (ör. brew install node).')
        else if (reason) this.set('error', `${reason.startsWith('port') ? `${this.d.port} ` : ''}${REASONS[reason] ?? 'Gateway başlatılamadı.'}`)
        else if (this.status === 'running') this.set('error', 'Gateway beklenmedik şekilde kapandı.')
        else this.set('error', `Gateway başlatılamadı (çıkış kodu ${code ?? '?'}). Node.js sürümü TypeScript dosyalarını çalıştıramıyor olabilir (22.18+ gerekir).`)
        resolve()
      }
      child.once('error', (e) => done(null, e))
      child.once('exit', (code) => done(code))
    })
  }

  private ready(line: string) {
    const m = /^(http:\/\/127\.0\.0\.1:\d+\/v1) (\/.+)$/.exec(line)
    if (!m || this.status !== 'starting') return
    try {
      const key = this.d.readFile(m[2]!).trim()
      if (!/^[0-9a-f]{64}$/.test(key)) throw new Error('bad key')
      this.key = key
      this.url = m[1]!
      this.set('running', 'Çalışıyor')
    } catch {
      this.set('error', 'Gateway anahtar dosyası okunamadı.')
      this.child?.kill('SIGTERM')
    }
  }

  async stop(): Promise<void> {
    this.cancelTest()
    const child = this.child
    if (!child) { if (this.status !== 'stopped') this.set('stopped', 'Kapalı'); return }
    this.stopping = true
    child.kill('SIGTERM')
    const t = setTimeout(() => child.kill('SIGKILL'), 3000)
    await this.exited
    clearTimeout(t)
  }

  /** Uygulama kapanırken: beklemeden sonlandırır. */
  kill() {
    this.stopping = true
    this.cancelTest()
    this.child?.kill('SIGTERM')
  }

  setAutostart(on: boolean) {
    this.autostart = on
    this.d.saveAutostart(on)
    this.d.onChange(this.state())
  }

  /** OpenAI API anahtarı yalnız bu oturumda bellekte tutulur; servis dururken değiştirilir, başlatınca uygulanır. */
  setApiKey(key: string | null): boolean {
    if (this.status === 'starting' || this.status === 'running') return false
    const k = key?.trim() ?? ''
    this.apiKey = k ? k : null
    this.d.onChange(this.state())
    return true
  }

  async models(): Promise<string[]> {
    const key = this.secret()
    if (!key || !this.url) return []
    try {
      const r = await this.d.fetch(`${this.url}/models`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5000) })
      if (!r.ok) return []
      const data = (await r.json()) as { data?: Array<{ id?: unknown }> }
      return (data.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === 'string')
    } catch {
      return []
    }
  }

  cancelTest() {
    if (!this.test) return
    this.test.abort()
    this.test = null
    this.d.onChange(this.state())
  }

  /** Gerçek Gateway yolundan "Reply only OK" gönderir. Servisin çalışması ile sağlayıcının yanıtı ayrı raporlanır. */
  async runTest(model: string): Promise<TestResult> {
    const key = this.secret()
    if (!key || !this.url) return { ok: false, message: 'Gateway çalışmıyor. Önce başlat.' }
    if (this.test) return { ok: false, message: 'Bir test zaten sürüyor.' }
    const controller = new AbortController()
    this.test = controller
    this.d.onChange(this.state())
    const timeout = AbortSignal.timeout(this.d.testTimeoutMs ?? 190_000)
    try {
      const r = await this.d.fetch(`${this.url}/chat/completions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Reply only OK' }] }),
        signal: AbortSignal.any([controller.signal, timeout]),
      })
      const body = (await r.json().catch(() => null)) as { choices?: Array<{ message?: { content?: unknown } }>; error?: { message?: unknown } } | null
      const reply = body?.choices?.[0]?.message?.content
      if (r.status === 200 && typeof reply === 'string' && reply.trim()) {
        return { ok: true, message: `Gateway çalışıyor ve ${model} yanıt verdi.`, reply: reply.trim().slice(0, 200) }
      }
      const detail = typeof body?.error?.message === 'string' ? body.error.message : `HTTP ${r.status}`
      if (r.status === 429 && detail === 'One request at a time') return { ok: false, message: 'Gateway meşgul: başka bir istek yanıt bekliyor. Biraz sonra yeniden dene.' }
      if (r.status === 401 || r.status === 403) return { ok: false, message: 'Gateway isteği reddetti (anahtar ya da adres uyuşmuyor). Gateway\'i yeniden başlat.' }
      return { ok: false, message: `Gateway çalışıyor ama sağlayıcı yanıt vermedi: ${detail}` }
    } catch {
      if (controller.signal.aborted) return { ok: false, message: 'Test iptal edildi.' }
      if (timeout.aborted) return { ok: false, message: 'Sağlayıcı 190 saniyede yanıt vermedi.' }
      return { ok: false, message: 'Gateway\'e ulaşılamadı. Durumu kontrol edip yeniden başlat.' }
    } finally {
      if (this.test === controller) { this.test = null; this.d.onChange(this.state()) }
    }
  }
}
