// Model sağlayıcı hesaplarını (Claude, ChatGPT) arayüzden bağlar. Ağ geçidi bu CLI oturumlarını kullanır.
// Giriş, CLI'ın kendi akışıyla yapılır: Claude bir bağlantı verip kod bekler, ChatGPT cihaz kodu verir.
// Belirteçler CLI'ın kendi dosyalarında kalır; bu modül onları okumaz ve istemciye göndermez.
import { spawn as nodeSpawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export type Provider = 'claude' | 'chatgpt'
export const PROVIDERS: Provider[] = ['claude', 'chatgpt']

export interface AccountStatus {
  provider: Provider
  connected: boolean
  /** Ör. "claude.ai aboneliği" ya da "ChatGPT". */
  method: string | null
  expiresAt: string | null
}

export interface LoginFlow {
  provider: Provider
  state: 'waiting' | 'checking' | 'done' | 'failed'
  url: string | null
  /** ChatGPT: OpenAI sayfasına girilecek tek kullanımlık kod. */
  userCode: string | null
  /** Claude: tarayıcıda çıkan kodun Studio'ya yapıştırılması gerekir. */
  needsCode: boolean
  message: string | null
}

type Spawn = (cmd: string, args: string[], opts: { env: NodeJS.ProcessEnv }) => ChildProcessWithoutNullStreams

export interface AccountsDeps {
  env?: NodeJS.ProcessEnv
  spawn?: Spawn
  /** Ağ geçidiyle aynı Claude yapılandırma klasörü. */
  claudeDir?: string
  /** Bağlantı ve kodun çıktıda görünmesi için en çok bekleme (ms). */
  startTimeoutMs?: number
  /** Açık kalan giriş akışının ömrü (ms). */
  flowTtlMs?: number
}

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g
export const clean = (s: string) => s.replace(ANSI, '')

export function parseClaude(out: string): { url: string | null } {
  return { url: clean(out).match(/https:\/\/\S+/)?.[0] ?? null }
}

export function parseCodex(out: string): { url: string | null; userCode: string | null } {
  const t = clean(out)
  return {
    url: t.match(/https:\/\/auth\.openai\.com\/\S+/)?.[0] ?? null,
    userCode: t.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4,6}\b/)?.[0] ?? null,
  }
}

/** Windows'ta CLI'lar .exe olarak PATH'te aranır (kabuk kullanılmaz). */
function resolve(cmd: string, env: NodeJS.ProcessEnv): string {
  if (process.platform !== 'win32') return cmd
  for (const dir of (env.PATH ?? env.Path ?? '').split(';').filter(Boolean)) {
    const f = join(dir, `${cmd}.exe`)
    if (existsSync(f)) return f
  }
  return cmd
}

interface Running { flow: LoginFlow; child: ChildProcessWithoutNullStreams; out: string; timer: NodeJS.Timeout }

export class Accounts {
  private readonly env: NodeJS.ProcessEnv
  private readonly spawnImpl: Spawn
  private readonly startTimeoutMs: number
  private readonly flowTtlMs: number
  private readonly flows = new Map<Provider, Running>()

  constructor(d: AccountsDeps = {}) {
    const base = d.env ?? process.env
    this.env = { ...base, CLAUDE_CONFIG_DIR: d.claudeDir ?? base.SETUSTU_CLAUDE_DIR ?? join(base.HOME ?? homedir(), '.setustu-claude'), NO_COLOR: '1' }
    this.spawnImpl = d.spawn ?? ((cmd, args, o) => nodeSpawn(resolve(cmd, o.env), args, { env: o.env, stdio: ['pipe', 'pipe', 'pipe'] }))
    this.startTimeoutMs = d.startTimeoutMs ?? 20_000
    this.flowTtlMs = d.flowTtlMs ?? 15 * 60_000
  }

  /** Komutu çalıştırır; çıktıyı ve çıkış kodunu döner. Komut yoksa code -1. */
  private run(cmd: string, args: string[], timeoutMs = 15_000): Promise<{ code: number; out: string }> {
    return new Promise((done) => {
      let out = ''
      let child: ChildProcessWithoutNullStreams
      try { child = this.spawnImpl(cmd, args, { env: this.env }) } catch (e) { return done({ code: -1, out: (e as Error).message }) }
      const timer = setTimeout(() => child.kill(), timeoutMs)
      child.stdout.on('data', (b: Buffer) => { out += b.toString() })
      child.stderr.on('data', (b: Buffer) => { out += b.toString() })
      child.on('error', (e) => { clearTimeout(timer); done({ code: -1, out: e.message }) })
      child.on('close', (code) => { clearTimeout(timer); done({ code: code ?? -1, out }) })
      child.stdin.end()
    })
  }

  async status(p: Provider): Promise<AccountStatus> {
    if (p === 'claude') {
      const r = await this.run('claude', ['auth', 'status'])
      try {
        const j = JSON.parse(clean(r.out).slice(clean(r.out).indexOf('{'))) as { loggedIn?: boolean; authMethod?: string; loginExpiresAt?: string }
        const connected = j.loggedIn === true
        return { provider: p, connected, method: connected ? (j.authMethod === 'claude.ai' ? 'claude.ai aboneliği' : j.authMethod ?? null) : null, expiresAt: connected ? j.loginExpiresAt ?? null : null }
      } catch {
        return { provider: p, connected: false, method: null, expiresAt: null }
      }
    }
    const r = await this.run('codex', ['login', 'status'])
    const t = clean(r.out)
    const connected = r.code === 0 && /logged in/i.test(t)
    return { provider: p, connected, method: connected ? (/chatgpt/i.test(t) ? 'ChatGPT' : 'API anahtarı') : null, expiresAt: null }
  }

  list(): Promise<AccountStatus[]> { return Promise.all(PROVIDERS.map((p) => this.status(p))) }

  flow(p: Provider): LoginFlow | null { return this.flows.get(p)?.flow ?? null }

  private stop(p: Provider): void {
    const r = this.flows.get(p)
    if (!r) return
    clearTimeout(r.timer)
    if (r.child.exitCode === null) r.child.kill()
    this.flows.delete(p)
  }

  cancel(p: Provider): void { this.stop(p) }

  /** Giriş akışını başlatır; bağlantı (ve ChatGPT için kod) görünene kadar bekler. */
  start(p: Provider): Promise<LoginFlow> {
    this.stop(p)
    const args = p === 'claude' ? ['auth', 'login'] : ['login', '--device-auth']
    let child: ChildProcessWithoutNullStreams
    try { child = this.spawnImpl(p === 'claude' ? 'claude' : 'codex', args, { env: this.env }) } catch (e) {
      return Promise.resolve({ provider: p, state: 'failed', url: null, userCode: null, needsCode: false, message: `Giriş başlatılamadı: ${(e as Error).message}` })
    }
    const flow: LoginFlow = { provider: p, state: 'waiting', url: null, userCode: null, needsCode: p === 'claude', message: null }
    const run: Running = { flow, child, out: '', timer: setTimeout(() => { flow.state = 'failed'; flow.message = 'Giriş süresi doldu. Yeniden başlat.'; this.stop(p) }, this.flowTtlMs) }
    this.flows.set(p, run)
    return new Promise((done) => {
      let answered = false
      const answer = () => { if (!answered) { answered = true; clearTimeout(wait); done({ ...flow }) } }
      const wait = setTimeout(() => {
        if (!flow.url) { flow.state = 'failed'; flow.message = 'Giriş bağlantısı alınamadı.'; this.stop(p) }
        answer()
      }, this.startTimeoutMs)
      const onData = (b: Buffer) => {
        run.out += b.toString()
        if (p === 'claude') flow.url ??= parseClaude(run.out).url
        else { const c = parseCodex(run.out); flow.url ??= c.url; flow.userCode ??= c.userCode }
        if (flow.url && (p === 'claude' || flow.userCode)) answer()
      }
      child.stdout.on('data', onData)
      child.stderr.on('data', onData)
      child.on('error', (e) => { flow.state = 'failed'; flow.message = e.message.includes('ENOENT') ? `${p === 'claude' ? 'Claude' : 'Codex'} komut satırı aracı bu sunucuda kurulu değil.` : e.message; answer() })
      child.on('close', (code) => {
        clearTimeout(run.timer)
        if (flow.state === 'failed') return answer()
        flow.state = code === 0 ? 'done' : 'failed'
        flow.message = code === 0 ? 'Hesap bağlandı.' : lastLine(run.out) ?? 'Giriş tamamlanamadı.'
        answer()
      })
    })
  }

  /** Claude: tarayıcıdaki kodu CLI'a verir ve sonucu bekler. */
  submitCode(code: string, timeoutMs = 60_000): Promise<LoginFlow> {
    const r = this.flows.get('claude')
    if (!r || r.flow.state !== 'waiting') return Promise.resolve({ provider: 'claude', state: 'failed', url: null, userCode: null, needsCode: true, message: 'Açık bir Claude girişi yok. Yeniden başlat.' })
    const value = code.trim()
    if (!value || /\s/.test(value) || value.length > 500) return Promise.resolve({ ...r.flow, message: 'Kod geçersiz görünüyor. Sayfadaki kodu olduğu gibi yapıştır.' })
    r.flow.state = 'checking'
    return new Promise((done) => {
      const t = setTimeout(() => { r.flow.state = 'failed'; r.flow.message = 'Claude yanıt vermedi. Yeniden dene.'; this.stop('claude'); done({ ...r.flow }) }, timeoutMs)
      const settle = () => { clearTimeout(t); done({ ...r.flow }) }
      r.child.on('close', settle)
      // Yanlış kodda CLI kapanmadan hata yazabilir; beklemeden bildir.
      const before = r.out.length
      const watch = () => {
        const after = clean(r.out.slice(before))
        if (/error|invalid|failed|hata/i.test(after) && r.flow.state === 'checking') {
          r.flow.state = 'failed'
          r.flow.message = lastLine(after) ?? 'Kod kabul edilmedi.'
          r.child.removeListener('close', settle)
          this.stop('claude')
          settle()
        }
      }
      r.child.stdout.on('data', watch)
      r.child.stderr.on('data', watch)
      r.child.stdin.write(value + '\n')
    })
  }

  logout(p: Provider): Promise<AccountStatus> {
    this.stop(p)
    return this.run(p === 'claude' ? 'claude' : 'codex', p === 'claude' ? ['auth', 'logout'] : ['logout']).then(() => this.status(p))
  }

  dispose(): void { for (const p of PROVIDERS) this.stop(p) }
}

function lastLine(out: string): string | null {
  const lines = clean(out).split('\n').map((l) => l.trim()).filter(Boolean)
  return lines.at(-1)?.slice(0, 200) ?? null
}

export const isProvider = (s: string): s is Provider => (PROVIDERS as string[]).includes(s)
