// Uygulama içi terminal: kullanıcının kendi kabuğu (macOS/Linux: giriş kabuğu, Windows: PowerShell), gerçek
// sözde terminalde (node-pty). Arayüz yeniden yüklenince oturum kopmasın diye son çıktı bellekte tutulur.
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'

export interface PtyLike {
  onData(cb: (d: string) => void): unknown
  onExit(cb: (e: { exitCode: number }) => void): unknown
  write(d: string): void
  resize(cols: number, rows: number): void
  kill(): void
}
export type SpawnPty = (file: string, args: string[], o: { name: string; cols: number; rows: number; cwd: string; env: Record<string, string> }) => PtyLike

export interface TerminalInfo { id: string; title: string; cwd: string; workspaceId: string | null; alive: boolean }
export interface TerminalEvents {
  data(id: string, chunk: string): void
  exit(id: string, code: number): void
}

const MAX_BUFFER = 200_000

interface Session extends TerminalInfo { pty: PtyLike; buffer: string }

export function defaultShell(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): { file: string; args: string[] } {
  if (platform === 'win32') return { file: 'powershell.exe', args: ['-NoLogo'] }
  return { file: env.SHELL || (platform === 'darwin' ? '/bin/zsh' : '/bin/bash'), args: ['-l'] }
}

export class Terminals {
  private readonly sessions = new Map<string, Session>()
  private readonly spawnPty: SpawnPty
  private readonly events: TerminalEvents
  private readonly platform: NodeJS.Platform

  constructor(spawnPty: SpawnPty, events: TerminalEvents, platform: NodeJS.Platform = process.platform) {
    this.spawnPty = spawnPty
    this.events = events
    this.platform = platform
  }

  create(o: { cwd?: string; workspaceId?: string | null; title?: string; cols?: number; rows?: number }): TerminalInfo {
    if (this.sessions.size >= 12) throw new Error('En çok 12 terminal açılabilir')
    const cwd = o.cwd || homedir()
    const env: Record<string, string> = {}
    for (const [k, v] of Object.entries(process.env)) if (typeof v === 'string') env[k] = v
    env.TERM = 'xterm-256color'
    env.COLORTERM = 'truecolor'
    env.TERM_PROGRAM = 'SetustuStudio'
    const sh = defaultShell(this.platform, process.env)
    const pty = this.spawnPty(sh.file, sh.args, { name: 'xterm-256color', cols: clamp(o.cols, 80), rows: clamp(o.rows, 24), cwd, env })
    const id = randomUUID()
    const s: Session = { id, title: o.title || sh.file.split(/[\\/]/).pop() || 'terminal', cwd, workspaceId: o.workspaceId ?? null, alive: true, pty, buffer: '' }
    this.sessions.set(id, s)
    pty.onData((d) => {
      s.buffer = (s.buffer + d).slice(-MAX_BUFFER)
      this.events.data(id, d)
    })
    pty.onExit(({ exitCode }) => {
      s.alive = false
      this.events.exit(id, exitCode)
    })
    return info(s)
  }

  list(): (TerminalInfo & { buffer: string })[] {
    return [...this.sessions.values()].map((s) => ({ ...info(s), buffer: s.buffer }))
  }

  write(id: string, data: string): void {
    const s = this.sessions.get(id)
    if (s?.alive && data.length <= 100_000) s.pty.write(data)
  }

  resize(id: string, cols: number, rows: number): void {
    const s = this.sessions.get(id)
    if (s?.alive) { try { s.pty.resize(clamp(cols, 80), clamp(rows, 24)) } catch { /* kapanmak üzere */ } }
  }

  close(id: string): void {
    const s = this.sessions.get(id)
    if (!s) return
    this.sessions.delete(id)
    if (s.alive) { try { s.pty.kill() } catch { /* zaten kapandı */ } }
  }

  dispose(): void { for (const id of [...this.sessions.keys()]) this.close(id) }
}

const info = (s: Session): TerminalInfo => ({ id: s.id, title: s.title, cwd: s.cwd, workspaceId: s.workspaceId, alive: s.alive })
const clamp = (n: number | undefined, d: number) => (typeof n === 'number' && Number.isFinite(n) ? Math.max(2, Math.min(1000, Math.floor(n))) : d)
