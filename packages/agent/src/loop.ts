// Ajan döngüsü. Onay kapısı modelden bağımsızdır: needsApproval taşıyan her araç,
// approve() true dönmeden çalışmaz.
import type { JobEvent, Tier, Usage } from '@setustu/shared'
import type { ChatMessage, ModelClient, ToolSpec } from './model.ts'

export interface Tool extends ToolSpec {
  /** true ise araç çalışmadan önce kullanıcı onayı istenir. */
  needsApproval?: boolean
  run(input: Record<string, unknown>): Promise<string>
}

export interface ApprovalAsk {
  action: string
  reason: string
}

export interface RunOptions {
  task: string
  tier: Tier
  system: string
  model: ModelClient
  tools: Tool[]
  approve(ask: ApprovalAsk): Promise<boolean>
  onEvent(e: JobEvent): void
  maxSteps?: number
  /** Toplam maliyet bu tavanı aşarsa iş durur (ABD doları). */
  budgetUsd?: number
}

export interface RunResult {
  status: 'done' | 'failed'
  answer: string | null
  usage: Usage
  steps: number
}

export async function runAgent(o: RunOptions): Promise<RunResult> {
  const messages: ChatMessage[] = [
    { role: 'system', content: o.system },
    { role: 'user', content: o.task },
  ]
  const byName = new Map(o.tools.map((t) => [t.name, t]))
  const specs: ToolSpec[] = o.tools.map(({ name, description, parameters }) => ({ name, description, parameters }))
  const usage: Usage = { promptTokens: 0, completionTokens: 0, costUsd: 0 }
  const maxSteps = o.maxSteps ?? 30
  let costKnown = true

  for (let step = 1; step <= maxSteps; step++) {
    const r = await o.model.chat({ tier: o.tier, messages, tools: specs })
    usage.promptTokens += r.promptTokens
    usage.completionTokens += r.completionTokens
    if (r.costUsd === null) costKnown = false
    else usage.costUsd = (usage.costUsd ?? 0) + r.costUsd
    const reported: Usage = { ...usage, costUsd: costKnown ? usage.costUsd : null }
    o.onEvent({ type: 'usage', usage: reported })

    messages.push({ role: 'assistant', content: r.content, ...(r.toolCalls.length ? { tool_calls: r.toolCalls } : {}) })
    if (r.content) o.onEvent({ type: 'message', role: 'assistant', content: r.content })
    if (!r.toolCalls.length) return { status: 'done', answer: r.content, usage: reported, steps: step }

    if (o.budgetUsd !== undefined && costKnown && (usage.costUsd ?? 0) > o.budgetUsd) {
      o.onEvent({ type: 'error', message: `Bütçe tavanı aşıldı (${o.budgetUsd} $)` })
      return { status: 'failed', answer: null, usage: reported, steps: step }
    }

    for (const call of r.toolCalls) {
      const content = await runTool(o, byName.get(call.name), call.name, call.arguments)
      messages.push({ role: 'tool', tool_call_id: call.id, content })
      o.onEvent({ type: 'message', role: 'tool', content: content.slice(0, 4000) })
    }
  }
  o.onEvent({ type: 'error', message: `Adım sınırı (${maxSteps}) doldu` })
  return { status: 'failed', answer: null, usage: { ...usage, costUsd: costKnown ? usage.costUsd : null }, steps: maxSteps }
}

async function runTool(o: RunOptions, tool: Tool | undefined, name: string, raw: string): Promise<string> {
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
  if (tool.needsApproval) {
    const ask: ApprovalAsk = {
      action: typeof input.action === 'string' ? input.action : name,
      reason: typeof input.reason === 'string' ? input.reason : JSON.stringify(input).slice(0, 500),
    }
    if (!(await o.approve(ask))) return 'REDDEDİLDİ: kullanıcı bu adımı onaylamadı. Adımı atla ve raporda belirt.'
  }
  try {
    return await tool.run(input)
  } catch (e) {
    return `HATA: ${e instanceof Error ? e.message : String(e)}`
  }
}
