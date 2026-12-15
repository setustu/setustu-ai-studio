// Bilge (TÜBİTAK BİLGEM) çeviri modeli: metni parçalara böler, modelin kendi istem kalıbıyla Gateway üzerinden
// çevirir. Değerlendirmeler yalnız bu makinede tutulur; dışa aktarım kişisel veriyi maskeler, hiçbir yere göndermez.
import { randomUUID } from 'node:crypto'
import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { BilgeFeedback, type BilgeFeedbackInput, type BilgeTarget } from '@setustu/shared'

export const BILGE_DEFAULT_MODEL = 'ollama/bilge-translate:latest'
/** Model kartındaki kalıp; başka sistem istemi verilmez. */
export const BILGE_SYSTEM = 'You are a helpful assistant.'
/** Model segment düzeyinde eğitildi; uzun paragraflar cümle sınırından bölünür. */
const MAX_SEGMENT = 600

export type Target = BilgeTarget

export function bilgeMessages(target: Target, segment: string) {
  const lang = target === 'tr' ? 'Turkish' : 'English'
  return [
    { role: 'system' as const, content: BILGE_SYSTEM },
    { role: 'user' as const, content: `Translate the following segment into ${lang}, without additional explanation.\n\n${segment}` },
  ]
}

/** Paragraflar korunur; uzun paragraf cümlelerden, cümle de gerekirse boşluktan bölünür. */
export function splitSegments(text: string, max = MAX_SEGMENT): string[][] {
  return text.replace(/\r\n?/g, '\n').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => {
    if (p.length <= max) return [p]
    const out: string[] = []
    let cur = ''
    const push = () => { if (cur.trim()) out.push(cur.trim()); cur = '' }
    for (const sentence of p.split(/(?<=[.!?…])\s+/)) {
      if (sentence.length > max) {
        push()
        let rest = sentence
        while (rest.length > max) {
          const cut = rest.lastIndexOf(' ', max)
          const at = cut > max / 2 ? cut : max
          out.push(rest.slice(0, at).trim())
          rest = rest.slice(at)
        }
        cur = rest
      } else if ((cur + ' ' + sentence).length > max) {
        push()
        cur = sentence
      } else {
        cur = cur ? `${cur} ${sentence}` : sentence
      }
    }
    push()
    return out
  })
}

export interface Connection { gatewayUrl: string; gatewayKey: string }
export class BilgeError extends Error {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export async function translate(
  conn: Connection, model: string, text: string, target: Target,
  o: { fetchImpl?: typeof fetch; signal?: AbortSignal } = {},
): Promise<string> {
  const f = o.fetchImpl ?? fetch
  const base = conn.gatewayUrl.replace(/\/$/, '')
  const paragraphs: string[] = []
  for (const segs of splitSegments(text)) {
    const parts: string[] = []
    for (const seg of segs) {
      let r: Response
      try {
        r = await f(`${base}/chat/completions`, {
          method: 'POST',
          headers: { authorization: `Bearer ${conn.gatewayKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({ model, messages: bilgeMessages(target, seg) }),
          ...(o.signal ? { signal: o.signal } : {}),
        })
      } catch {
        if (o.signal?.aborted) throw new BilgeError(499, 'Çeviri durduruldu')
        throw new BilgeError(502, 'Gateway\'e ulaşılamadı. Masaüstü uygulamasında Gateway çalışıyor mu?')
      }
      const body = (await r.json().catch(() => null)) as { choices?: Array<{ message?: { content?: unknown } }>; error?: { message?: unknown } } | null
      const out = body?.choices?.[0]?.message?.content
      if (!r.ok || typeof out !== 'string') {
        const msg = typeof body?.error?.message === 'string' ? body.error.message : `HTTP ${r.status}`
        if (r.status === 429) throw new BilgeError(429, 'Gateway meşgul: başka bir istek yanıt bekliyor. Biraz sonra yeniden dene.')
        if (r.status === 503) throw new BilgeError(503, `Bilge modeli hazır değil: ${msg}`)
        throw new BilgeError(502, `Bilge yanıt vermedi: ${msg}`)
      }
      parts.push(out.trim())
    }
    paragraphs.push(parts.join(' '))
  }
  return paragraphs.join('\n\n')
}

// --- Değerlendirmeler

type Feedback = BilgeFeedback

/** Satır başına bir kayıt (JSONL). Dosya verilmezse bellek içi. */
export class FeedbackStore {
  private items: Feedback[] = []
  private writes: Promise<void> = Promise.resolve()
  private readonly file: string | undefined
  private constructor(file: string | undefined) { this.file = file }

  static memory(): FeedbackStore { return new FeedbackStore(undefined) }
  static async load(file?: string): Promise<FeedbackStore> {
    const s = new FeedbackStore(file)
    if (!file) return s
    let raw = ''
    try { raw = await readFile(file, 'utf8') } catch { return s }
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue
      try { const v = BilgeFeedback.safeParse(JSON.parse(line)); if (v.success) s.items.push(v.data) } catch { /* bozuk satır atlanır */ }
    }
    return s
  }

  list(): Feedback[] { return [...this.items].reverse() }

  add(input: BilgeFeedbackInput): Promise<Feedback> {
    const item: Feedback = { ...input, id: randomUUID(), createdAt: new Date().toISOString() }
    this.items.push(item)
    const file = this.file
    if (!file) return Promise.resolve(item)
    this.writes = this.writes.then(async () => {
      await mkdir(dirname(file), { recursive: true })
      await appendFile(file, JSON.stringify(item) + '\n', { mode: 0o600 })
    })
    return this.writes.then(() => item)
  }
}

/** Paylaşmadan önce kişisel veriyi maskeler: e-posta, telefon, IBAN, 11 haneli kimlik no, kart no, web adresi. */
export function mask(s: string): string {
  return s
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[e-posta]')
    .replace(/\bTR\s?\d{2}(?:\s?\d{4}){5}\s?\d{2}\b/gi, '[IBAN]')
    .replace(/\bhttps?:\/\/\S+/gi, '[adres]')
    .replace(/\b(?:\d[ -]?){13,19}\b/g, '[kart no]')
    .replace(/\b[1-9]\d{10}\b/g, '[kimlik no]')
    .replace(/(?:\+90[\s-]?|\b0)?\(?5\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}\b/g, '[telefon]')
}

const fence = (s: string) => '```text\n' + s.replace(/```/g, "'''") + '\n```'

/** Hugging Face tartışma sayfasına elle yapıştırılacak, maskeli Markdown rapor. */
export function exportMarkdown(items: Feedback[], onlyBad = true): string {
  const rows = items.filter((i) => !onlyBad || i.rating === 'bad')
  const head = [
    '# Bilge çeviri geri bildirimi',
    '',
    `Kayıt sayısı: ${rows.length} · Model: ${[...new Set(rows.map((r) => r.model))].join(', ') || '-'}`,
    '',
    'Setüstü AI Studio ile toplandı. Kişisel veriler (e-posta, telefon, IBAN, kimlik no, kart no, adres) maskelendi.',
    'Built with Bilge: https://bilge.gov.tr/license',
  ]
  const body = rows.map((r, i) => [
    '',
    `## ${i + 1}. ${r.target === 'tr' ? 'EN → TR' : 'TR → EN'} · ${r.rating === 'good' ? 'iyi' : 'hatalı'} · ${r.createdAt.slice(0, 10)}`,
    '', 'Kaynak:', fence(mask(r.source)),
    '', 'Bilge çıktısı:', fence(mask(r.output)),
    ...(r.correction ? ['', 'Önerilen çeviri:', fence(mask(r.correction))] : []),
    ...(r.note ? ['', `Not: ${mask(r.note)}`] : []),
  ].join('\n'))
  return [...head, ...body, ''].join('\n')
}
