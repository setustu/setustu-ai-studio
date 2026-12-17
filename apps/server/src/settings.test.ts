import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Sandbox } from '@setustu/agent'
import { SettingsUpdate } from '@setustu/shared'
import type { Registry } from '@setustu/skills'
import { createApp } from './app.ts'
import { SettingsStore, settingsModel, testConnection, type ServerSettings } from './settings.ts'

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
