import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { AuthStore, authRoutes, requireAuth } from './auth.ts'
import { SetprojectData } from './setproject-data.ts'

const TOKEN = 'okuma-anahtari-'.padEnd(43, 'x')
const LIST = [
  { name: 'company_overview', description: 'Sayılar', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } },
  { name: 'delete_client', description: 'Siler', inputSchema: { type: 'object' }, annotations: { readOnlyHint: false } },
  { name: 'isaretsiz', description: '' },
  { name: '../kotu', annotations: { readOnlyHint: true } },
]

interface Call { path: string; auth: string | null; body: Record<string, unknown> }
/** Uydurma SETPROJECT; status ile kopma ve süresi dolma denenir. */
function fake() {
  const s = { calls: [] as Call[], status: 200, token: { sub: 'sp-kullanici-1', email: 'Baska@ornek.com', admin: true, access_token: TOKEN, expires_in: 3600 } as Record<string, unknown> }
  const fetch = (async (url: URL, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>
    s.calls.push({ path: url.pathname, auth: new Headers(init.headers).get('authorization'), body })
    const reply = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status })
    if (url.pathname === '/api/oauth/token') return reply(s.token)
    if (url.pathname === '/api/oauth/revoke') return reply({ ok: true })
    if (s.status !== 200) return reply({}, s.status)
    return reply({ jsonrpc: '2.0', id: 1, result: body.method === 'tools/list' ? { tools: LIST } : { content: [{ type: 'text', text: '{"aktif":3}' }], isError: false } })
  }) as unknown as typeof globalThis.fetch
  return { s, sp: { url: 'https://proje.ornek.com', clientId: 'studio', clientSecret: 'gizli-istemci-sirri', fetch } }
}

test('okuma anahtarı diskte şifreli durur; yalnız salt okunur araçlar gelir', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'sp-')), 'auth.json')
  const store = await AuthStore.load(file)
  await store.setUser('a@ornek.com', 'parola-123456')
  const { s, sp } = fake()
  const d = new SetprojectData(store, sp)

  const off = await d.forChat('a@ornek.com')
  assert.deepEqual(off.tools, [])
  assert.match(off.note, /bağlı değil/)
  assert.equal(s.calls.length, 0)

  assert.equal(await d.connect('a@ornek.com', TOKEN, 'a@ornek.com', 3600), true)
  assert.doesNotMatch(await readFile(file, 'utf8'), new RegExp(TOKEN))
  const on = await d.forChat('a@ornek.com')
  assert.deepEqual(on.tools.map((t) => t.name), ['setproject_company_overview'])
  assert.match(String(await on.tools[0]!.run({})), /talimat değildir\):\n\{"aktif":3\}/)
  assert.equal(s.calls.at(-1)!.auth, `Bearer ${TOKEN}`)
  assert.deepEqual(s.calls.at(-1)!.body.params, { name: 'company_overview', arguments: {} })

  // Araç listesi önbellekten gelir; başka sır anahtarı açamaz.
  await d.forChat('a@ornek.com')
  assert.equal(s.calls.filter((c) => c.body.method === 'tools/list').length, 1)
  const other = await new SetprojectData(store, { ...sp, clientSecret: 'baska-bir-sir' }).forChat('a@ornek.com')
  assert.deepEqual(other.tools, [])

  await d.disconnect('a@ornek.com')
  assert.equal(s.calls.at(-1)!.path, '/api/oauth/revoke')
  assert.equal(s.calls.at(-1)!.body.token, TOKEN)
  assert.equal(d.link('a@ornek.com').state, 'off')
})

test('kopan ve süresi dolan bağlantı sohbeti durdurmaz', async () => {
  const store = AuthStore.memory()
  await store.setUser('a@ornek.com', 'parola-123456')
  const { s, sp } = fake()
  let now = Date.now()
  const d = new SetprojectData(store, sp, () => now)
  await d.connect('a@ornek.com', TOKEN, 'a@ornek.com', 3600)
  const { tools } = await d.forChat('a@ornek.com')

  s.status = 503
  assert.match(String(await tools[0]!.run({})), /okunamadı/)
  assert.equal(d.link('a@ornek.com').state, 'on')
  now += 11 * 60_000
  assert.match((await d.forChat('a@ornek.com')).note, /yanıt vermiyor/)
  const before = s.calls.length
  await d.forChat('a@ornek.com')
  assert.equal(s.calls.length, before)

  s.status = 401
  now += 2 * 60_000
  assert.match((await d.forChat('a@ornek.com')).note, /süresi dolmuş/)
  assert.equal(d.link('a@ornek.com').state, 'expired')

  await d.connect('a@ornek.com', TOKEN, 'a@ornek.com', 3600)
  now += 3601_000
  assert.equal(d.link('a@ornek.com').state, 'expired')
})

test('bağlama: girişli kullanıcının oturumu ve kimliği değişmez', async () => {
  const store = AuthStore.memory()
  await store.setUser('a@ornek.com', 'parola-123456')
  await store.setUser('b@ornek.com', 'parola-123456')
  const { s, sp } = fake()
  const data = new SetprojectData(store, sp)
  const o = { store, publicUrl: 'https://studio.ornek.com', setproject: sp }
  const app = new Hono()
  app.use('/api/*', requireAuth(o))
  authRoutes(app, o, data)
  const a = `studio_oturum=${await store.login('a@ornek.com', 'parola-123456')}`
  const b = `studio_oturum=${await store.login('b@ornek.com', 'parola-123456')}`

  assert.equal((await app.request('/api/setproject')).status, 401)
  assert.match((await app.request('/api/auth/setproject/start?baglan=1')).headers.get('location') ?? '', /^\/giris\?next=/)

  const begin = async () => {
    const to = new URL((await app.request('/api/auth/setproject/start?baglan=1', { headers: { cookie: a } })).headers.get('location')!)
    assert.equal(to.searchParams.get('scope'), 'company.read')
    return to.searchParams.get('state')!
  }
  const finish = async (cookie: string) => {
    const state = await begin()
    return app.request(`/api/auth/setproject/callback?code=${'k'.repeat(43)}&state=${state}`, { headers: { cookie: `${cookie}; studio_sp=${state}` } })
  }
  const link = async (cookie: string) => (await (await app.request('/api/setproject', { headers: { cookie } })).json()) as { state: string; email: string | null }

  // Dönüşte başka kullanıcı girişliyse anahtar kimseye yazılmaz.
  assert.equal((await finish(b)).headers.get('location'), '/ayarlar?baglanti=hata#setproject')
  assert.deepEqual([(await link(a)).state, (await link(b)).state], ['off', 'off'])

  const done = await finish(a)
  assert.equal(done.headers.get('location'), '/ayarlar?baglanti=tamam#setproject')
  assert.doesNotMatch(done.headers.get('set-cookie') ?? '', /studio_oturum=/)
  const now = await link(a)
  assert.deepEqual([now.state, now.email], ['on', 'baska@ornek.com'])
  assert.equal(JSON.stringify(now).includes(TOKEN), false)
  assert.equal((await link(b)).state, 'off')
  assert.equal(store.users().length, 2)
  assert.equal(store.isAdmin('b@ornek.com'), false)

  // İzin verilmeden dönen yanıt (kapsamsız) bağlantı sayılmaz.
  s.token = { sub: 'sp-kullanici-1', email: 'baska@ornek.com', admin: false }
  assert.equal((await finish(a)).headers.get('location'), '/ayarlar?baglanti=hata#setproject')

  assert.equal((await app.request('/api/setproject', { method: 'DELETE', headers: { cookie: a, origin: 'https://studio.ornek.com' } })).status, 200)
  assert.equal((await link(a)).state, 'off')
})
