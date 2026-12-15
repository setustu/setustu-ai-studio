// Sürümlü iş dosyaları. Güncel dosya kendi yolunda durur (betikler onu görür);
// her yazım ayrıca .studio/versions/<yol>/<n> olarak saklanır.
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { FileEntry } from '@setustu/shared'

export const META_DIR = '.studio'
const VERSIONS = join(META_DIR, 'versions')

/** Yolu iş klasörünün içinde tutar; dışarı çıkan veya iç kayıt klasörüne giden yol hata verir. */
export function inside(root: string, p: string): string {
  const full = resolve(root, p)
  const rel = relative(root, full)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error(`İş klasörü dışında yol: ${p}`)
  if (rel === META_DIR || rel.startsWith(META_DIR + sep)) throw new Error(`Ayrılmış klasör: ${p}`)
  return full
}

async function versionsOf(root: string, rel: string): Promise<number[]> {
  try {
    return (await readdir(join(root, VERSIONS, rel)))
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0)
      .sort((a, b) => a - b)
  } catch {
    return []
  }
}

export async function writeVersioned(root: string, p: string, content: string | Uint8Array): Promise<{ path: string; version: number; bytes: number }> {
  const full = inside(root, p)
  const rel = relative(root, full).split(sep).join('/')
  const prev = await versionsOf(root, rel)
  const version = (prev.at(-1) ?? 0) + 1
  const vdir = join(root, VERSIONS, rel)
  await mkdir(dirname(full), { recursive: true })
  await mkdir(vdir, { recursive: true })
  await writeFile(join(vdir, String(version)), content)
  await writeFile(full, content)
  return { path: rel, version, bytes: typeof content === 'string' ? Buffer.byteLength(content) : content.byteLength }
}

/** İş klasöründeki dosyalar (iç kayıt klasörü hariç). Betiklerin ürettiği dosyalar sürüm 1 sayılır. */
export async function listFiles(root: string): Promise<FileEntry[]> {
  const out: FileEntry[] = []
  async function walk(dir: string): Promise<void> {
    let entries
    try { entries = await readdir(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const full = join(dir, e.name)
      const rel = relative(root, full).split(sep).join('/')
      if (rel === META_DIR) continue
      if (e.isDirectory()) { await walk(full); continue }
      if (!e.isFile()) continue
      const s = await stat(full)
      const versions = await versionsOf(root, rel)
      out.push({ path: rel, version: versions.at(-1) ?? 1, bytes: s.size, updatedAt: s.mtime.toISOString() })
    }
  }
  await walk(root)
  return out.sort((a, b) => a.path.localeCompare(b.path))
}

/** Dosyanın güncel hali ya da istenen sürümü. */
export async function readVersion(root: string, p: string, version?: number): Promise<Buffer> {
  const full = inside(root, p)
  if (version === undefined) return readFile(full)
  if (!Number.isInteger(version) || version < 1) throw new Error(`Geçersiz sürüm: ${version}`)
  const rel = relative(root, full)
  return readFile(join(root, VERSIONS, rel, String(version)))
}
