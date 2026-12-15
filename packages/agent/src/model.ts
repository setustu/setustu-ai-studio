// Model istemcisi: LiteLLM'in OpenAI uyumlu chat/completions uç noktası.
// Katman → model adı eşlemesi ağ geçidinde durur; burada yalnız takma ad (tier-e/d/g) gönderilir.
import type { Tier } from '@setustu/shared'

export interface ToolCall {
  id: string
  name: string
  /** Modelin gönderdiği ham JSON metni. */
  arguments: string
}

export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string }

export interface ToolSpec {
  name: string
  description: string
  parameters: Record<string, unknown>
}

export interface ChatResult {
  content: string | null
  toolCalls: ToolCall[]
  promptTokens: number
  completionTokens: number
  /** Ağ geçidinin bildirdiği maliyet; bilinmiyorsa null. */
  costUsd: number | null
}

export interface ModelClient {
  chat(req: { tier: Tier; messages: ChatMessage[]; tools: ToolSpec[]; signal?: AbortSignal }): Promise<ChatResult>
}

interface WireToolCall { id: string; type: 'function'; function: { name: string; arguments: string } }

function toWire(m: ChatMessage): Record<string, unknown> {
  if (m.role === 'assistant' && m.tool_calls?.length) {
    return {
      role: 'assistant',
      content: m.content,
      tool_calls: m.tool_calls.map((c): WireToolCall => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.arguments } })),
    }
  }
  return { ...m }
}

/** models: katmanı ağ geçidindeki model adına çevirir; verilmeyen katman `tier-<k>` adıyla gider (LiteLLM yapılandırması). */
export function gatewayClient(opts: { baseUrl: string; apiKey: string; models?: Partial<Record<Tier, string>>; fetchImpl?: typeof fetch }): ModelClient {
  const f = opts.fetchImpl ?? fetch
  const url = opts.baseUrl.replace(/\/$/, '') + '/chat/completions'
  return {
    async chat({ tier, messages, tools, signal }) {
      const res = await f(url, {
        method: 'POST',
        ...(signal ? { signal } : {}),
        headers: { authorization: `Bearer ${opts.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: opts.models?.[tier] || `tier-${tier}`,
          messages: messages.map(toWire),
          ...(tools.length ? { tools: tools.map((t) => ({ type: 'function', function: t })) } : {}),
        }),
      })
      if (!res.ok) {
        const hint = opts.models?.[tier] ? '' : ` (Bu katmana model atanmamış; Ayarlar > Model katmanları'ndan seçin.)`
        throw new Error(`Ağ geçidi ${res.status}: ${(await res.text()).slice(0, 300)}${hint}`)
      }
      const data = (await res.json()) as {
        choices?: { message?: { content?: string | null; tool_calls?: WireToolCall[] } }[]
        usage?: { prompt_tokens?: number; completion_tokens?: number }
      }
      const msg = data.choices?.[0]?.message ?? {}
      const cost = Number(res.headers.get('x-litellm-response-cost'))
      return {
        content: msg.content ?? null,
        toolCalls: (msg.tool_calls ?? []).map((c) => ({ id: c.id, name: c.function.name, arguments: c.function.arguments })),
        promptTokens: data.usage?.prompt_tokens ?? 0,
        completionTokens: data.usage?.completion_tokens ?? 0,
        costUsd: Number.isFinite(cost) && res.headers.has('x-litellm-response-cost') ? cost : null,
      }
    },
  }
}
