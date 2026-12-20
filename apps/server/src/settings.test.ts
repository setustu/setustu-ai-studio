import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Sandbox } from '@setustu/agent'
import { SettingsUpdate } from '@setustu/shared'
import type { Registry } from '@setustu/skills'
import { createApp } from './app.ts'
import { openrouterCatalog, SettingsStore, settingsModel, testConnection, type ServerSettings } from './settings.ts'

const base: ServerSettings = { gatewayUrl: 'http://gw.test/v1', gatewayKey: 'gizli-anahtar', models: { e: '', d: 'claude-sonnet', g: '' }, budgetUsd: 1, maxSteps: 30 }
const registry: Registry = { list: () => [], get: () => undefined, body: async () => '' }
const sandbox: Sandbox = { run: async () => ({ exitCode: 0, stdout: '', stderr: '' }) }

test('ayarlar anahtarı dışarı vermez, güncelleme dosyaya 0600 ile yazılır', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'set-')), 'settings.json')
  const store = await SettingsStore.load(base, file)
  const { app } = createApp({ registry, model: settingsModel(store), settings: store, sandbox, jobsDir: tmpdir(), allowedOrigins: [] })
  const got = await (await app.request('/api/settings')).json() as Record<string, unknown>
  assert.equal(got.hasKey, true)
  assert.equal(JSON.stringify(got).includes('gizli'), false)

  const res = await app.request('/api/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ budgetUsd: 2.5, models: { g: 'claude-opus' } }) })
  assert.equal(res.status, 200)
  const upd = await res.json() as { budgetUsd: number; models: { d: string; g: string } }
  assert.equal(upd.budgetUsd, 2.5)
  assert.deepEqual([upd.models.d, upd.models.g], ['claude-sonnet', 'claude-opus'])
  assert.equal((await stat(file)).mode & 0o777, 0o600)
  assert.equal(JSON.parse(await readFile(file, 'utf8')).gatewayKey, 'gizli-anahtar')

  const reloaded = await SettingsStore.load({ ...base, budgetUsd: 9 }, file)
  assert.equal(reloaded.get().budgetUsd, 2.5)

  const bad = await app.request('/api/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ gatewayUrl: 'ftp://x' }) })
  assert.equal(bad.status, 400)
})

test('bağlantı denemesi araç reddini ayırt eder', async () => {
  const fake: typeof fetch = async (url) => String(url).endsWith('/models')
    ? new Response(JSON.stringify({ data: [{ id: 'claude-sonnet' }, { id: 'claude-haiku' }] }), { status: 200 })
    : new Response(JSON.stringify({ error: { message: 'Expected model, text messages and optional stream only' } }), { status: 400 })
  const r = await testConnection(base, fake)
  assert.equal(r.ok, true)
  assert.equal(r.tools, 'unsupported')
  assert.deepEqual(r.models, ['claude-sonnet', 'claude-haiku'])
  assert.match(r.message, /Expected model/)
})

test('bağlantı denemesi geçersiz anahtarı bildirir', async () => {
  const fake: typeof fetch = async () => new Response(JSON.stringify({ error: { message: 'Invalid local key' } }), { status: 401 })
  const r = await testConnection(base, fake)
  assert.equal(r.ok, false)
  assert.equal(r.status, 401)
  assert.equal(r.message, 'Invalid local key')
})

test('token tavanı: varsayılan 2 milyon, güncellenir ve dosyadan geri yüklenir; sınır dışı 400', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'ayar-')), 'settings.json')
  const store = await SettingsStore.load(base, file)
  assert.equal(store.public().tokenBudget, 2_000_000)
  await store.update({ tokenBudget: 500_000 })
  assert.equal(store.public().tokenBudget, 500_000)
  assert.equal((await SettingsStore.load(base, file)).get().tokenBudget, 500_000)
  assert.equal(SettingsUpdate.safeParse({ tokenBudget: 5 }).success, false)
})

test('OpenRouter: anahtar gizli kalır, openrouter/ modeli doğrudan OpenRouter\'a gider, diğerleri ağ geçidine', async () => {
  const store = new SettingsStore({ ...base, models: { e: 'openrouter/deepseek/deepseek-chat', d: 'claude-sonnet', g: '' } })
  const calls: Array<{ url: string; auth: string; body: Record<string, unknown> }> = []
  const fake: typeof fetch = async (url, init) => {
    calls.push({ url: String(url), auth: String((init?.headers as Record<string, string>).authorization), body: JSON.parse(String(init?.body)) })
    return new Response(JSON.stringify({ choices: [{ message: { content: 'tamam' } }], usage: { prompt_tokens: 3, completion_tokens: 1 } }), { headers: { 'content-type': 'application/json' } })
  }
  const model = settingsModel(store, fake)
  await assert.rejects(model.chat({ tier: 'e', messages: [{ role: 'user', content: 'selam' }], tools: [] }), /OpenRouter anahtarı girilmedi/)
  assert.equal(calls.length, 0)

  const pub = await store.update({ openrouterKey: 'sk-or-v1-deneme', openrouterModels: ['openrouter/deepseek/deepseek-chat', 'openrouter/deepseek/deepseek-chat'] })
  assert.equal(pub.hasOpenrouterKey, true)
  assert.deepEqual(pub.openrouterModels, ['openrouter/deepseek/deepseek-chat'])
  assert.equal(JSON.stringify(pub).includes('sk-or'), false)

  const r = await model.chat({ tier: 'e', messages: [{ role: 'user', content: 'selam' }], tools: [] })
  assert.equal(r.content, 'tamam')
  assert.equal(calls[0]!.url, 'https://openrouter.ai/api/v1/chat/completions')
  assert.equal(calls[0]!.auth, 'Bearer sk-or-v1-deneme')
  assert.equal(calls[0]!.body.model, 'deepseek/deepseek-chat')
  assert.deepEqual(calls[0]!.body.provider, { data_collection: 'deny' })

  await model.chat({ tier: 'd', messages: [{ role: 'user', content: 'selam' }], tools: [] })
  assert.equal(calls[1]!.url, 'http://gw.test/v1/chat/completions')
  assert.equal(calls[1]!.auth, 'Bearer gizli-anahtar')
  assert.equal(calls[1]!.body.provider, undefined)

  await model.chat({ tier: 'd', model: 'openrouter/qwen/qwen3-coder', messages: [{ role: 'user', content: 'selam' }], tools: [] })
  assert.equal(calls[2]!.body.model, 'qwen/qwen3-coder')

  const cleared = await store.update({ openrouterKey: '', openrouterModels: [] })
  assert.equal(cleared.hasOpenrouterKey, false)
  assert.deepEqual(cleared.openrouterModels, [])
  assert.equal(SettingsUpdate.safeParse({ openrouterModels: ['deepseek/deepseek-chat'] }).success, false)
  assert.equal(SettingsUpdate.safeParse({ openrouterKey: 'kötü anahtar' }).success, false)
})

test('OpenRouter kataloğu: ücretsiz önce, ucuzdan pahalıya; metin dışı ve bozuk kayıtlar elenir; fiyat dönmez', async () => {
  const fake: typeof fetch = async () => new Response(JSON.stringify({ data: [
    { id: 'b/pahali', name: 'Pahalı', context_length: 200000, pricing: { prompt: '0.00001', completion: '0.00003' }, supported_parameters: ['tools'] },
    { id: 'a/ucuz', name: 'Ucuz', context_length: 64000, pricing: { prompt: '0.0000001', completion: '0.0000002' }, supported_parameters: [] },
    { id: 'c/bedava:free', name: 'Bedava', pricing: { prompt: '0', completion: '0' }, supported_parameters: ['tools'] },
    { id: 'd/resim', name: 'Resim', pricing: { prompt: '0', completion: '0' }, architecture: { input_modalities: ['text'], output_modalities: ['image'] } },
    { id: 'e/bozuk', name: 'Bozuk', pricing: { prompt: '-1', completion: '0' } },
    { id: 'kötü id', name: 'X', pricing: { prompt: '0', completion: '0' } },
    { id: 'a/ucuz:batch', name: 'Toplu', pricing: { prompt: '0.00000001', completion: '0.00000001' } },
  ] }))
  const list = await openrouterCatalog(fake)
  assert.deepEqual(list.map((m) => m.id), ['openrouter/c/bedava:free', 'openrouter/a/ucuz', 'openrouter/b/pahali'])
  assert.deepEqual(list[0], { id: 'openrouter/c/bedava:free', name: 'Bedava', context: null, tools: true, free: true })
  assert.equal(JSON.stringify(list).includes('price'), false)
  await assert.rejects(openrouterCatalog(async () => new Response('x', { status: 500 })), /HTTP 500/)
})

test('OpenRouter: seçilen modeller anahtar varken model listesine eklenir; katalog yalnız yöneticiye', async () => {
  const store = new SettingsStore({ ...base, openrouterKey: 'sk-or-v1-deneme', openrouterModels: ['openrouter/a/ucuz'] })
  const fake: typeof fetch = async (url) => String(url).startsWith('https://openrouter.ai')
    ? new Response(JSON.stringify({ data: [{ id: 'a/ucuz', name: 'Ucuz', pricing: { prompt: '0', completion: '0' } }] }))
    : new Response(JSON.stringify({ data: [{ id: 'claude-sonnet' }] }))
  const realFetch = globalThis.fetch
  globalThis.fetch = fake
  try {
    const { app } = createApp({ registry, model: settingsModel(store, fake), settings: store, sandbox, jobsDir: tmpdir(), allowedOrigins: [], fetchImpl: fake })
    const models = await (await app.request('/api/models')).json() as { models: string[] }
    assert.deepEqual(models.models, ['claude-sonnet', 'openrouter/a/ucuz'])
    const cat = await (await app.request('/api/settings/openrouter/models')).json() as { models: Array<{ id: string }> }
    assert.deepEqual(cat.models.map((m) => m.id), ['openrouter/a/ucuz'])
  } finally { globalThis.fetch = realFetch }
})
