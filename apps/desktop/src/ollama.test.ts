import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Ollama, type OllamaState } from './ollama.ts'

function fake(o: { down?: boolean; pull?: string[]; chatStatus?: number } = {}) {
  const calls: { url: string; method: string; body?: string }[] = []
  const f = (async (url: string, init?: RequestInit) => {
    const path = url.replace('http://127.0.0.1:11434', '')
    calls.push({ url: path, method: init?.method ?? 'GET', ...(typeof init?.body === 'string' ? { body: init.body } : {}) })
    if (o.down) throw new TypeError('fetch failed')
    if (path === '/api/version') return Response.json({ version: '0.12.0' })
    if (path === '/api/tags') return Response.json({ models: [
      { name: 'qwen3:8b', size: 5_200_000_000, details: { parameter_size: '8.2B', quantization_level: 'Q4_K_M' } },
      { name: 'gpt-oss:120b-cloud', size: 0 },
      { name: 'uzak', remote_host: 'https://ollama.com' },
    ] })
    if (path === '/api/pull') return new Response((o.pull ?? []).join('\n') + '\n')
    if (path === '/api/delete') return new Response(null, { status: 200 })
    if (path === '/v1/chat/completions') {
      if (o.chatStatus) return new Response(JSON.stringify({ error: { message: 'model çok büyük' } }), { status: o.chatStatus })
      return new Response('data: {"choices":[{"delta":{"content":"Mer"}}]}\n\ndata: {"choices":[{"delta":{"content":"haba"}}]}\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } })
    }
    return new Response('yok', { status: 404 })
  }) as unknown as typeof fetch
  const states: OllamaState[] = []
  const ol = new Ollama({ host: 'http://127.0.0.1:11434', fetch: f, onChange: (s) => states.push(s) })
  return { ol, calls, states }
}

test('ollama: yüklü modeller listelenir, bulut modelleri ayıklanır; çalışmıyorsa okunur ileti', async () => {
  const { ol } = fake()
  const st = await ol.refresh()
  assert.equal(st.running, true)
  assert.equal(st.version, '0.12.0')
  assert.deepEqual(st.models.map((m) => [m.name, m.params, m.quant]), [['qwen3:8b', '8.2B', 'Q4_K_M']])
  assert.deepEqual(ol.names(), ['qwen3:8b'])
  const down = await fake({ down: true }).ol.refresh()
  assert.equal(down.running, false)
  assert.match(down.message, /Ollama çalışmıyor/)
})

test('ollama: indirme ilerlemesi yüzde olarak bildirilir; hata satırı başarısız sayılır; geçersiz ad reddedilir', async () => {
  const ok = fake({ pull: ['{"status":"pulling manifest"}', '{"status":"pulling abc","total":200,"completed":50}', '{"status":"success"}'] })
  await ok.ol.pull('gemma3:4b')
  const p = ok.states.flatMap((s) => s.pulls).filter((x) => x.model === 'gemma3:4b')
  assert.ok(p.some((x) => x.percent === 25 && x.status === 'İndiriliyor…'))
  assert.equal(ok.ol.state().pulls.at(-1)?.done, true)
  assert.equal(ok.ol.state().pulls.at(-1)?.error, undefined)
  assert.equal(JSON.parse(ok.calls.find((c) => c.url === '/api/pull')!.body!).model, 'gemma3:4b')

  const bad = fake({ pull: ['{"error":"pull model manifest: file does not exist"}'] })
  await bad.ol.pull('yok:1b')
  assert.match(bad.ol.state().pulls.at(-1)?.error ?? '', /does not exist/)
  await assert.rejects(ok.ol.pull('../etc; rm'), /Geçersiz model adı/)
})

test('ollama: istek yalnız yüklü modele gider, yanıt parça parça iletilir; hata okunur gelir', async () => {
  const { ol, calls } = fake()
  await ol.refresh()
  const got: string[] = []
  await ol.chat(JSON.stringify({ model: 'qwen3:8b', messages: [], stream: true }), async (d) => { got.push(d) }, new AbortController().signal)
  assert.match(got.join(''), /"Mer".*"haba".*\[DONE\]/s)
  assert.ok(calls.some((c) => c.url === '/v1/chat/completions'))
  await assert.rejects(ol.chat(JSON.stringify({ model: 'llama3:70b' }), async () => {}, new AbortController().signal), /yüklü değil/)

  const err = fake({ chatStatus: 500 })
  await err.ol.refresh()
  await assert.rejects(err.ol.chat(JSON.stringify({ model: 'qwen3:8b' }), async () => {}, new AbortController().signal), /model çok büyük/)
})
