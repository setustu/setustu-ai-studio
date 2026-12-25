// Görsel büyütme aracı: kullanıcının açık masaüstü uygulamasındaki Upscayl'a yollar. İş klasöründeki görsel
// uygulamaya gönderilip geri alınır; yerel çalışma alanındaki görsel bilgisayardan çıkmaz.
import { posix } from 'node:path'
import { readVersion, writeVersioned, type Tool } from '@setustu/agent'
import type { LocalWorkspaces } from './workspaces.ts'

export const MAX_UPSCALE_INPUT = 30_000_000
const STYLES = ['fotograf', 'cizim', 'hizli']

export interface UpscaleHost {
  ws: LocalWorkspaces
  owner: string
  jobDir: string
  /** Yerel klasörde çalışan işin alanı. */
  workspace?: string
  signal?: AbortSignal
  onWrite?: (f: { path: string; version: number; bytes: number }) => void
  /** Ajanın bakacağı küçük JPEG. */
  preview?: (bytes: Uint8Array) => Promise<Uint8Array>
}

export function upscaleTool(h: UpscaleHost): Tool {
  return {
    name: 'upscale_image',
    description: 'Bir görseli kullanıcının bilgisayarındaki Upscayl ile 2, 3 ya da 4 kat büyütür ve yeni dosyaya yazar (asıl dosya değişmez). '
      + 'Yalnız ihtiyaç varsa kullan: kullanıcı büyütmeyi istediyse ya da görselin çözünürlüğü istenen kullanıma (baskı, afiş, büyük ekran) yetmiyorsa. '
      + 'Her görselde kullanma; ürettiğin görseli, sosyal medya postunu ya da web görselini kendiliğinden büyütme. '
      + 'Masaüstü uygulaması açık ve Upscayl kurulu olmalı; dakikalar sürebilir. Küçük yazıları ve yüzleri değiştirebilir, sonucu kontrol et.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'PNG, JPEG ya da WebP dosyası' },
        reason: { type: 'string', description: 'Büyütme neden gerekli: kullanıcının isteği ya da hedef ölçü' },
        scale: { type: 'number', enum: [2, 3, 4], description: 'Varsayılan 4' },
        style: { type: 'string', enum: STYLES, description: 'fotograf (varsayılan), cizim (illüstrasyon, logo) ya da hizli' },
        output: { type: 'string', description: 'Yeni dosya yolu, aynı uzantıyla. Varsayılan: <ad>-4x.<uzantı>' },
      },
      required: ['path', 'reason'],
    },
    run: async (i) => {
      const path = typeof i.path === 'string' ? i.path.trim() : ''
      const ext = posix.extname(path)
      if (!/^\.(png|jpe?g|webp)$/i.test(ext)) throw new Error('path .png, .jpg, .jpeg ya da .webp ile bitmeli')
      if (typeof i.reason !== 'string' || !i.reason.trim()) throw new Error('reason gerekli: büyütme ihtiyacı yoksa görseli olduğu gibi bırak')
      const scale = i.scale === undefined ? 4 : Number(i.scale)
      if (![2, 3, 4].includes(scale)) throw new Error('scale 2, 3 ya da 4 olmalı')
      const style = i.style === undefined ? 'fotograf' : String(i.style)
      if (!STYLES.includes(style)) throw new Error(`style şunlardan biri olmalı: ${STYLES.join(', ')}`)
      const output = typeof i.output === 'string' && i.output.trim() ? i.output.trim() : `${path.slice(0, -ext.length)}-${scale}x${ext}`
      if (posix.extname(output).toLowerCase() !== ext.toLowerCase()) throw new Error(`output ${ext} ile bitmeli`)
      if (posix.normalize(output) === posix.normalize(path)) throw new Error('output asıl dosyadan farklı olmalı')
      const params = { scale, style }
      const input = await readVersion(h.jobDir, path).catch(() => null)
      if (!input) {
        if (!h.workspace) throw new Error(`Dosya bulunamadı: ${path}`)
        return String(await h.ws.upscale(h.owner, { ...params, path, output }, { workspace: h.workspace, ...(h.signal ? { signal: h.signal } : {}) }).then((r) => r.note))
      }
      if (input.byteLength > MAX_UPSCALE_INPUT) throw new Error('Görsel çok büyük (en çok 30 MB)')
      const { bytes } = await h.ws.upscale(h.owner, params, { file: input, ...(h.signal ? { signal: h.signal } : {}) })
      if (!bytes) throw new Error('Masaüstü uygulaması büyütülen görseli yollamadı')
      const w = await writeVersioned(h.jobDir, output, bytes)
      h.onWrite?.(w)
      const text = `Görsel ${scale} kat büyütüldü: ${w.path} (sürüm ${w.version}, ${w.bytes} bayt)`
      const small = await h.preview?.(bytes).catch(() => null)
      if (!small) return `${text}. Görsel sana gösterilemedi; raporda kullanıcıdan gözle kontrol etmesini iste.`
      return { text: `${text}. Küçültülmüş hali gösteriliyor: yazı ve yüzlerde bozulma varsa raporda söyle.`, images: [{ name: w.path, mime: 'image/jpeg', data: Buffer.from(small).toString('base64') }] }
    },
  }
}
