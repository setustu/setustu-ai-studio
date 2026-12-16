// Yerel çalışma alanları: kullanıcının seçtiği klasörler ve ajanın bu klasörlerdeki dosya/komut işlemleri.
// Electron'dan bağımsızdır (testlenebilir); ana süreç IPC ve sunucu köprüsünü bunun üstüne kurar.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

export interface WorkspaceInfo { id: string; name: string; path: string }

export class WorkspaceStore {
  private items: WorkspaceInfo[] = []
  private readonly file: string

  constructor(file: string) { this.file = file }

  async load(): Promise<this> {
    try {
      const raw = JSON.parse(await readFile(this.file, 'utf8')) as unknown
      if (Array.isArray(raw)) {
        this.items = raw.filter((w): w is WorkspaceInfo => !!w && typeof w.id === 'string' && typeof w.name === 'string' && typeof w.path === 'string')
      }
    } catch { /* ilk açılış */ }
    return this
  }

  list(): WorkspaceInfo[] { return [...this.items] }
  get(id: string): WorkspaceInfo | undefined { return this.items.find((w) => w.id === id) }

  async add(path: string, name?: string): Promise<WorkspaceInfo> {
    const s = await stat(path)
    if (!s.isDirectory()) throw new Error('Klasör değil')
    const full = await realpath(path)
    const same = this.items.find((w) => w.path === full)
    if (same) return same
    const w = { id: randomUUID(), name: (name?.trim() || basename(full) || full).slice(0, 200), path: full }
    this.items.push(w)
    await this.save()
    return w
  }

  async remove(id: string): Promise<void> {
    this.items = this.items.filter((w) => w.id !== id)
    await this.save()
  }

  async rename(id: string, name: string): Promise<void> {
    const w = this.items.find((x) => x.id === id)
    if (!w || !name.trim()) return
    w.name = name.trim().slice(0, 200)
    await this.save()
  }

  private async save(): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.${process.pid}.tmp`
    await writeFile(tmp, JSON.stringify(this.items, null, 2))
    await rename(tmp, this.file)
  }
}

/** Yolu klasörün içinde tutar; sembolik bağlantıyla dışarı çıkmayı da engeller. */
export async function within(root: string, p: string): Promise<string> {
  if (typeof p !== 'string') throw new Error('Geçersiz yol')
  const full = resolve(root, p || '.')
  const rel = relative(root, full)
  if (rel.startsWith('..') || isAbsolute(rel)) throw new Error(`Çalışma alanı dışında yol: ${p}`)
  // Var olan en yakın üst klasörün gerçek yolu da kökün içinde olmalı.
  let probe = full
  while (!existsSync(probe) && probe !== root) probe = dirname(probe)
  const real = await realpath(probe)
  const realRoot = await realpath(root)
  const r2 = relative(realRoot, real)
  if (r2.startsWith('..') || isAbsolute(r2)) throw new Error(`Çalışma alanı dışında yol: ${p}`)
  return full
}

const SKIP = new Set(['.git', 'node_modules', '.next', 'dist', 'build', '.turbo', '.cache', 'vendor', '__pycache__', '.venv', 'venv', 'target', '.DS_Store', 'coverage'])
const MAX_ENTRIES = 1500

export async function listTree(root: string, p = '', depth = 2): Promise<string> {
  const start = await within(root, p)
  const lines: string[] = []
  const d = Math.max(1, Math.min(4, Math.floor(depth) || 2))
  async function walk(dir: string, level: number, indent: string): Promise<void> {
    if (lines.length >= MAX_ENTRIES) return
    let entries
    try { entries = await readdir(dir, { withFileTypes: true }) } catch { return }
    entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
    for (const e of entries) {
      if (lines.length >= MAX_ENTRIES) { lines.push(`${indent}… (liste kısaltıldı)`); return }
      if (SKIP.has(e.name)) { if (e.isDirectory()) lines.push(`${indent}${e.name}/ (atlandı)`); continue }
      if (e.isDirectory()) {
        lines.push(`${indent}${e.name}/`)
        if (level < d) await walk(join(dir, e.name), level + 1, indent + '  ')
      } else if (e.isFile()) {
        const s = await stat(join(dir, e.name)).catch(() => null)
        lines.push(`${indent}${e.name}${s ? ` (${s.size} B)` : ''}`)
      }
    }
  }
  await walk(start, 1, '')
  const head = relative(root, start).split(sep).join('/') || '.'
  return `${head}\n${lines.join('\n') || '(boş)'}`
}

const MAX_READ = 300_000

export async function readText(root: string, p: string): Promise<string> {
  const full = await within(root, p)
  const s = await stat(full)
  if (!s.isFile()) throw new Error(`Dosya değil: ${p}`)
  const buf = await readFile(full)
  if (buf.subarray(0, 8000).includes(0)) throw new Error(`İkili dosya okunmaz: ${p} (${s.size} bayt)`)
  const text = buf.toString('utf8')
  return text.length > MAX_READ ? `${text.slice(0, MAX_READ)}\n… (dosya ${text.length} karakter, ilk ${MAX_READ} gösterildi)` : text
}

/** Dosyayı yazar; önceki hâli yedek klasörüne kopyalanır. */
export async function writeText(root: string, p: string, content: string, backupDir: string): Promise<string> {
  if (typeof content !== 'string') throw new Error('content metin olmalı')
  const full = await within(root, p)
  const rel = relative(root, full)
  let backed = ''
  if (existsSync(full)) {
    const s = await stat(full)
    if (!s.isFile()) throw new Error(`Dosya değil: ${p}`)
    const dest = join(backupDir, new Date().toISOString().replace(/[:.]/g, '-'), rel)
    await mkdir(dirname(dest), { recursive: true })
    await copyFile(full, dest)
    backed = ' (önceki hâli yedeklendi)'
  }
  await mkdir(dirname(full), { recursive: true })
  await writeFile(full, content)
  return `Yazıldı: ${rel.split(sep).join('/')} (${Buffer.byteLength(content)} bayt)${backed}`
}

export interface ExecResult { exitCode: number; stdout: string; stderr: string; ms: number }

/** Komutu kullanıcının kabuğunda çalıştırır. macOS'ta uygulama Finder'dan açılınca PATH dar olur; giriş kabuğu bunu düzeltir. */
export function shellFor(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, command: string): { file: string; args: string[] } {
  if (platform === 'win32') return { file: 'powershell.exe', args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command] }
  return { file: env.SHELL || '/bin/zsh', args: ['-lc', command] }
}

export function execIn(root: string, command: string, o: { timeoutMs?: number; signal?: AbortSignal; onData?: (chunk: string, stream: 'out' | 'err') => void; env?: NodeJS.ProcessEnv } = {}): Promise<ExecResult> {
  const env = { ...(o.env ?? process.env), TERM: 'dumb', NO_COLOR: '1', CI: '1' }
  const sh = shellFor(process.platform, env, command)
  const t0 = Date.now()
  return new Promise((done, fail) => {
    const child = spawn(sh.file, sh.args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (b: Buffer) => { const t = b.toString(); if (stdout.length < 200_000) stdout += t; o.onData?.(t, 'out') })
    child.stderr.on('data', (b: Buffer) => { const t = b.toString(); if (stderr.length < 50_000) stderr += t; o.onData?.(t, 'err') })
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL') }, o.timeoutMs ?? 120_000)
    o.signal?.addEventListener('abort', () => child.kill('SIGKILL'), { once: true })
    child.on('error', (e) => { clearTimeout(timer); fail(e) })
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      done({ exitCode: code ?? (signal ? 137 : 1), stdout, stderr: timedOut ? `${stderr}\n(süre doldu, durduruldu)` : stderr, ms: Date.now() - t0 })
    })
  })
}
