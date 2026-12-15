import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compactHistory, estimateTokens, runAgent, splitSummary, SUMMARY_MARK, type ChatMessage, type ModelClient } from './index.ts'

const big = (n: number) => 'x'.repeat(n)
const summarizer = (out: string | Error, seen: ChatMessage[][] = []): ModelClient => ({
  async chat(req) {
    seen.push(req.messages)
    if (out instanceof Error) throw out
    return { content: out, toolCalls: [], promptTokens: 10, completionTokens: 5, costUsd: 0 }
  },
})

function convo(steps: number, toolSize: number): ChatMessage[] {
  const m: ChatMessage[] = [{ role: 'system', content: 'SİSTEM' }, { role: 'user', content: 'Kahve fotoğrafı üret' }]
  for (let i = 0; i < steps; i++) {
    m.push({ role: 'assistant', content: null, tool_calls: [{ id: `c${i}`, name: 'read_file', arguments: `{"path":"f${i}"}` }] })
    m.push({ role: 'tool', tool_call_id: `c${i}`, content: big(toolSize) })
  }
  m.push({ role: 'user', content: 'Şimdi daha sıcak tonlar' })
  return m
}

test('eşik altında dokunulmaz', async () => {
  const m = convo(2, 100)
  const r = await compactHistory(m, { maxTokens: 10_000, keepTokens: 1000, model: summarizer('x'), tier: 'd' })
  assert.equal(r.changed, 'none')
  assert.equal(r.messages, m)
})

test('önce eski araç çıktıları kırpılır; yetiyorsa özet çağrılmaz', async () => {
  const seen: ChatMessage[][] = []
  const m = convo(10, 7_000)
  const r = await compactHistory(m, { maxTokens: 15_000, keepTokens: 2_000, keepToolOutputs: 2, clipChars: 500, model: summarizer('x', seen), tier: 'd' })
  assert.equal(r.changed, 'clipped')
  assert.equal(seen.length, 0)
  const tools = r.messages.filter((x) => x.role === 'tool')
  assert.match(tools[0]!.content, /kısaltıldı/)
  assert.equal(tools.at(-1)!.content.length, 7_000)
  assert.ok(r.after < r.before)
})

test('gerekirse eski kısım durum özetine çevrilir; araç çağrısı ile sonucu ayrılmaz; son mesaj korunur', async () => {
  const seen: ChatMessage[][] = []
  const m = convo(12, 3_000)
  const r = await compactHistory(m, { maxTokens: 3_000, keepTokens: 2_500, keepToolOutputs: 1, clipChars: 1_500, model: summarizer('## Hedef\nKahve fotoğrafı', seen), tier: 'd' })
  assert.equal(r.changed, 'summarized')
  assert.equal(r.messages[0]!.role, 'system')
  assert.match(r.messages[0]!.content, /^SİSTEM/)
  assert.equal(splitSummary(String(r.messages[0]!.content)).summary?.includes('Kahve fotoğrafı'), true)
  assert.notEqual(r.messages[1]!.role, 'tool')
  // Korunan her araç sonucunun çağrısı da korunmuş olmalı.
  const ids = new Set(r.messages.flatMap((x) => (x.role === 'assistant' ? (x.tool_calls ?? []).map((c) => c.id) : [])))
  for (const x of r.messages) if (x.role === 'tool') assert.ok(ids.has(x.tool_call_id))
  assert.deepEqual(r.messages.at(-1), { role: 'user', content: 'Şimdi daha sıcak tonlar' })
  assert.match(String(seen[0]![1]!.content), /Kahve fotoğrafı üret/)
  assert.ok(r.after < r.before)
})

test('ikinci sıkıştırmada önceki özet yenisiyle birleştirilir', async () => {
  const seen: ChatMessage[][] = []
  const m = convo(12, 3_000)
  m[0] = { role: 'system', content: `SİSTEM${SUMMARY_MARK}# eski\nESKİ-ÖZET` }
  const r = await compactHistory(m, { maxTokens: 3_000, keepTokens: 2_500, model: summarizer('YENİ-ÖZET', seen), tier: 'd' })
  assert.match(String(seen[0]![1]!.content), /ÖNCEKİ ÖZET:\n# eski\nESKİ-ÖZET/)
  const s = splitSummary(String(r.messages[0]!.content))
  assert.equal(s.base, 'SİSTEM')
  assert.match(s.summary!, /YENİ-ÖZET/)
  assert.doesNotMatch(s.summary!, /ESKİ-ÖZET/)
})

test('özetleme başarısızsa kırpılmış geçmişle devam edilir', async () => {
  const m = convo(12, 3_000)
  const r = await compactHistory(m, { maxTokens: 3_000, keepTokens: 2_500, model: summarizer(new Error('ağ')), tier: 'd' })
  assert.equal(r.changed, 'clipped')
})

test('runAgent: büyük geçmişle sıkıştırır, olay yayar, her adımda geçmişi bildirir', async () => {
  const calls: ChatMessage[][] = []
  const model: ModelClient = {
    async chat(req) {
      calls.push(req.messages)
      if (!req.tools.length) return { content: 'ÖZET', toolCalls: [], promptTokens: 1, completionTokens: 1, costUsd: 0 }
      return { content: 'Tamam', toolCalls: [], promptTokens: 1, completionTokens: 1, costUsd: 0 }
    },
  }
  const events: string[] = []
  const saved: number[] = []
  const r = await runAgent({
    task: 'devam', tier: 'd', system: 'S', history: convo(12, 3_000), model, tools: [{ name: 't', description: '', parameters: {}, run: async () => '' }],
    approve: async () => true, onEvent: (e) => events.push(e.type), onHistory: (m) => saved.push(m.length),
    compact: { maxTokens: 3_000, keepTokens: 2_500 },
  })
  assert.equal(r.status, 'done')
  assert.ok(events.includes('compacted'))
  assert.ok(saved.length >= 2)
  assert.ok(estimateTokens(calls.at(-1)!) < estimateTokens(convo(12, 3_000)))
  assert.equal(calls.at(-1)!.at(-2)?.content, 'devam')
})
