// Bu bilgisayardaki Upscayl ile görsel büyütme. Uygulama paketlenmez: kullanıcının kurduğu Upscayl'ın
// komut satırı motoru ayrı bir süreç olarak çalışır. Kurulu değilse sunucuya bildirilmez.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

export const UPSCAYL_URL = 'https://upscayl.org/'
/** Görsel türü → Upscayl modeli. Upscayl'ın ultrasharp ve remacri modelleri eklenmedi: lisansları ticari kullanımı kısıtlayabilir. */
const MODELS = { fotograf: 'upscayl-standard-4x', cizim: 'digital-art-4x', hizli: 'upscayl-lite-4x' } as const
const TIMEOUT_MS = 9 * 60_000

export type ImageExt = 'png' | 'jpg' | 'webp'
export interface UpscaleOptions { scale?: unknown; style?: unknown; signal?: AbortSignal }

/** Upscayl'ın kaynak klasörünün olabileceği yerler. */
export function upscaylRoots(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, home = homedir()): string[] {
  if (platform === 'darwin') return ['/Applications/Upscayl.app/Contents/Resources', join(home, 'Applications/Upscayl.app/Contents/Resources')]
  if (platform === 'win32') {
    return [env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs'), env.ProgramFiles]
      .filter((x): x is string => !!x).flatMap((d) => [join(d, 'Upscayl', 'resources')])
  }
  return ['/opt/Upscayl/resources', '/usr/lib/upscayl/resources']
}

export function imageExt(bytes: Uint8Array): ImageExt | null {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.byteLength, 12))
  if (b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return 'png'
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpg'
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp'
  return null
}

export class Upscayl {
  private readonly roots: string[]
  private readonly bin: string
  /** Ekran kartı tek iş yapsın: büyütmeler sırayla çalışır. */
  private queue: Promise<unknown> = Promise.resolve()

  constructor(roots = upscaylRoots(process.platform, process.env), bin = process.platform === 'win32' ? 'upscayl-bin.exe' : 'upscayl-bin') {
    this.roots = roots
    this.bin = bin
  }

  private root(): string | undefined { return this.roots.find((r) => existsSync(join(r, 'bin', this.bin))) }

  available(): boolean { return this.root() !== undefined }

  /** Görseli büyütür; çıktı girdiyle aynı biçimdedir. */
  run(input: Uint8Array, o: UpscaleOptions = {}): Promise<Uint8Array> {
    const job = this.queue.then(() => this.exec(input, o))
    this.queue = job.catch(() => {})
    return job
  }

  private async exec(input: Uint8Array, o: UpscaleOptions): Promise<Uint8Array> {
    const root = this.root()
    if (!root) throw new Error(`Bu bilgisayarda Upscayl kurulu değil (${UPSCAYL_URL})`)
    const ext = imageExt(input)
    if (!ext) throw new Error('Görsel PNG, JPEG ya da WebP olmalı')
    const scale = o.scale ?? 4
    if (scale !== 2 && scale !== 3 && scale !== 4) throw new Error('Büyütme oranı 2, 3 ya da 4 olmalı')
    const style = String(o.style ?? 'fotograf')
    if (!Object.hasOwn(MODELS, style)) throw new Error(`Geçersiz görsel türü: ${style}`)
    if (o.signal?.aborted) throw new Error('İş durduruldu')
    const tmp = await mkdtemp(join(tmpdir(), 'upscayl-'))
    try {
      const src = join(tmp, `girdi.${ext}`)
      const out = join(tmp, `cikti.${ext}`)
      await writeFile(src, input)
      const args = ['-i', src, '-o', out, '-m', join(root, 'models'), '-n', MODELS[style as keyof typeof MODELS], '-z', '4', '-s', String(scale), '-f', ext]
      const log = await this.spawn(join(root, 'bin', this.bin), args, o.signal)
      const bytes = await readFile(out).catch(() => null)
      if (!bytes || !imageExt(bytes)) throw new Error(`Upscayl çıktı üretmedi: ${log.slice(-300).trim()}`)
      return bytes
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  }

  private spawn(file: string, args: string[], signal?: AbortSignal): Promise<string> {
    return new Promise((done, fail) => {
      const child = spawn(file, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
      let log = ''
      const add = (b: Buffer) => { log = (log + b.toString()).slice(-4000) }
      child.stdout.on('data', add)
      child.stderr.on('data', add)
      const stop = () => child.kill('SIGKILL')
      const timer = setTimeout(stop, TIMEOUT_MS)
      signal?.addEventListener('abort', stop, { once: true })
      child.on('error', (e) => { clearTimeout(timer); fail(new Error(`Upscayl başlatılamadı: ${e.message}`)) })
      child.on('close', (code) => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', stop)
        if (code === 0) done(log)
        else fail(new Error(signal?.aborted ? 'İş durduruldu' : `Upscayl tamamlayamadı (kod ${code ?? 'durduruldu'}): ${log.slice(-300).trim()}`))
      })
    })
  }
}
