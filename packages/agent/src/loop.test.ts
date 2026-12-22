import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { JobEvent, PlanItem } from '@setustu/shared'
import { approvalTool, dockerArgs, fileTools, imageTool, inside, listFiles, planTool, readVersion, runAgent, ModelError, type ChatMessage, type ChatResult, type ModelClient, type ToolOutput } from './index.ts'

/** Sırayla verilen yanıtları döndüren sahte model. */
function scripted(replies: Partial<ChatResult>[]): ModelClient & { calls: number } {
  const m = {
    calls: 0,
    async chat() {
      const r = replies[m.calls++] ?? { content: 'bitti' }
      return { content: null, toolCalls: [], promptTokens: 10, completionTokens: 5, costUsd: 0.001, ...r }
    },
  }
  return m
}

const textOf = (r: string | ToolOutput) => (typeof r === 'string' ? r : r.text)
const call = (name: string, args: object, id = name) => ({ id, name, arguments: JSON.stringify(args) })

test('ajan dosya yazar, maliyeti toplar ve bitirir', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'studio-'))
  const events: JobEvent[] = []
  const model = scripted([{ toolCalls: [call('write_file', { path: 'out/a.md', content: 'merhaba' })] }, { content: 'Rapor' }])
  const r = await runAgent({
    task: 't', tier: 'e', system: 's', model, tools: fileTools(dir),
    approve: async () => true, onEvent: (e) => events.push(e),
  })
  assert.equal(r.status, 'done')
  assert.equal(r.answer, 'Rapor')
  assert.equal(await readFile(join(dir, 'out/a.md'), 'utf8'), 'merhaba')
  assert.equal(r.usage.promptTokens, 20)
  assert.ok(Math.abs((r.usage.costUsd ?? 0) - 0.002) < 1e-9)
  assert.ok(events.some((e) => e.type === 'tool_call' && e.tool === 'write_file'))
})

test('onay reddedilirse araç çalışmaz, model bunu öğrenir', async () => {
  let ran = false
  const tool = { ...approvalTool, run: async () => { ran = true; return 'ok' } }
  const asks: string[] = []
  const model = scripted([{ toolCalls: [call('request_approval', { action: 'yayınla', reason: 'listeyi yükle' })] }])
  const r = await runAgent({
    task: 't', tier: 'd', system: 's', model, tools: [tool],
    approve: async (a) => { asks.push(a.action); return false }, onEvent: () => {},
  })
  assert.equal(ran, false)
  assert.deepEqual(asks, ['yayınla'])
  assert.equal(r.status, 'done')
})

test('bilinmeyen maliyet null olarak raporlanır', async () => {
  const model = scripted([{ content: 'x', costUsd: null }])
  const r = await runAgent({ task: 't', tier: 'e', system: 's', model, tools: [], approve: async () => true, onEvent: () => {} })
  assert.equal(r.usage.costUsd, null)
})

test('bütçe tavanı aşılınca iş durur', async () => {
  const model = scripted([{ costUsd: 5, toolCalls: [call('nope', {})] }])
  const r = await runAgent({
    task: 't', tier: 'g', system: 's', model, tools: [], budgetUsd: 1, approve: async () => true, onEvent: () => {},
  })
  assert.equal(r.status, 'failed')
})

test('adım sınırı sonsuz döngüyü keser', async () => {
  const model = { async chat() { return { content: null, toolCalls: [call('nope', {})], promptTokens: 1, completionTokens: 1, costUsd: 0 } } }
  const r = await runAgent({ task: 't', tier: 'e', system: 's', model, tools: [], maxSteps: 3, approve: async () => true, onEvent: () => {} })
  assert.equal(r.status, 'failed')
  assert.equal(r.steps, 3)
})

test('iş klasörü dışına çıkan yol reddedilir', () => {
  assert.throws(() => inside('/w/job', '../x'))
  assert.throws(() => inside('/w/job', '/etc/passwd'))
  assert.equal(inside('/w/job', 'a/b.md'), '/w/job/a/b.md')
})

test('sandbox ağsız, salt okunur skill ve sınırlarla çalışır', () => {
  const a = dockerArgs({ image: 'img' }, { skillDir: '/s', script: 'x.py', args: ['/work/a.json'], jobDir: '/j' })
  const s = a.join(' ')
  for (const want of ['--network none', '--read-only', '--cap-drop ALL', '/s:/skill:ro', '/j:/work:rw', 'python3 /skill/scripts/x.py /work/a.json']) {
    assert.ok(s.includes(want), want)
  }
})

test('iş sürerken gelen mesaj sonraki adımda modele gider', async () => {
  const inbox = ['başlığı kısalt']
  const seen: string[] = []
  const model: ModelClient = {
    async chat({ messages }) {
      seen.push(messages.map((m) => m.role).join(','))
      return { content: 'tamam', toolCalls: [], promptTokens: 1, completionTokens: 1, costUsd: 0 }
    },
  }
  let drained = false
  const r = await runAgent({
    task: 't', tier: 'd', system: 's', model, tools: [], approve: async () => true, onEvent: () => {},
    drainInbox: () => (drained ? [] : ((drained = true), inbox)),
  })
  assert.equal(r.status, 'done')
  assert.equal(seen[0], 'system,user,user')
  assert.equal(r.messages.at(-1)?.role, 'assistant')
})

test('model bitirdikten sonra gelen mesaj konuşmayı sürdürür', async () => {
  let calls = 0
  const model: ModelClient = { async chat() { calls++; return { content: `y${calls}`, toolCalls: [], promptTokens: 1, completionTokens: 1, costUsd: 0 } } }
  const queue = [[], ['bir şey daha']]
  const r = await runAgent({
    task: 't', tier: 'd', system: 's', model, tools: [], approve: async () => true, onEvent: () => {},
    drainInbox: () => queue.shift() ?? [],
  })
  assert.equal(calls, 2)
  assert.equal(r.answer, 'y2')
})

test('durdurulan iş cancelled döner ve araç çalışmaz', async () => {
  const ac = new AbortController()
  let ran = false
  const tool = { name: 'x', description: '', parameters: {}, run: async () => { ran = true; return '' } }
  const model: ModelClient = {
    async chat() { ac.abort(); return { content: null, toolCalls: [call('x', {})], promptTokens: 1, completionTokens: 1, costUsd: 0 } },
  }
  const r = await runAgent({ task: 't', tier: 'd', system: 's', model, tools: [tool], signal: ac.signal, approve: async () => true, onEvent: () => {} })
  assert.equal(r.status, 'cancelled')
  assert.equal(ran, false)
  assert.equal(r.messages.at(-1)?.role, 'tool')
})

test('geçmişle sürdürme sistem mesajını tekrarlamaz', async () => {
  let roles = ''
  const model: ModelClient = { async chat({ messages }) { roles = messages.map((m) => m.role).join(','); return { content: 'ok', toolCalls: [], promptTokens: 1, completionTokens: 1, costUsd: 0 } } }
  const history = [{ role: 'system' as const, content: 's' }, { role: 'user' as const, content: 'a' }, { role: 'assistant' as const, content: 'b' }]
  await runAgent({ task: 'c', tier: 'd', system: 'yok sayılır', history, model, tools: [], approve: async () => true, onEvent: () => {} })
  assert.equal(roles, 'system,user,assistant,user')
})

test('dosya yazımı sürüm tutar, eski sürüm okunur', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'studio-'))
  const writes: number[] = []
  const [, write] = fileTools(dir, (w) => writes.push(w.version))
  await write!.run({ path: 'a/x.md', content: 'bir' })
  await write!.run({ path: 'a/x.md', content: 'iki' })
  assert.deepEqual(writes, [1, 2])
  assert.equal((await readVersion(dir, 'a/x.md', 1)).toString(), 'bir')
  assert.equal((await readVersion(dir, 'a/x.md')).toString(), 'iki')
  const files = await listFiles(dir)
  assert.deepEqual(files.map((f) => [f.path, f.version]), [['a/x.md', 2]])
  await assert.rejects(write!.run({ path: '.studio/versions/a/x.md/9', content: 'kötü' }))
})

test('plan aracı adımları doğrular', async () => {
  const plans: PlanItem[][] = []
  const tool = planTool((p) => plans.push(p))
  await tool.run({ items: [{ content: 'a', status: 'completed' }, { content: 'b', status: 'in_progress' }] })
  assert.equal(plans[0]?.length, 2)
  await assert.rejects(tool.run({ items: [{ content: 'a', status: 'in_progress' }, { content: 'b', status: 'in_progress' }] }))
  await assert.rejects(tool.run({ items: [{ content: 'a', status: 'bitti' }] }))
})

test('ağ geçidi istemcisi katmanı verilen model adına çevirir', async () => {
  const { gatewayClient } = await import('./model.ts')
  const sent: string[] = []
  const fetchImpl = (async (_u: unknown, init?: RequestInit) => {
    sent.push((JSON.parse(String(init?.body)) as { model: string }).model)
    return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 })
  }) as typeof fetch
  const c = gatewayClient({ baseUrl: 'http://x/v1', apiKey: 'k', models: { d: 'gercek-model' }, fetchImpl })
  await c.chat({ tier: 'd', messages: [], tools: [] })
  await c.chat({ tier: 'g', messages: [], tools: [] })
  assert.deepEqual(sent, ['gercek-model', 'tier-g'])
})

test('generate_image: zemin varsayılan olarak dolu, saydamlık yalnız istenince; dosya sürümlenir', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'img-'))
  const jobs: unknown[] = []
  const tool = imageTool(async (job) => { jobs.push(job); return { bytes: new Uint8Array([1, 2, 3]) } }, dir)
  assert.match(textOf(await tool.run({ prompt: 'kahve', path: 'g/kahve.jpg' })), /g\/kahve.jpg \(sürüm 1, 3 bayt\)/)
  assert.deepEqual(jobs[0], { prompt: 'kahve', background: 'opaque', format: 'jpeg', size: 'auto' })
  await tool.run({ prompt: 'post', path: 'post.png' })
  assert.deepEqual(jobs[1], { prompt: 'post', background: 'opaque', format: 'png', size: 'auto' })
  await tool.run({ prompt: 'ikon', path: 'ikon.PNG', size: '1024x1024', transparent: true })
  assert.deepEqual(jobs[2], { prompt: 'ikon', background: 'transparent', format: 'png', size: '1024x1024' })
  assert.deepEqual([...(await readFile(join(dir, 'g/kahve.jpg')))], [1, 2, 3])
  await assert.rejects(tool.run({ prompt: 'x', path: 'a.gif' }), /\.jpg, \.jpeg ya da \.png/)
  await assert.rejects(tool.run({ prompt: 'x', path: 'a.jpg', transparent: true }), /Saydam zemin/)
  assert.equal(jobs.length, 3)
})

test('generate_image: post ölçüsü ve logo son adıma gider; logo inmezse üretim başlamaz; son adım bozulursa görsel kaybolmaz', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'img-'))
  let made = 0
  const gen = async (job: { size: string }) => { made++; assert.equal(job.size, '1024x1536'); return { bytes: new Uint8Array([1]) } }
  const args = { prompt: 'post', path: 'post.jpg', post_size: '1080x1350', logo: 'https://a.test/logo.svg', logo_position: 'ust-sol' }
  const seen: unknown[] = []
  const ok = imageTool(gen, dir, { finish: async (j) => { seen.push(j); return new Uint8Array([9, 9]) }, download: async () => new Uint8Array([7]) })
  await ok.run(args)
  assert.deepEqual(seen, [{ bytes: new Uint8Array([1]), format: 'jpeg', postSize: '1080x1350', logo: new Uint8Array([7]), logoPosition: 'ust-sol' }])
  assert.deepEqual([...(await readFile(join(dir, 'post.jpg')))], [9, 9])
  const noLogo = imageTool(gen, dir, { finish: async (j) => j.bytes, download: async () => { throw new Error('HTTP 404') } })
  await assert.rejects(noLogo.run(args), /404/)
  assert.equal(made, 1)
  const broken = imageTool(gen, dir, { finish: async () => { throw new Error('araç yok') }, download: async () => new Uint8Array([7]) })
  assert.match(textOf(await broken.run(args)), /ham haliyle kaydedildi: araç yok/)
})

test('model istemcisi: onDelta ile akış ister, metni parça parça verir, araç çağrısını birleştirir', async () => {
  const { gatewayClient } = await import('./model.ts')
  const sse = [
    { choices: [{ delta: { content: 'Mer' } }] },
    { choices: [{ delta: { content: 'haba' } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'oku', arguments: '{"a":' } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '1}' } }] } }] },
  ].map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n'
  let body: Record<string, unknown> = {}
  const fetchImpl = (async (_u: string, init: RequestInit) => {
    body = JSON.parse(String(init.body))
    // Parçaları ayrı ayrı ve satır ortasından bölerek gönder.
    const enc = new TextEncoder()
    const stream = new ReadableStream({ start(ctl) { for (let i = 0; i < sse.length; i += 7) ctl.enqueue(enc.encode(sse.slice(i, i + 7))); ctl.close() } })
    return new Response(stream, { headers: { 'content-type': 'text/event-stream' } })
  }) as typeof fetch
  const parts: string[] = []
  const r = await gatewayClient({ baseUrl: 'http://x/v1', apiKey: 'k', fetchImpl }).chat({ tier: 'd', messages: [{ role: 'user', content: 'x' }], tools: [], onDelta: (t) => parts.push(t) })
  assert.equal(body.stream, true)
  assert.equal(parts.join(''), 'Merhaba')
  assert.equal(r.content, 'Merhaba')
  assert.deepEqual(r.toolCalls, [{ id: 'c1', name: 'oku', arguments: '{"a":1}' }])
})

test('model istemcisi: meşgul (429 + Retry-After) yeniden dener; kota 429 hemen okunur hata verir', async () => {
  const { gatewayClient } = await import('./model.ts')
  let n = 0
  const busy = (async () => {
    n++
    if (n < 3) return new Response('{"error":{"message":"meşgul"}}', { status: 429, headers: { 'retry-after': '3' } })
    return Response.json({ choices: [{ message: { content: 'tamam' } }] })
  }) as typeof fetch
  const r = await gatewayClient({ baseUrl: 'http://x/v1', apiKey: 'k', fetchImpl: busy, retryWaitMs: () => 1 }).chat({ tier: 'd', messages: [], tools: [] })
  assert.equal(r.content, 'tamam')
  assert.equal(n, 3)
  const quota = (async () => new Response('{"error":{"message":"Claude hesabının kullanım sınırı doldu"}}', { status: 429 })) as typeof fetch
  await assert.rejects(
    gatewayClient({ baseUrl: 'http://x/v1', apiKey: 'k', models: { d: 'm' }, fetchImpl: quota, retryWaitMs: () => 1 }).chat({ tier: 'd', messages: [], tools: [] }),
    /Model yanıt vermedi \(429\): Claude hesabının kullanım sınırı doldu$/,
  )
})

test('token tavanı: aşılınca iş durur, araç çalışmaz ve neden yazılır', async () => {
  const events: JobEvent[] = []
  let ran = 0
  const tool = { name: 'say', description: 'd', parameters: { type: 'object', properties: {} }, run: async () => { ran++; return 'ok' } }
  const model = scripted([
    { toolCalls: [call('say', {})], promptTokens: 6000, completionTokens: 100 },
    { toolCalls: [call('say', {})], promptTokens: 6000, completionTokens: 100 },
    { content: 'bitti' },
  ])
  const r = await runAgent({ task: 't', tier: 'd', system: 's', model, tools: [tool], tokenBudget: 10_000, approve: async () => true, onEvent: (e) => events.push(e) })
  assert.equal(r.status, 'failed')
  assert.equal(ran, 1)
  assert.equal(r.usage.promptTokens + r.usage.completionTokens, 12_200)
  assert.ok(events.some((e) => e.type === 'error' && /Token tavanı aşıldı.*12\.200/.test(e.message)))
})

test('kullanım bildirilmezse tahmin edilir; bildirilirse olduğu gibi kalır', async () => {
  const { withEstimate } = await import('./model.ts')
  const base = { content: 'abcdefgh', toolCalls: [], promptTokens: 0, completionTokens: 0, costUsd: null }
  assert.deepEqual(withEstimate(base, 'x'.repeat(400)), { ...base, promptTokens: 100, completionTokens: 2 })
  const real = { ...base, promptTokens: 7, completionTokens: 3 }
  assert.equal(withEstimate(real, 'x'.repeat(400)), real)
})

test('görseller OpenAI parçası olarak gider; yalnız son 4 görsel, öncekiler adıyla; tahmin base64 saymaz', async () => {
  const { gatewayClient } = await import('./model.ts')
  let body: { messages: Array<{ role: string; content: unknown }> } | undefined
  const fetchImpl = (async (_u: string, init: RequestInit) => {
    body = JSON.parse(String(init.body))
    return Response.json({ choices: [{ message: { content: 'tamam' } }] })
  }) as typeof fetch
  const img = (n: string) => ({ name: n, mime: 'image/png' as const, data: 'A'.repeat(400_000) })
  const c = gatewayClient({ baseUrl: 'http://x/v1', apiKey: 'k', fetchImpl })
  const r = await c.chat({
    tier: 'd', tools: [],
    messages: [
      { role: 'user', content: 'eski', images: [img('a.png'), img('b.png')] },
      { role: 'user', content: 'yeni', images: [img('c.png'), img('d.png'), img('e.png')] },
    ],
  })
  const [old, latest] = body!.messages
  assert.equal(typeof old!.content, 'string')
  assert.match(old!.content as string, /\[Görsel: a\.png\] \(daha önce gösterildi\)/)
  const parts = latest!.content as Array<{ type: string; image_url?: { url: string } }>
  assert.equal(parts.filter((p) => p.type === 'image_url').length, 3)
  assert.ok(parts[2]!.image_url!.url.startsWith('data:image/png;base64,AAAA'))
  // 1,2 MB base64 tokene sayılmaz: görsel başına ~1600.
  assert.ok(r.promptTokens < 10_000, String(r.promptTokens))
})

test('generate_image sonucu modele gösterilir: küçük kopya, sınırlı yeniden üretim', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'img-'))
  const gen = async () => ({ bytes: new Uint8Array([1, 2, 3]) })
  const tool = imageTool(gen, dir, { preview: async () => new Uint8Array([5]) })
  const first = await tool.run({ prompt: 'x', path: 'a.png' }) as ToolOutput
  assert.deepEqual(first.images, [{ name: 'a.png', mime: 'image/jpeg', data: Buffer.from([5]).toString('base64') }])
  assert.match(first.text, /kalan hak: 2/)
  await tool.run({ prompt: 'x', path: 'a.png' })
  assert.match(textOf(await tool.run({ prompt: 'x', path: 'a.png' })), /hakkın bitti/)
  await assert.rejects(tool.run({ prompt: 'x', path: 'a.png' }), /3 kez üretildi/)
  // Küçültme bozulursa asıl dosya gösterilir; o da çok büyükse gösterilemediği söylenir.
  const raw = await imageTool(gen, dir, { preview: async () => { throw new Error('yok') } }).run({ prompt: 'x', path: 'b.png' }) as ToolOutput
  assert.equal(raw.images![0]!.mime, 'image/png')
  const huge = await imageTool(async () => ({ bytes: new Uint8Array(3_750_001) }), dir).run({ prompt: 'x', path: 'c.png' })
  assert.match(String(huge), /gösterilemedi/)
})

test('araç görseli bitişik araç yanıtlarından sonra gider; aynı dosyanın yalnız son sürümü gönderilir', async () => {
  const { gatewayClient } = await import('./model.ts')
  let sent: { role: string; content: unknown }[] = []
  const fetchImpl = (async (_u: string, init: RequestInit) => {
    sent = JSON.parse(String(init.body)).messages
    return Response.json({ choices: [{ message: { content: 'ok' } }] })
  }) as typeof fetch
  const img = (data: string) => ({ name: 'post.png', mime: 'image/jpeg' as const, data })
  await gatewayClient({ baseUrl: 'http://x/v1', apiKey: 'k', fetchImpl }).chat({ tier: 'd', tools: [], messages: [
    { role: 'user', content: 't' },
    { role: 'assistant', content: null, tool_calls: [call('g', {}, '1')] },
    { role: 'tool', tool_call_id: '1', content: 'v1', images: [img('AAAA')] },
    { role: 'assistant', content: null, tool_calls: [call('g', {}, '2'), call('h', {}, '3')] },
    { role: 'tool', tool_call_id: '2', content: 'v2', images: [img('BBBB')] },
    { role: 'tool', tool_call_id: '3', content: 'h' },
  ] })
  assert.equal(sent.map((m) => m.role).join(','), 'user,assistant,tool,assistant,tool,tool,user')
  assert.ok(sent.every((m) => !('images' in m)))
  const body = JSON.stringify(sent)
  assert.ok(body.includes('BBBB') && !body.includes('AAAA'))
})

test('görsel okuyamayan model isteği reddederse görsel çıkarılıp bir kez daha denenir; başka hata denenmez', async () => {
  const seen: ChatMessage[][] = []
  const tool = { name: 'g', description: '', parameters: {}, run: async () => ({ text: 'kaydedildi', images: [{ name: 'a.png', mime: 'image/png' as const, data: 'AAAA' }] }) }
  const make = (status: number): ModelClient => ({
    async chat({ messages }) {
      seen.push(messages)
      const base = { content: null, toolCalls: [], promptTokens: 1, completionTokens: 1, costUsd: 0 }
      if (messages.length === 2) return { ...base, toolCalls: [call('g', {})] }
      if (messages.some((m) => m.role === 'tool' && m.images)) throw new ModelError(status, 'image yok')
      return { ...base, content: 'bitti' }
    },
  })
  const opts = { task: 't', tier: 'd' as const, system: 's', tools: [tool], approve: async () => true, onEvent: () => {} }
  const r = await runAgent({ ...opts, model: make(404) })
  assert.equal(r.answer, 'bitti')
  assert.match(String(r.messages.find((m) => m.role === 'tool')?.content), /göremiyor/)
  assert.equal(seen.length, 3)
  await assert.rejects(runAgent({ ...opts, model: make(429) }), /image yok/)
})
