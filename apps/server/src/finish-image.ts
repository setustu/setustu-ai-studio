// Üretilen görseli paylaşıma hazırlar: ölçüye kırpar ve gerçek logoyu üstüne koyar.
// Görsel modelleri logoyu birebir çizemez; bu yüzden logo dosyadan bindirilir.
// Sunucu imajındaki ImageMagick (convert) ve librsvg (rsvg-convert) kullanılır.
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { FinishJob, ImageFinisher } from '@setustu/agent'

const run = promisify(execFile)
export type Exec = (cmd: string, args: string[]) => Promise<unknown>
const exec: Exec = (cmd, args) => run(cmd, args, { timeout: 60_000 })

/** Logonun türü içeriğinden anlaşılır; uzantıya ve sunucunun beyanına güvenilmez. */
export function logoKind(b: Uint8Array): 'svg' | 'png' | 'jpeg' | 'webp' | null {
  const h = Buffer.from(b.subarray(0, 1024))
  if (h.subarray(0, 4).toString('hex') === '89504e47') return 'png'
  if (h.subarray(0, 3).toString('hex') === 'ffd8ff') return 'jpeg'
  if (h.subarray(0, 4).toString('latin1') === 'RIFF' && h.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp'
  return /<svg[\s>]/i.test(Buffer.from(b.subarray(0, 8192)).toString('utf8')) ? 'svg' : null
}

const GRAVITY = { 'ust-orta': 'north', 'ust-sol': 'northwest', 'ust-sag': 'northeast', 'alt-orta': 'south', 'alt-sol': 'southwest', 'alt-sag': 'southeast' } as const

/** ImageMagick argümanları. Kenar boşluğu genişliğin %6'sı, logo kutusu genişliğin %40'ı ve yüksekliğin %10'u. */
export function finishArgs(job: Pick<FinishJob, 'format' | 'postSize' | 'logoPosition'>, base: string, logo: string | null, size: { w: number; h: number }, out: string): string[] {
  const margin = Math.round(size.w * 0.06)
  const pos = job.logoPosition ?? 'ust-orta'
  return [
    base,
    ...(job.postSize ? ['-resize', `${job.postSize}^`, '-gravity', 'center', '-extent', job.postSize] : []),
    ...(logo ? [
      '(', logo, '-resize', `${Math.round(size.w * 0.4)}x${Math.round(size.h * 0.1)}`, ')',
      '-gravity', GRAVITY[pos], '-geometry', `+${pos.endsWith('orta') ? 0 : margin}+${margin}`, '-composite',
    ] : []),
    ...(job.format === 'jpeg' ? ['-quality', '92'] : []), out,
  ]
}

/** Kaynak görselin ölçüsü PNG/JPEG başlığından okunur. */
export function imageSize(b: Uint8Array): { w: number; h: number } {
  const v = Buffer.from(b)
  if (v.subarray(0, 4).toString('hex') === '89504e47') return { w: v.readUInt32BE(16), h: v.readUInt32BE(20) }
  for (let i = 2; i + 9 < v.length && v[i] === 0xff;) {
    const m = v[i + 1]!
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: v.readUInt16BE(i + 5), w: v.readUInt16BE(i + 7) }
    i += 2 + v.readUInt16BE(i + 2)
  }
  throw new Error('Görselin ölçüsü okunamadı')
}

/** Ajanın bakacağı kopya: en çok 1200x1500, JPEG. Saydam zemin griye oturur; beyaz ve koyu yazı da görünür. */
export function imagePreview(e: Exec = exec): (bytes: Uint8Array) => Promise<Uint8Array> {
  return async (bytes) => {
    const kind = logoKind(bytes)
    if (kind !== 'png' && kind !== 'jpeg') throw new Error('Görsel PNG ya da JPEG değil')
    const tmp = await mkdtemp(join(tmpdir(), 'onizleme-'))
    try {
      const src = join(tmp, 'kaynak')
      const out = join(tmp, 'kucuk')
      await writeFile(src, bytes)
      await e('convert', [`${kind}:${src}`, '-background', '#808080', '-flatten', '-resize', '1200x1500>', '-quality', '85', `jpeg:${out}`])
      return await readFile(out)
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  }
}

export function imageFinisher(e: Exec = exec): ImageFinisher {
  return async (job) => {
    const kind = job.logo ? logoKind(job.logo) : null
    if (job.logo && !kind) throw new Error('Logo SVG, PNG, JPEG ya da WebP olmalı')
    const [w, h] = job.postSize ? job.postSize.split('x').map(Number) as [number, number] : [0, 0]
    const size = w ? { w, h } : imageSize(job.bytes)
    const tmp = await mkdtemp(join(tmpdir(), 'post-'))
    try {
      const src = join(tmp, 'zemin')
      await writeFile(src, job.bytes)
      let logo: string | null = null
      if (job.logo) {
        const raw = join(tmp, `logo.${kind}`)
        await writeFile(raw, job.logo)
        logo = `${kind}:${raw}`
        if (kind === 'svg') {
          const png = join(tmp, 'logo-cizim.png')
          await e('rsvg-convert', ['--keep-aspect-ratio', '-w', '1600', raw, '-o', png])
          logo = `png:${png}`
        }
      }
      const out = join(tmp, 'sonuc')
      const srcKind = logoKind(job.bytes) === 'png' ? 'png' : 'jpeg'
      await e('convert', finishArgs(job, `${srcKind}:${src}`, logo, size, `${job.format}:${out}`))
      return await readFile(out)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('Bu ortamda görsel birleştirme aracı (ImageMagick) kurulu değil')
      throw err
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  }
}
