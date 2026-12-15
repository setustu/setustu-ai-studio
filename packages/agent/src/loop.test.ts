import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { JobEvent } from '@setustu/shared'
import { approvalTool, dockerArgs, fileTools, inside, runAgent, type ChatResult, type ModelClient } from './index.ts'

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
