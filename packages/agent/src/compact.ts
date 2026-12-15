// Bağlam sıkıştırma: uzun konuşma her adımda baştan gönderilmez.
// 1) Son adımlar dışındaki uzun araç çıktıları kırpılır (model çağrısı yok).
// 2) Hâlâ eşiğin üstündeyse eski kısım yapılandırılmış bir durum özetine çevrilir; özet sistem
//    mesajında durur ve sonraki sıkıştırmada yenisiyle birleştirilir. Son mesajlar olduğu gibi kalır.
import type { Tier } from '@setustu/shared'
import type { ChatMessage, ModelClient } from './model.ts'

export const SUMMARY_MARK = '\n\n<!-- durum-ozeti -->\n'

export interface CompactOptions {
  /** Tahmini bağlam bu sınırı aşınca sıkıştırılır. */
  maxTokens: number
  /** Özetlenmeden olduğu gibi bırakılacak son kısmın yaklaşık boyutu. */
  keepTokens: number
  /** Kırpılmadan bırakılacak son araç çıktısı sayısı. */
  keepToolOutputs?: number
  /** Eski araç çıktısının kırpıldığı uzunluk (karakter). */
  clipChars?: number
}

export interface CompactResult {
  messages: ChatMessage[]
  changed: 'none' | 'clipped' | 'summarized'
  before: number
  after: number
  promptTokens: number
  completionTokens: number
  costUsd: number | null
}

/** Kaba token tahmini: Türkçe/İngilizce karışık metinde ~3,5 karakter bir token. */
export function estimateTokens(messages: ChatMessage[]): number {
  let chars = 0
  for (const m of messages) {
    chars += (m.content ?? '').length + 8
    if (m.role === 'assistant' && m.tool_calls) for (const c of m.tool_calls) chars += c.name.length + c.arguments.length + 16
  }
  return Math.ceil(chars / 3.5)
}

/** Sistem mesajındaki önceki özet ve özetsiz sistem metni. */
export function splitSummary(system: string): { base: string; summary: string | null } {
  const i = system.indexOf(SUMMARY_MARK)
  return i === -1 ? { base: system, summary: null } : { base: system.slice(0, i), summary: system.slice(i + SUMMARY_MARK.length) }
}

function clipTools(messages: ChatMessage[], keep: number, limit: number): { messages: ChatMessage[]; clipped: number } {
  const toolIdx = messages.flatMap((m, i) => (m.role === 'tool' ? [i] : []))
  const old = new Set(toolIdx.slice(0, Math.max(0, toolIdx.length - keep)))
  let clipped = 0
  const out = messages.map((m, i) => {
    if (m.role !== 'tool' || !old.has(i) || m.content.length <= limit) return m
    clipped++
    const head = m.content.slice(0, Math.floor(limit * 0.7))
    const tail = m.content.slice(-Math.floor(limit * 0.2))
    return { ...m, content: `${head}\n[… ${m.content.length - head.length - tail.length} karakter kısaltıldı; gerekirse yeniden oku …]\n${tail}` }
  })
  return { messages: out, clipped }
}

/**
 * Kesme noktası: korunan kısım bir kullanıcı ya da asistan mesajıyla başlar (araç sonucuyla asla);
 * böylece araç çağrısı ile sonucu ayrılmaz. Tek görevli uzun işlerde de ortadaki adımlar özetlenebilir.
 * Sondan geriye giderek keepTokens'a sığan en eski noktayı bulur; en az son adım korunur.
 */
function cutIndex(messages: ChatMessage[], keepTokens: number): number {
  let best = -1
  for (let i = messages.length - 1; i >= 1; i--) {
    if (messages[i]!.role === 'tool' || messages[i]!.role === 'system') continue
    if (best !== -1 && estimateTokens(messages.slice(i)) > keepTokens) break
    best = i
  }
  return best
}

function transcript(messages: ChatMessage[]): string {
  return messages.map((m) => {
    if (m.role === 'tool') return `[araç sonucu] ${m.content.slice(0, 1500)}`
    if (m.role === 'assistant') {
      const calls = m.tool_calls?.map((c) => `${c.name}(${c.arguments.slice(0, 300)})`).join(', ')
      return `[asistan] ${m.content ?? ''}${calls ? ` {araç: ${calls}}` : ''}`
    }
    return `[${m.role === 'user' ? 'kullanıcı' : 'sistem'}] ${m.content}`
  }).join('\n\n')
}

const SUMMARIZER = `Bir ajan konuşmasının durum özetini yazıyorsun. Bu özet, konuşmanın eski kısmının yerine geçecek;
ajan işe bu özetten devam edecek, eski mesajları bir daha görmeyecek. Kaldığı yeri tam bilmesi gerekiyor.
Önceki özet verildiyse onu yeni bilgiyle birleştir; geçerliliğini yitirmiş bilgiyi çıkar, hiçbir önemli şeyi atlama.
Uydurma. Yalnız konuşmada geçenleri yaz. Kısa ve olgusal yaz, Türkçe. Tam olarak şu başlıkları kullan:

## Hedef
## Kullanıcı tercihleri ve kararlar
## Üretilen dosyalar (yol, sürüm, ne içerdiği)
## Yapılanlar
## Açık konular ve sıradaki adım
## Korunması gereken ayrıntılar (adlar, sayılar, ölçüler, bağlantılar, aynen)`

/** Gerekirse geçmişi sıkıştırır. Özetleme başarısız olursa kırpılmış hâli döner (iş durmaz). */
export async function compactHistory(
  messages: ChatMessage[],
  o: CompactOptions & { model: ModelClient; tier: Tier; signal?: AbortSignal; measured?: number },
): Promise<CompactResult> {
  const before = Math.max(estimateTokens(messages), o.measured ?? 0)
  const base: CompactResult = { messages, changed: 'none', before, after: before, promptTokens: 0, completionTokens: 0, costUsd: 0 }
  if (before <= o.maxTokens) return base

  const clip = clipTools(messages, o.keepToolOutputs ?? 6, o.clipChars ?? 2000)
  const afterClip = estimateTokens(clip.messages)
  const clipped: CompactResult = { ...base, messages: clip.messages, changed: clip.clipped ? 'clipped' : 'none', after: afterClip }
  // Kırpma yeterince yer açtıysa (eşiğin %80'i altı) özet gerekmez.
  if (afterClip <= o.maxTokens * 0.8) return clipped

  const sys = clip.messages[0]
  if (!sys || sys.role !== 'system') return clipped
  const cut = cutIndex(clip.messages, o.keepTokens)
  if (cut <= 1) return clipped
  const { base: sysBase, summary: prev } = splitSummary(sys.content)
  const old = clip.messages.slice(1, cut)
  const req: ChatMessage[] = [
    { role: 'system', content: SUMMARIZER },
    { role: 'user', content: `${prev ? `ÖNCEKİ ÖZET:\n${prev}\n\n` : ''}ÖZETLENECEK KONUŞMA:\n${transcript(old)}` },
  ]
  try {
    const r = await o.model.chat({ tier: o.tier, messages: req, tools: [], ...(o.signal ? { signal: o.signal } : {}) })
    const summary = r.content?.trim()
    if (!summary) return clipped
    const out: ChatMessage[] = [
      { role: 'system', content: `${sysBase}${SUMMARY_MARK}# Konuşmanın şimdiye kadarki durumu\nEski mesajlar bu özetle değiştirildi. Kaldığın yer burada; aşağıdaki son mesajlardan devam et.\n\n${summary}` },
      ...clip.messages.slice(cut),
    ]
    return {
      messages: out, changed: 'summarized', before, after: estimateTokens(out),
      promptTokens: r.promptTokens, completionTokens: r.completionTokens, costUsd: r.costUsd,
    }
  } catch (e) {
    if (o.signal?.aborted) throw e
    return clipped
  }
}
