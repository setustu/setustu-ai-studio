// Ajan döngüsü. Onay kapısı modelden bağımsızdır: needsApproval taşıyan her araç,
// approve() true dönmeden çalışmaz.
import type { JobEvent, Tier, Usage } from '@setustu/shared'
import { ModelError, type ChatMessage, type ImagePart, type ModelClient, type ToolSpec } from './model.ts'
import { compactHistory, type CompactOptions } from './compact.ts'

/** Araç sonucu: düz metin ya da modelin göreceği görsellerle metin. usage: aracın kendi model çağrıları, işin toplamına ve tavanına eklenir. */
export interface ToolOutput { text: string; images?: ImagePart[]; usage?: Usage }

export interface Tool extends ToolSpec {
  /** true ise araç çalışmadan önce kullanıcı onayı istenir. */
  needsApproval?: boolean
  run(input: Record<string, unknown>): Promise<string | ToolOutput>
}

export interface ApprovalAsk {
  action: string
  reason: string
  /** Onay isteyen araç ve girdisi; onay metnini araca göre kurmak için. */
  tool: string
  input: Record<string, unknown>
}

/** Çalışırken gelen kullanıcı mesajı; görsel taşıyabilir. */
export interface InboxMessage { content: string; images?: ImagePart[] }

export interface RunOptions {
  task: string
  /** Göreve eklenen görseller (kullanıcı mesajına iliştirilir). */
  images?: ImagePart[]
  tier: Tier
  system: string
  /** Önceki konuşma (sistem mesajı dahil). Verilirse system yok sayılır ve task sona eklenir. */
  history?: ChatMessage[]
  model: ModelClient
  tools: Tool[]
  approve(ask: ApprovalAsk): Promise<boolean>
  /** Hangi aracın onay beklediği; verilmezse yalnız needsApproval taşıyanlar. Her çağrıda yeniden sorulur. */
  requiresApproval?: (tool: Tool) => boolean
  onEvent(e: JobEvent): void
  /** İş çalışırken gelen kullanıcı mesajları; her adımın başında alınır. */
  drainInbox?: () => Array<string | InboxMessage>
  signal?: AbortSignal
  maxSteps?: number
  /** Bu çalıştırmanın maliyeti bu tavanı aşarsa iş durur (ABD doları; yalnız maliyet biliniyorsa). */
  budgetUsd?: number
  /** Bu çalıştırmada harcanan token (giriş + çıkış) bu tavanı aşarsa iş durur. */
  tokenBudget?: number
  /** Verilirse her adımdan önce bağlam gerekirse sıkıştırılır. */
  compact?: CompactOptions
  /** Her adımdan sonra güncel konuşma (kalıcı kayıt için; iş yarıda kesilse de kaldığı yer bilinir). */
  onHistory?: (messages: ChatMessage[]) => void
  /** Kullanıcı mesajına göre geçmiş konuşmalardan ilgili notlar; varsa mesajdan hemen önce sistem notu olarak eklenir. */
  recall?: (text: string) => Promise<string | null>
}

export interface RunResult {
  status: 'done' | 'failed' | 'cancelled'
  answer: string | null
  /** Bu çalıştırmanın kullanımı. */
  usage: Usage
  steps: number
  /** Sürdürmek için tam konuşma. */
  messages: ChatMessage[]
}

/** Görsel desteklemeyen modellerin döndürdüğü durumlar (Ollama 500 verebiliyor). */
const REJECTED = new Set([400, 404, 413, 415, 422, 500])
const UNSEEN = 'Bu model görseli göremiyor: kontrol ettiğini söyleme, raporda kullanıcıdan yazıları ve logoyu gözle kontrol etmesini iste.'

export async function runAgent(o: RunOptions): Promise<RunResult> {
  const recalled = async (text: string): Promise<ChatMessage[]> => {
    if (!o.recall) return []
    try {
      const note = await o.recall(text)
      return note ? [{ role: 'system', content: note }] : []
    } catch { return [] }
  }
  const first: ChatMessage = { role: 'user', content: o.task, ...(o.images?.length ? { images: o.images } : {}) }
  let messages: ChatMessage[] = o.history?.length
    ? [...o.history, ...(await recalled(o.task)), first]
    : [{ role: 'system', content: o.system }, ...(await recalled(o.task)), first]
  const byName = new Map(o.tools.map((t) => [t.name, t]))
  const specs: ToolSpec[] = o.tools.map(({ name, description, parameters }) => ({ name, description, parameters }))
  const usage: Usage = { promptTokens: 0, completionTokens: 0, costUsd: 0 }
  const maxSteps = o.maxSteps ?? 30
  let costKnown = true
  const report = (): Usage => ({ ...usage, costUsd: costKnown ? usage.costUsd : null })
  const end = (status: RunResult['status'], answer: string | null, steps: number): RunResult =>
    ({ status, answer, usage: report(), steps, messages })
  const takeInbox = async () => {
    const incoming = o.drainInbox?.() ?? []
    for (const item of incoming) {
      const m = typeof item === 'string' ? { content: item } : item
      messages.push(...(await recalled(m.content)), { role: 'user', content: m.content, ...(m.images?.length ? { images: m.images } : {}) })
    }
    return incoming.length
  }

  let measured = 0
  for (let step = 1; step <= maxSteps; step++) {
    if (o.signal?.aborted) return end('cancelled', null, step - 1)
    await takeInbox()
    if (o.compact) {
      try {
        const c = await compactHistory(messages, { ...o.compact, model: o.model, tier: o.tier, measured, ...(o.signal ? { signal: o.signal } : {}) })
        if (c.changed !== 'none') {
          messages = c.messages
          measured = 0
          usage.promptTokens += c.promptTokens
          usage.completionTokens += c.completionTokens
          if (c.costUsd === null) costKnown = false
          else usage.costUsd = (usage.costUsd ?? 0) + c.costUsd
          o.onEvent({ type: 'compacted', mode: c.changed, before: c.before, after: c.after })
          o.onHistory?.(messages)
        }
      } catch (e) {
        if (o.signal?.aborted) return end('cancelled', null, step - 1)
        throw e
      }
    }
    const ask = () => o.model.chat({
      tier: o.tier, messages, tools: specs, ...(o.signal ? { signal: o.signal } : {}),
      onDelta: (text) => o.onEvent({ type: 'delta', text }),
    })
    let r
    try {
      try {
        r = await ask()
      } catch (e) {
        // Görsel okuyamayan model isteği geri çevirebilir; aracın görselleri çıkarılıp bir kez daha denenir.
        if (o.signal?.aborted || !(e instanceof ModelError) || !REJECTED.has(e.status) || !messages.some((m) => m.role === 'tool' && m.images)) throw e
        messages = messages.map((m) => (m.role === 'tool' && m.images
          ? { role: 'tool', tool_call_id: m.tool_call_id, content: `${m.content}\n${UNSEEN}` } : m))
        r = await ask()
      }
    } catch (e) {
      if (o.signal?.aborted) return end('cancelled', null, step - 1)
      throw e
    }
    usage.promptTokens += r.promptTokens
    usage.completionTokens += r.completionTokens
    measured = r.promptTokens + r.completionTokens
    if (r.costUsd === null) costKnown = false
    else usage.costUsd = (usage.costUsd ?? 0) + r.costUsd
    o.onEvent({ type: 'usage', usage: report() })

    messages.push({ role: 'assistant', content: r.content, ...(r.toolCalls.length ? { tool_calls: r.toolCalls } : {}) })
    if (r.content) o.onEvent({ type: 'message', role: 'assistant', content: r.content })
    if (!r.toolCalls.length) {
      o.onHistory?.(messages)
      // Model bitirdi ama bu arada kullanıcı yazdıysa konuşma sürer.
      if (await takeInbox()) continue
      return end('done', r.content, step)
    }

    const spent = usage.promptTokens + usage.completionTokens
    if (o.tokenBudget !== undefined && spent > o.tokenBudget) {
      o.onEvent({ type: 'error', message: `Token tavanı aşıldı: bu çalıştırma ${spent.toLocaleString('tr-TR')} token kullandı (tavan ${o.tokenBudget.toLocaleString('tr-TR')}). Sürdürmek için mesaj yazabilir ya da tavanı Ayarlar'dan yükseltebilirsin.` })
      return end('failed', null, step)
    }
    if (o.budgetUsd !== undefined && costKnown && (usage.costUsd ?? 0) > o.budgetUsd) {
      o.onEvent({ type: 'error', message: `Bütçe tavanı aşıldı (${o.budgetUsd} $)` })
      return end('failed', null, step)
    }

    for (const call of r.toolCalls) {
      // Araç yanıtı her çağrı için zorunlu; durdurulduysa çalıştırmadan kapat.
      const out = o.signal?.aborted
        ? 'DURDURULDU: kullanıcı işi durdurdu.'
        : await runTool(o, byName.get(call.name), call.name, call.arguments)
      const { text: content, images, usage: extra } = typeof out === 'string' ? { text: out, images: undefined, usage: undefined } : out
      if (extra) {
        usage.promptTokens += extra.promptTokens
        usage.completionTokens += extra.completionTokens
        if (extra.costUsd === null) costKnown = false
        else usage.costUsd = (usage.costUsd ?? 0) + extra.costUsd
        o.onEvent({ type: 'usage', usage: report() })
      }
      messages.push({ role: 'tool', tool_call_id: call.id, content, ...(images?.length ? { images } : {}) })
      o.onEvent({ type: 'message', role: 'tool', content: content.slice(0, 4000) })
    }
    o.onHistory?.(messages)
  }
  o.onEvent({ type: 'error', message: `Adım sınırı (${maxSteps}) doldu` })
  return end('failed', null, maxSteps)
}

async function runTool(o: RunOptions, tool: Tool | undefined, name: string, raw: string): Promise<string | ToolOutput> {
  if (!tool) return `HATA: bilinmeyen araç ${name}`
  let input: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(raw || '{}')
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('nesne değil')
    input = parsed as Record<string, unknown>
  } catch {
    return `HATA: ${name} için girdi geçerli JSON nesnesi değil`
  }
  o.onEvent({ type: 'tool_call', tool: name, input })
  if (o.requiresApproval ? o.requiresApproval(tool) : tool.needsApproval) {
    const ask: ApprovalAsk = {
      action: typeof input.action === 'string' ? input.action : name,
      reason: typeof input.reason === 'string' ? input.reason : JSON.stringify(input).slice(0, 500),
      tool: name,
      input,
    }
    if (!(await o.approve(ask))) return 'REDDEDİLDİ: kullanıcı bu adımı onaylamadı. Adımı atla ve raporda belirt.'
  }
  try {
    return await tool.run(input)
  } catch (e) {
    return `HATA: ${e instanceof Error ? e.message : String(e)}`
  }
}
