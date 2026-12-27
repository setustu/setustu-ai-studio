// İş olaylarını (SSE) okur ve terminale yazar. Yanıt metni stdout'a, ilerleme notları stderr'e gider:
// böylece `setustu "..." > cikti.md` yalnız yanıtı dosyaya yazar.
import type { JobEvent, JobStatus } from '../../../packages/shared/src/index.ts'

/** SSE gövdesini olaylara ayırır; ping ve bozuk satırlar atlanır. */
export async function* readEvents(body: ReadableStream<Uint8Array<ArrayBuffer>>): AsyncGenerator<JobEvent> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader()
  let buf = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) return
    buf += value.replace(/\r\n/g, '\n')
    let i
    while ((i = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, i)
      buf = buf.slice(i + 2)
      const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n')
      if (!data) continue
      let e: JobEvent | { type: 'ping' }
      try { e = JSON.parse(data) as JobEvent | { type: 'ping' } } catch { continue }
      if (e.type !== 'ping') yield e as JobEvent
    }
  }
}

export const TERMINAL: ReadonlySet<JobStatus> = new Set(['done', 'failed', 'cancelled'])

export interface Out { write(s: string): unknown }

const code = (n: number) => (s: string) => `\x1b[${n}m${s}\x1b[0m`
const plain = (s: string) => s

export function palette(on: boolean) {
  return on
    ? { dim: code(2), bold: code(1), red: code(31), green: code(32), yellow: code(33), cyan: code(36) }
    : { dim: plain, bold: plain, red: plain, green: plain, yellow: plain, cyan: plain }
}

const short = (s: string, n: number) => {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}

function summarize(input: unknown): string {
  if (input && typeof input === 'object') {
    const o = input as Record<string, unknown>
    for (const k of ['path', 'command', 'url', 'query', 'name', 'skill']) if (typeof o[k] === 'string') return o[k] as string
  }
  return typeof input === 'string' ? input : ''
}

export interface RenderOptions {
  out: Out
  err: Out
  color: boolean
  /** Geçmişi yeniden oynatırken kullanıcı mesajları da yazılır. */
  showUser?: boolean
  /** --json: her olay bir satır JSON olarak stdout'a; başka çıktı yok. */
  json?: boolean
}

export interface Summary { status: JobStatus | null; promptTokens: number; completionTokens: number; files: string[] }

/** Olayları sırayla işler; durum değişikliği ve onay istekleri çağırana bildirilir. */
export class Renderer {
  private readonly o: RenderOptions
  private readonly c: ReturnType<typeof palette>
  /** Akan metin yazılıyorsa, ardından gelen tam mesaj tekrar yazılmaz. */
  private streaming = false
  private lineOpen = false
  readonly summary: Summary = { status: null, promptTokens: 0, completionTokens: 0, files: [] }

  constructor(o: RenderOptions) { this.o = o; this.c = palette(o.color) }

  private note(s: string): void {
    if (this.lineOpen) { this.o.out.write('\n'); this.lineOpen = false }
    this.o.err.write(`${s}\n`)
  }

  handle(e: JobEvent): void {
    if (this.o.json) {
      this.o.out.write(`${JSON.stringify(e)}\n`)
      this.track(e)
      return
    }
    const { dim, red, green, yellow, cyan, bold } = this.c
    switch (e.type) {
      case 'delta':
        this.streaming = true
        this.o.out.write(e.text)
        this.lineOpen = !e.text.endsWith('\n')
        break
      case 'message':
        if (e.role !== 'assistant') break
        if (this.streaming) { this.streaming = false; if (this.lineOpen) { this.o.out.write('\n'); this.lineOpen = false }; break }
        if (e.content.trim()) this.o.out.write(`${e.content.replace(/\n*$/, '')}\n`)
        break
      case 'user_message':
        if (this.o.showUser) this.note(cyan(`› ${e.content}`))
        break
      case 'tool_call': {
        const what = summarize(e.input)
        this.note(dim(`→ ${e.tool}${what ? ` ${short(what, 100)}` : ''}`))
        break
      }
      case 'terminal':
        this.note(dim(`$ ${short(e.command, 100)}  (çıkış ${e.exitCode}, ${Math.round(e.ms)} ms)`))
        break
      case 'browse':
        this.note(dim(`↗ ${e.finalUrl} (${e.status})`))
        break
      case 'file':
        this.note(green(`✎ ${e.path} (sürüm ${e.version}, ${e.bytes < 1024 ? `${e.bytes} B` : `${(e.bytes / 1024).toFixed(1)} KB`})`))
        break
      case 'plan':
        this.note(e.items.map((i) => dim(`${i.status === 'completed' ? '■' : i.status === 'in_progress' ? '▶' : '□'} ${i.content}`)).join('\n'))
        break
      case 'approval':
        this.note(yellow(`${bold('Onay gerekiyor:')} ${e.request.action}\n  ${e.request.reason}`))
        break
      case 'error':
        this.note(red(`Hata: ${e.message}`))
        break
      case 'specialist':
        this.note(e.state === 'failed' ? red(`${e.name} işini bitiremedi: ${short(e.text, 100)}`) : dim(e.state === 'started' ? `${e.name} çalışıyor: ${short(e.text, 100)}` : `${e.name} raporunu verdi`))
        break
      case 'compacted':
        this.note(dim(`(konuşma kısaltıldı: ${e.before} → ${e.after} token)`))
        break
      case 'memory':
        if (e.added.length) this.note(dim(`(hafızaya eklendi: ${e.added.map((a) => short(a, 60)).join('; ')})`))
        break
      default:
        break
    }
    this.track(e)
  }

  private track(e: JobEvent): void {
    if (e.type === 'status') this.summary.status = e.status
    else if (e.type === 'usage') { this.summary.promptTokens += e.usage.promptTokens; this.summary.completionTokens += e.usage.completionTokens }
    else if (e.type === 'file' && !this.summary.files.includes(e.path)) this.summary.files.push(e.path)
  }

  /** İş bitince kısa özet (stderr). */
  finish(jobId: string): void {
    if (this.o.json) return
    if (this.lineOpen) { this.o.out.write('\n'); this.lineOpen = false }
    const { dim, red, green, yellow } = this.c
    const s = this.summary
    const tokens = s.promptTokens + s.completionTokens
    const label = s.status === 'done' ? green('Bitti') : s.status === 'failed' ? red('Başarısız') : s.status === 'cancelled' ? yellow('Durduruldu') : dim(s.status ?? 'bilinmiyor')
    this.o.err.write(`${label}${dim(` · iş ${jobId}${tokens ? ` · ${tokens.toLocaleString('tr-TR')} token` : ''}${s.files.length ? ` · ${s.files.length} dosya` : ''}`)}\n`)
  }
}

/** Bitiş durumuna göre çıkış kodu: bitti 0, başarısız 1, durduruldu 130. */
export const exitCodeOf = (s: JobStatus | null) => (s === 'done' ? 0 : s === 'cancelled' ? 130 : 1)
