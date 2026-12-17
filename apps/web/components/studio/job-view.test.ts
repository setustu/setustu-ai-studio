import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { JobEvent } from '@setustu/shared'
import { describeTool, EMPTY, lastScript, pendingApproval, reduce, totalCost } from './job-view.ts'

const run = (events: JobEvent[]) => events.reduce(reduce, EMPTY)
const approval = { id: 'a1', jobId: 'j', action: 'Yükle', reason: 'gerekçe' }

test('araç çıktısı kendi çağrısına bağlanır, gizli araçlar işaretlenir', () => {
  const v = run([
    { type: 'status', status: 'running' },
    { type: 'tool_call', tool: 'load_skill', input: { name: 'ecommerce-listing' } },
    { type: 'message', role: 'tool', content: '# skill' },
    { type: 'tool_call', tool: 'update_plan', input: {} },
    { type: 'message', role: 'tool', content: 'ok' },
  ])
  assert.equal(v.feed.length, 2)
  assert.deepEqual(v.feed.map((f) => f.k === 'tool' && [f.tool, f.output, f.hidden]), [['load_skill', '# skill', false], ['update_plan', 'ok', true]])
})

test('onay kararı araç çıktısından okunur', () => {
  const pending = run([
    { type: 'status', status: 'running' },
    { type: 'tool_call', tool: 'request_approval', input: {} },
    { type: 'approval', request: approval },
    { type: 'status', status: 'needs_approval' },
  ])
  assert.equal(pendingApproval(pending)?.id, 'a1')
  const after = [{ type: 'message', role: 'tool', content: 'REDDEDİLDİ' } as const, { type: 'status', status: 'running' } as const].reduce(reduce, pending)
  assert.equal(pendingApproval(after), null)
  assert.ok(after.feed.some((f) => f.k === 'approval' && f.decided === 'rejected'))
  assert.equal(after.runs.length, 1, 'onaydan dönüş yeni çalıştırma sayılmaz')
})

test('maliyet çalıştırma başına toplanır, bilinmeyen maliyet toplamı bilinmez yapar', () => {
  const v = run([
    { type: 'status', status: 'running' },
    { type: 'usage', usage: { promptTokens: 1, completionTokens: 1, costUsd: 0.002 } },
    { type: 'status', status: 'done' },
    { type: 'user_message', content: 'devam' },
    { type: 'status', status: 'running' },
    { type: 'usage', usage: { promptTokens: 1, completionTokens: 1, costUsd: 0.003 } },
  ])
  assert.equal(v.runs.length, 2)
  assert.ok(Math.abs(totalCost(v.runs)! - 0.005) < 1e-9)
  assert.equal(totalCost([0.1, null]), null)
})

test('durdurulan işte süren plan adımı bekliyor olur ve ayraç eklenir', () => {
  const v = run([
    { type: 'status', status: 'running' },
    { type: 'plan', items: [{ content: 'A', status: 'completed' }, { content: 'B', status: 'in_progress' }] },
    { type: 'status', status: 'cancelled' },
  ])
  assert.deepEqual(v.plan.map((p) => p.status), ['completed', 'pending'])
  assert.equal(v.feed.at(-1)?.k, 'ended')
})

test('son betik sonucu denetim rozeti için çözülür', () => {
  const v = run([
    { type: 'tool_call', tool: 'run_script', input: { skill: 's', script: 'check.py' } },
    { type: 'message', role: 'tool', content: 'çıkış kodu: 1\n--- stdout ---\n2 uyarı\nayrıntı\n--- stderr ---\n' },
  ])
  assert.deepEqual(lastScript(v), { script: 'check.py', ok: false, summary: '2 uyarı' })
})

test('tarayıcı ve terminal olayları ayrı listelerde toplanır', () => {
  let v = EMPTY
  v = reduce(v, { type: 'browse', url: 'https://a.test', finalUrl: 'https://a.test/', status: 200, title: 'A', text: 'metin', links: [] })
  v = reduce(v, { type: 'terminal', command: 'ls', exitCode: 0, stdout: 'x', stderr: '', ms: 12 })
  v = reduce(v, { type: 'tool_call', tool: 'open_url', input: { url: 'https://b.test/yol' } })
  assert.equal(v.visits[0]?.title, 'A')
  assert.equal(v.commands[0]?.command, 'ls')
  const tool = v.feed.find((f) => f.k === 'tool')
  assert.ok(tool && tool.k === 'tool')
  assert.equal(describeTool(tool).title, 'b.test sayfası açıldı')
})

test('mesajlar zaman damgasını taşır; eski olaylarda damga yok', () => {
  let v = reduce(EMPTY, { type: 'user_message', content: 'selam', at: '2026-12-16T09:05:00.000Z' })
  v = reduce(v, { type: 'message', role: 'assistant', content: 'merhaba' })
  assert.deepEqual(v.feed[0], { k: 'user', id: 0, text: 'selam', at: '2026-12-16T09:05:00.000Z' })
  assert.deepEqual(v.feed[1], { k: 'say', id: 1, text: 'merhaba' })
})

test('akan yanıt: delta taslakta birikir, tam mesaj gelince taslak boşalır ve akışa tek mesaj girer', () => {
  let v = run([{ type: 'status', status: 'running' }, { type: 'delta', text: 'Mer' }, { type: 'delta', text: 'haba' }])
  assert.equal(v.draft, 'Merhaba')
  assert.equal(v.feed.length, 0)
  v = reduce(v, { type: 'message', role: 'assistant', content: 'Merhaba' })
  assert.equal(v.draft, '')
  assert.deepEqual(v.feed.map((f) => f.k), ['say'])
  v = reduce(reduce(v, { type: 'delta', text: 'x' }), { type: 'tool_call', tool: 'read_file', input: {} })
  assert.equal(v.draft, '')
})

test('ekler: ekler/ dosyası akışa satır olarak girmez, mesajda sürümüyle etiket olur', () => {
  const v = run([
    { type: 'file', path: 'ekler/veri.csv', version: 2, bytes: 10 },
    { type: 'user_message', content: 'Özetle', attachments: ['ekler/veri.csv'] },
  ])
  assert.deepEqual(v.feed.map((f) => f.k), ['user'])
  const u = v.feed[0]!
  assert.ok(u.k === 'user')
  assert.deepEqual(u.attachments, [{ path: 'ekler/veri.csv', version: 2 }])
  assert.equal(v.lastFile, null)
  assert.equal(v.fileTick, 1)
})
