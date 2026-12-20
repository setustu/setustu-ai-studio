import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { AuthStore, authRoutes, COOKIE, DeviceLogins, hashPassword, LoginLimiter, requireAuth, verifyPassword } from './auth.ts'

test('parola özeti doğrulanır, yanlış parola reddedilir', async () => {
  const h = await hashPassword('dogru-parola-123')
  assert.ok(await verifyPassword('dogru-parola-123', h))
  assert.ok(!(await verifyPassword('yanlis-parola-123', h)))
  assert.ok(!(await verifyPassword('x', 'bozuk')))
})

test('kullanıcı, oturum, parola değişince oturumların kapanması, dosyadan geri yükleme', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'auth-')), 'auth.json')
  const s = await AuthStore.load(file)
  await assert.rejects(s.setUser('koray@ornek.com', 'kisa'), /en az/)
  await s.setUser('Koray@Ornek.com', 'uzun-parola-123')
  assert.equal(await s.login('koray@ornek.com', 'yanlis-parola-1'), null)
  const t = await s.login('KORAY@ornek.com', 'uzun-parola-123')
  assert.ok(t)
  assert.deepEqual((await AuthStore.load(file)).user(t!), { email: 'koray@ornek.com', admin: true })
  await s.setUser('koray@ornek.com', 'yeni-parola-456')
  assert.equal(s.user(t!), null)
})

test('API girişsiz 401, giriş sonrası açılır; yabancı köken reddedilir; deneme sınırı', async () => {
  const store = AuthStore.memory()
  await store.setUser('k@ornek.com', 'uzun-parola-123')
  const app = new Hono()
  const o = { store, publicUrl: 'https://studio.ornek.com', limiter: new LoginLimiter(2) }
  app.use('/api/*', requireAuth(o))
  authRoutes(app, o)
  app.get('/api/jobs', (c) => c.json([]))
  app.post('/api/jobs', (c) => c.json({ ok: true }))
  assert.equal((await app.request('/api/jobs')).status, 401)
  assert.equal((await app.request('/api/health')).status, 404)
  const login = (pw: string) => app.request('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://studio.ornek.com' }, body: JSON.stringify({ email: 'k@ornek.com', password: pw }) })
  const ok = await login('uzun-parola-123')
  assert.equal(ok.status, 200)
  const cookie = ok.headers.get('set-cookie')!
  assert.match(cookie, new RegExp(`^${COOKIE}=`))
  assert.match(cookie, /HttpOnly/)
  assert.match(cookie, /Secure/)
  const jar = cookie.split(';')[0]!
  assert.equal((await app.request('/api/jobs', { headers: { cookie: jar } })).status, 200)
  assert.equal((await app.request('/api/jobs', { method: 'POST', headers: { cookie: jar, origin: 'https://kotu.ornek' } })).status, 403)
  assert.equal((await app.request('/api/jobs', { method: 'POST', headers: { cookie: jar, origin: 'https://studio.ornek.com' } })).status, 200)
  assert.equal((await login('yanlis-1-xxxx')).status, 401)
  assert.equal((await login('yanlis-2-xxxx')).status, 401)
  assert.equal((await login('uzun-parola-123')).status, 429)
})

test('sunucu açıkken başka süreçte açılan kullanıcı görülür ve oturum kaydı onu silmez', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'auth-sync-')), 'auth.json')
  const server = await AuthStore.load(file) // sunucu: dosya yokken açıldı
  assert.equal(server.hasUsers(), false)
  const cli = await AuthStore.load(file) // create-user aracı
  await new Promise((r) => setTimeout(r, 15))
  await cli.setUser('yeni@ornek.test', 'cok-gizli-parola-1')
  const token = await server.login('yeni@ornek.test', 'cok-gizli-parola-1')
  assert.ok(token)
  assert.deepEqual((await AuthStore.load(file)).emails(), ['yeni@ornek.test'])
  // CLI parolayı değiştirince sunucudaki oturum düşer.
  await new Promise((r) => setTimeout(r, 15))
  await (await AuthStore.load(file)).setUser('yeni@ornek.test', 'baska-gizli-parola-2')
  assert.equal(server.user(token!), null)
})

test('cihaz koduyla giriş: terminal bekler, girişli kullanıcı onaylar, anahtar Bearer ile çalışır', async () => {
  const store = AuthStore.memory()
  await store.setUser('k@ornek.com', 'uzun-parola-123')
  const app = new Hono()
  const o = { store, publicUrl: 'https://studio.ornek.com' }
  app.use('/api/*', requireAuth(o))
  authRoutes(app, o)
  app.get('/api/jobs', (c) => c.json({ by: c.get('userEmail') }))
  const json = { 'content-type': 'application/json' }
  const start = await (await app.request('/api/auth/device', { method: 'POST', headers: json, body: JSON.stringify({ name: 'iMac<script>' }) })).json() as { deviceCode: string; userCode: string; url: string }
  assert.match(start.userCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/)
  assert.equal(start.url, `https://studio.ornek.com/cihaz?kod=${start.userCode}`)
  const poll = async () => (await app.request('/api/auth/device/token', { method: 'POST', headers: json, body: JSON.stringify({ deviceCode: start.deviceCode }) })).json() as Promise<{ status: string; token?: string; email?: string }>
  assert.equal((await poll()).status, 'pending')
  // Onay girişsiz yapılamaz.
  assert.equal((await app.request(`/api/auth/device/${start.userCode}`, { method: 'POST', headers: json, body: '{"approve":true}' })).status, 401)
  const t = (await store.login('k@ornek.com', 'uzun-parola-123'))!
  const cookie = { cookie: `${COOKIE}=${t}` }
  const info = await (await app.request(`/api/auth/device/${start.userCode.toLowerCase()}`, { headers: cookie })).json() as { name: string }
  assert.equal(info.name, 'iMacscript')
  assert.equal((await app.request(`/api/auth/device/${start.userCode}`, { method: 'POST', headers: { ...json, ...cookie, origin: 'https://studio.ornek.com' }, body: '{"approve":true}' })).status, 200)
  const done = await poll()
  assert.equal(done.status, 'approved')
  assert.equal(done.email, 'k@ornek.com')
  // Kod tek kullanımlık.
  assert.equal((await poll()).status, 'expired')
  const bearer = { authorization: `Bearer ${done.token}` }
  assert.deepEqual(await (await app.request('/api/jobs', { headers: bearer })).json(), { by: 'k@ornek.com' })
  assert.equal((await app.request('/api/jobs', { headers: { authorization: 'Bearer yanlis-anahtar-0000000000000' } })).status, 401)
  // Çıkış anahtarı geçersiz kılar.
  await app.request('/api/auth/logout', { method: 'POST', headers: bearer })
  assert.equal((await app.request('/api/jobs', { headers: bearer })).status, 401)
})

test('cihaz kodu: reddedilen ve süresi dolan kod anahtar vermez; adres başına sınır', () => {
  let now = 0
  const d = new DeviceLogins(() => now)
  const a = d.start('a', '1.1.1.1')!
  assert.ok(d.decide(a.userCode, 'k@ornek.com', false))
  assert.deepEqual(d.poll(a.deviceCode), { status: 'denied' })
  const b = d.start('b', '1.1.1.1')!
  now += DeviceLogins.TTL_MS + 1
  assert.equal(d.decide(b.userCode, 'k@ornek.com', true), false)
  assert.deepEqual(d.poll(b.deviceCode), { status: 'expired' })
  for (let i = 0; i < 5; i++) assert.ok(d.start('x', '2.2.2.2'))
  assert.equal(d.start('x', '2.2.2.2'), null)
  assert.ok(d.start('x', '3.3.3.3'))
})
