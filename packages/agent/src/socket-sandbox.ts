// Sunucudaki kum havuzu: betikler ağsız, verisiz ayrı bir konteynerde çalışır (deploy/kum/runner.py).
// Yalnız işin dosyaları ve skill klasörü Unix soketinden yollanır; değişen dosyalar geri yazılır.
import { connect } from 'node:net'
import { readdir, readFile, rm, stat } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { inside, META_DIR, writeVersioned } from './files.ts'
import { UNAVAILABLE } from './sandbox.ts'
import type { Sandbox, SandboxResult } from './tools.ts'

export interface SocketSandboxOptions {
  path: string
  timeoutMs?: number
  /** Sırada bekleme dahil en uzun yanıt süresi. */
  waitMs?: number
  /** Tek çalıştırmada yollanan dosyaların toplam sınırı. */
  maxBytes?: number
}

interface Reply extends SandboxResult { changed: Record<string, string>; deleted: string[]; skipped: string[]; error?: string }

/** Klasördeki normal dosyalar (bağlantılar izlenmez), küçükten büyüğe sınıra kadar. */
async function pack(root: string, maxBytes: number): Promise<{ files: Record<string, string>; left: string[]; bytes: number }> {
  const found: Array<{ rel: string; full: string; size: number }> = []
  async function walk(dir: string): Promise<void> {
    for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const full = join(dir, e.name)
      const rel = relative(root, full).split(sep).join('/')
      if (rel === META_DIR || e.name === '__pycache__') continue
      if (e.isDirectory()) await walk(full)
      else if (e.isFile()) found.push({ rel, full, size: (await stat(full)).size })
    }
  }
  await walk(root)
  found.sort((a, b) => a.size - b.size)
  const files: Record<string, string> = {}
  const left: string[] = []
  let bytes = 0
  for (const f of found) {
    if (bytes + f.size > maxBytes) { left.push(f.rel); continue }
    bytes += f.size
    files[f.rel] = (await readFile(f.full)).toString('base64')
  }
  return { files, left, bytes }
}

function request(path: string, body: string, waitMs: number): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const s = connect(path)
    const parts: Buffer[] = []
    const timer = setTimeout(() => s.destroy(new Error('Kum havuzu yanıt vermedi')), waitMs)
    s.on('connect', () => s.end(body))
    s.on('data', (b: Buffer) => parts.push(b))
    s.on('error', (e) => { clearTimeout(timer); reject(e) })
    s.on('close', () => {
      clearTimeout(timer)
      try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8')) as Reply) } catch { reject(new Error('Kum havuzu yanıtı okunamadı')) }
    })
  })
}

const down = (e: unknown) => ['ENOENT', 'ECONNREFUSED', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')

export function socketSandbox(o: SocketSandboxOptions): Sandbox {
  const maxBytes = o.maxBytes ?? 32 * 1024 * 1024
  async function run(jobDir: string, argv: string[], skillDir?: string): Promise<SandboxResult> {
    const skill = skillDir ? await pack(skillDir, maxBytes) : { files: {}, left: [], bytes: 0 }
    const work = await pack(jobDir, maxBytes - skill.bytes)
    let r: Reply
    try {
      r = await request(o.path, JSON.stringify({ argv, timeoutMs: o.timeoutMs ?? 60_000, work: work.files, skill: skill.files }), o.waitMs ?? 200_000)
    } catch (e) {
      if (down(e)) return { exitCode: 127, stdout: '', stderr: UNAVAILABLE }
      throw e
    }
    if (r.error) throw new Error(`Kum havuzu: ${r.error}`)
    // Yanıt güvenilmez: her yol iş klasöründe kalmalı, yalnız yolladığımız dosya silinebilir.
    const notes = [...work.left, ...skill.left].map((p) => `${p}: çok büyük, kum havuzuna yollanmadı`)
    for (const [rel, data] of Object.entries(r.changed ?? {})) {
      try { await writeVersioned(jobDir, rel, Buffer.from(data, 'base64')) } catch (e) { notes.push(`${rel}: kaydedilmedi (${(e as Error).message})`) }
    }
    for (const rel of r.deleted ?? []) if (Object.hasOwn(work.files, rel)) await rm(inside(jobDir, rel), { force: true })
    for (const rel of r.skipped ?? []) notes.push(`${rel}: geri alınmadı (boyut ya da dosya türü)`)
    return { exitCode: r.exitCode, stdout: r.stdout, stderr: notes.length ? `${r.stderr}\n${notes.slice(0, 20).join('\n')}` : r.stderr }
  }
  return {
    run: (r) => run(r.jobDir, ['python3', `/skill/scripts/${r.script}`, ...r.args], r.skillDir),
    exec: (r) => run(r.jobDir, ['sh', '-c', r.command]),
  }
}
