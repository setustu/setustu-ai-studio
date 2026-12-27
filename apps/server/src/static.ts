// Paketlenmiş masaüstü sürümünde arayüzün dışa aktarılmış dosyalarını (next export) aynı kökenden sunar.
// /ayarlar -> ayarlar.html ya da ayarlar/index.html; dizin dışına çıkan yollar reddedilir.
// Dosyalar akış olarak gönderilir (120 MB'lık paketler belleğe alınmaz); tek aralıklı Range desteklenir.
import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { extname, join, normalize, resolve, sep } from 'node:path'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.webp': 'image/webp', '.map': 'application/json',
  '.yml': 'text/yaml; charset=utf-8', '.exe': 'application/octet-stream', '.dmg': 'application/x-apple-diskimage', '.zip': 'application/zip',
}

/** "bytes=a-b", "bytes=a-" ya da "bytes=-n"; birden çok aralık ya da geçersizse null (tam dosya). */
export function parseRange(header: string | undefined, size: number): { start: number; end: number } | 'unsatisfiable' | null {
  const m = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null
  if (!m || (m[1] === '' && m[2] === '')) return null
  let start: number, end: number
  if (m[1] === '') { start = Math.max(0, size - Number(m[2])); end = size - 1 }
  else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1) }
  if (start >= size || start > end) return 'unsatisfiable'
  return { start, end }
}

export function staticFiles(root: string) {
  const base = resolve(root)
  const isFile = async (p: string) => (await stat(p).catch(() => null))?.isFile() ?? false
  return async (pathname: string, range?: string): Promise<Response | null> => {
    let rel: string
    try { rel = decodeURIComponent(pathname) } catch { return null }
    const target = resolve(base, normalize(`.${rel}`))
    if (target !== base && !target.startsWith(base + sep)) return null
    const tries = rel.endsWith('/') ? [join(target, 'index.html')] : [target, `${target}.html`, join(target, 'index.html')]
    for (const file of tries) {
      if (!(await isFile(file))) continue
      const type = TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream'
      const cache = file.includes(`${sep}_next${sep}static${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache'
      const size = (await stat(file)).size
      const headers: Record<string, string> = { 'content-type': type, 'cache-control': cache, 'accept-ranges': 'bytes' }
      const want = parseRange(range, size)
      if (want === 'unsatisfiable') return new Response(null, { status: 416, headers: { ...headers, 'content-range': `bytes */${size}` } })
      const part = want ?? { start: 0, end: size - 1 }
      const body = size === 0 ? null : (Readable.toWeb(createReadStream(file, part)) as ReadableStream)
      headers['content-length'] = String(size === 0 ? 0 : part.end - part.start + 1)
      if (want) headers['content-range'] = `bytes ${part.start}-${part.end}/${size}`
      return new Response(body, { status: want ? 206 : 200, headers })
    }
    const notFound = join(base, '404.html')
    return (await isFile(notFound)) ? new Response(await readFile(notFound), { status: 404, headers: { 'content-type': TYPES['.html']! } }) : null
  }
}
