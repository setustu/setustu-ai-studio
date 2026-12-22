// Ajanın araçları. Dosya araçları yalnız işin klasöründe çalışır; betikler yalnız sandbox'ta.
import type { PlanItem } from '@setustu/shared'
import type { Registry } from '@setustu/skills'
import type { Tool } from './loop.ts'
import { readVersion, writeVersioned } from './files.ts'

const str = (v: unknown, field: string): string => {
  if (typeof v !== 'string' || !v) throw new Error(`${field} gerekli`)
  return v
}

export function skillTools(registry: Registry): Tool[] {
  return [
    {
      name: 'load_skill',
      description: 'Bir skill\'in tam talimatını (SKILL.md) yükler. Görevle eşleşen skill\'i çalışmaya başlamadan önce yükle.',
      parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
      run: async (i) => registry.body(str(i.name, 'name')),
    },
  ]
}

export function fileTools(jobDir: string, onWrite?: (f: { path: string; version: number; bytes: number }) => void): Tool[] {
  return [
    {
      name: 'read_file',
      description: 'İş klasöründeki bir dosyayı okur.',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
      run: async (i) => (await readVersion(jobDir, str(i.path, 'path'))).toString('utf8').slice(0, 100_000),
    },
    {
      name: 'write_file',
      description: 'İş klasörüne dosya yazar. Var olan dosyanın yeni sürümünü oluşturur; eski sürümler saklanır.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' }, content: { type: 'string' } },
        required: ['path', 'content'],
      },
      run: async (i) => {
        // Model JSON dosyasında içeriği bazen nesne olarak verir; boş dosya yazmak yerine metne çevir.
        const content = typeof i.content === 'string' ? i.content : i.content != null && typeof i.content === 'object' ? JSON.stringify(i.content, null, 2) + '\n' : null
        if (content === null) throw new Error('content metin olmalı')
        const w = await writeVersioned(jobDir, str(i.path, 'path'), content)
        onWrite?.(w)
        return `Yazıldı: ${w.path} (sürüm ${w.version}, ${w.bytes} bayt)`
      },
    },
  ]
}

export interface ImageJob { prompt: string; background: 'opaque' | 'transparent'; format: 'jpeg' | 'png'; size: string }
export type ImageGenerator = (job: ImageJob, signal?: AbortSignal) => Promise<{ bytes: Uint8Array; warning?: string }>

export const POST_SIZES = { '1080x1350': '1024x1536', '1080x1080': '1024x1024' } as const
export type PostSize = keyof typeof POST_SIZES
export const LOGO_POSITIONS = ['ust-orta', 'ust-sol', 'ust-sag', 'alt-orta', 'alt-sol', 'alt-sag'] as const
export interface FinishJob {
  bytes: Uint8Array
  format: 'jpeg' | 'png'
  postSize?: PostSize
  logo?: Uint8Array
  logoPosition?: (typeof LOGO_POSITIONS)[number]
}
/** Üretilen görseli ölçüye getirir ve logoyu bindirir. */
export type ImageFinisher = (job: FinishJob) => Promise<Uint8Array>
export interface ImageToolOptions {
  onWrite?: (f: { path: string; version: number; bytes: number }) => void
  finish?: ImageFinisher
  /** Logoyu adresinden indirir. */
  download?: (url: string) => Promise<Uint8Array>
  /** Ajanın bakacağı küçük JPEG kopyayı üretir; yoksa ya da bozulursa asıl dosya gösterilir. */
  preview?: (bytes: Uint8Array) => Promise<Uint8Array>
}

/** Aynı dosya bir çalıştırmada en çok bu kadar üretilir: ajan kusur ararken döngüye girmesin. */
const MAX_TAKES = 3
/** Modele gösterilebilecek en büyük dosya (sağlayıcı sınırı base64 ile yaklaşık 5 MB). */
const MAX_VIEW_BYTES = 3_750_000
const CHECK = 'Görsel sana gösteriliyor. Bitirmeden önce bak: yazılar istenenle harfi harfine aynı mı (Türkçe karakterler dahil), '
  + 'fazladan yazı ya da uydurma logo var mı, logo okunuyor ve başka öğeyle çakışmıyor mu, kesilen ya da bozuk bir şey var mı.'

/**
 * Görsel üretir ve iş klasörüne yazar. Zemin her zaman doludur; saydamlık yalnız
 * transparent: true ile ve .png dosyada istenir.
 */
export function imageTool(generate: ImageGenerator, jobDir: string, o: ImageToolOptions = {}): Tool {
  const takes = new Map<string, number>()
  return {
    name: 'generate_image',
    description: 'Fotoğraf, sosyal medya postu veya başka görsel üretir (ChatGPT görsel modeli) ve iş klasörüne kaydeder. Zemin dolu gelir; '
      + 'yalnız logo, ikon veya ürün kesimi için transparent: true ve .png kullan. Post, afiş veya kart istenirse tek çağrıda BİTMİŞ tasarım üret: '
      + 'prompt kısa bir reklam brief\'i olsun (firma ne yapar, amaç, marka renkleri, sektöre özgü tek fikir), görseldeki yazıları tırnak içinde '
      + 'harfi harfine ver; yerleşimi, ışığı ve dekoru tek tek dikte etme, tasarımı modele bırak. Logoyu modele çizdirme: logo parametresine '
      + 'adresini ver, prompt\'ta o köşede sade ve logoyla kontrast bir boşluk iste ve logo ya da firma adı çizmemesini söyle. '
      + 'Her çağrı tek görsel üretir ve uzun sürebilir. Sonuç sana gösterilir; belirgin kusur varsa aynı path ile, kusuru düzelten bir istemle yeniden üret.',
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string' },
        path: { type: 'string', description: 'ör. gorseller/post.jpg; saydam görsel için ikon.png' },
        size: { type: 'string', enum: ['auto', '1024x1024', '1536x1024', '1024x1536'] },
        transparent: { type: 'boolean', description: 'Saydam zemin (yalnız .png). Varsayılan: hayır' },
        post_size: { type: 'string', enum: Object.keys(POST_SIZES), description: 'Sosyal medya postu ölçüsü; verilirse size yok sayılır, kenarlar ortalanıp kırpılır. Instagram ve LinkedIn akışı için 1080x1350' },
        logo: { type: 'string', description: 'Gerçek logo: http(s) adresi ya da iş klasöründeki dosya (SVG, PNG, JPEG, WebP)' },
        logo_position: { type: 'string', enum: [...LOGO_POSITIONS], description: 'Varsayılan ust-orta' },
      },
      required: ['prompt', 'path'],
    },
    run: async (i) => {
      const path = str(i.path, 'path')
      const ext = path.toLowerCase().match(/\.(jpe?g|png)$/)?.[1]
      if (!ext) throw new Error('path .jpg, .jpeg ya da .png ile bitmeli')
      const take = (takes.get(path) ?? 0) + 1
      if (take > MAX_TAKES) throw new Error(`${path} bu çalıştırmada ${MAX_TAKES} kez üretildi. Yeniden üretme; eldeki sürümü teslim et ve kalan kusurları raporda açıkça yaz.`)
      const transparent = i.transparent === true || i.transparent === 'true'
      if (transparent && ext !== 'png') throw new Error('Saydam zemin için path .png ile bitmeli')
      const format = ext === 'png' ? 'png' : 'jpeg'
      const postSize = typeof i.post_size === 'string' && i.post_size in POST_SIZES ? i.post_size as PostSize : undefined
      const size = postSize ? POST_SIZES[postSize]
        : typeof i.size === 'string' && ['auto', '1024x1024', '1536x1024', '1024x1536'].includes(i.size) ? i.size : 'auto'
      // Logo önce alınır: adres yanlışsa uzun süren üretim boşa gitmesin.
      let logo: Uint8Array | undefined
      if (typeof i.logo === 'string' && i.logo) {
        if (!o.finish) throw new Error('Bu ortamda logo eklenemiyor')
        if (/^https?:/i.test(i.logo)) {
          if (!o.download) throw new Error('Logo adresinden indirilemiyor')
          logo = await o.download(i.logo)
        } else logo = await readVersion(jobDir, i.logo)
      }
      const safe = postSize === '1080x1350' ? '\n\nKenarlardan biraz kırpılacak: üst ve alt %10\'luk şeritlere yazı ya da önemli öğe koyma.' : ''
      const out = await generate({ prompt: str(i.prompt, 'prompt') + safe, background: transparent ? 'transparent' : 'opaque', format, size })
      let bytes = out.bytes
      const notes = out.warning ? [out.warning] : []
      if (o.finish && (postSize || logo)) {
        const position = LOGO_POSITIONS.find((p) => p === i.logo_position)
        try {
          bytes = await o.finish({ bytes, format, ...(postSize ? { postSize } : {}), ...(logo ? { logo } : {}), ...(position ? { logoPosition: position } : {}) })
        } catch (e) {
          // Üretilen görsel atılmaz; eksik kalan adım açıkça bildirilir.
          notes.push(`Ölçü/logo adımı yapılamadı, görsel ham haliyle kaydedildi: ${(e as Error).message.slice(0, 200)}`)
        }
      } else if (postSize) notes.push('Ölçüye kırpılamadı; görsel ham haliyle kaydedildi')
      const w = await writeVersioned(jobDir, path, bytes)
      takes.set(path, take)
      o.onWrite?.(w)
      const text = `Görsel kaydedildi: ${w.path} (sürüm ${w.version}, ${w.bytes} bayt)${notes.length ? `. Uyarı: ${notes.join('. ')}` : ''}`
      const small = await o.preview?.(bytes).catch(() => null)
      const view = small ?? bytes
      if (view.byteLength > MAX_VIEW_BYTES) return `${text}. Görsel sana gösterilemedi; raporda kullanıcıdan gözle kontrol etmesini iste.`
      return {
        text: `${text}\n${CHECK} ${take < MAX_TAKES ? `Belirgin kusur varsa yeniden üretebilirsin (kalan hak: ${MAX_TAKES - take}); beğeni farkı için üretme.` : 'Yeniden üretme hakkın bitti; kalan kusurları raporda açıkça yaz.'}`,
        images: [{ name: w.path, mime: small || format === 'jpeg' ? 'image/jpeg' : 'image/png', data: Buffer.from(view).toString('base64') }],
      }
    },
  }
}

const PLAN_STATUS = new Set(['pending', 'in_progress', 'completed'])

/** Ajanın adım listesi; istemcide plan şeridi olarak görünür. */
export function planTool(onPlan: (items: PlanItem[]) => void): Tool {
  return {
    name: 'update_plan',
    description:
      'Çok adımlı işte, başlarken adımları yaz; her adım bitince listeyi güncelle. Tam listeyi gönder; aynı anda en çok bir adım in_progress olur.',
    parameters: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: { content: { type: 'string' }, status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] } },
            required: ['content', 'status'],
          },
        },
      },
      required: ['items'],
    },
    run: async (i) => {
      if (!Array.isArray(i.items) || !i.items.length || i.items.length > 30) throw new Error('items 1-30 adım olmalı')
      const items: PlanItem[] = i.items.map((x: unknown) => {
        const o = (x ?? {}) as Record<string, unknown>
        const status = String(o.status)
        if (typeof o.content !== 'string' || !o.content.trim() || !PLAN_STATUS.has(status)) throw new Error('geçersiz adım')
        return { content: o.content.trim().slice(0, 300), status: status as PlanItem['status'] }
      })
      if (items.filter((x) => x.status === 'in_progress').length > 1) throw new Error('en çok bir adım in_progress olabilir')
      onPlan(items)
      return `Plan güncellendi (${items.filter((x) => x.status === 'completed').length}/${items.length} tamam)`
    },
  }
}

export interface ScriptRun {
  skillDir: string
  script: string
  args: string[]
  jobDir: string
}

export interface CommandRun {
  jobDir: string
  command: string
}

export interface SandboxResult { exitCode: number; stdout: string; stderr: string }

export interface Sandbox {
  run(r: ScriptRun): Promise<SandboxResult>
  /** Kabuk komutu; yoksa terminal aracı kullanılamaz. */
  exec?(r: CommandRun): Promise<SandboxResult>
}

export interface TerminalRun { command: string; exitCode: number; stdout: string; stderr: string; ms: number }

/** Ajanın terminali: komutlar betiklerle aynı yalıtılmış ortamda, ağ kapalı çalışır. */
export function terminalTool(sandbox: Sandbox, jobDir: string, onRun: (r: TerminalRun) => void): Tool {
  return {
    name: 'run_command',
    description:
      'Yalıtılmış bir Linux kabuğunda (sh) komut çalıştırır. Çalışma klasörü iş klasörüdür (/work); python3 vardır. ' +
      'Ağ kapalıdır: paket indirme veya web isteği çalışmaz, web için open_url kullan. Uzun çıktıyı dosyaya yaz.',
    parameters: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] },
    run: async (i) => {
      const command = str(i.command, 'command')
      if (command.length > 4000) throw new Error('Komut çok uzun (en çok 4000 karakter)')
      if (!sandbox.exec) throw new Error('Bu sunucuda terminal yok')
      const t0 = Date.now()
      const r = await sandbox.exec({ jobDir, command })
      const out = { command, exitCode: r.exitCode, stdout: r.stdout.slice(0, 100_000), stderr: r.stderr.slice(0, 20_000), ms: Date.now() - t0 }
      onRun(out)
      return `çıkış kodu: ${r.exitCode}\n--- stdout ---\n${r.stdout.slice(0, 20_000)}\n--- stderr ---\n${r.stderr.slice(0, 5_000)}`
    },
  }
}

export function scriptTool(registry: Registry, sandbox: Sandbox, jobDir: string): Tool {
  return {
    name: 'run_script',
    description:
      'Bir skill\'in scripts/ klasöründeki Python betiğini yalıtılmış ortamda çalıştırır. İş klasörü /work olarak bağlıdır; dosya yollarını /work/... diye ver.',
    parameters: {
      type: 'object',
      properties: {
        skill: { type: 'string' },
        script: { type: 'string', description: 'scripts/ altındaki dosya adı, ör. listing_check.py' },
        args: { type: 'array', items: { type: 'string' } },
      },
      required: ['skill', 'script'],
    },
    run: async (i) => {
      const skill = registry.get(str(i.skill, 'skill'))
      if (!skill) throw new Error(`Bilinmeyen skill: ${String(i.skill)}`)
      const script = str(i.script, 'script')
      if (!/^[\w.-]+\.py$/.test(script)) throw new Error(`Geçersiz betik adı: ${script}`)
      const args = Array.isArray(i.args) ? i.args.map(String) : []
      const r = await sandbox.run({ skillDir: skill.dir, script, args, jobDir })
      return `çıkış kodu: ${r.exitCode}\n--- stdout ---\n${r.stdout.slice(0, 20_000)}\n--- stderr ---\n${r.stderr.slice(0, 5_000)}`
    },
  }
}

export const approvalTool: Tool = {
  name: 'request_approval',
  description:
    'Para harcayan, mesaj gönderen, yayınlayan veya geri alınamayan her adımdan önce çağır. Kullanıcı onaylamadan o adımı yapma.',
  parameters: {
    type: 'object',
    properties: { action: { type: 'string' }, reason: { type: 'string' } },
    required: ['action', 'reason'],
  },
  needsApproval: true,
  run: async (i) => `ONAYLANDI: ${String(i.action)}`,
}
