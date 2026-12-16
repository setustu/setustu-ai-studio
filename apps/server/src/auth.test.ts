import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Hono } from 'hono'
import { AuthStore, authRoutes, COOKIE, hashPassword, LoginLimiter, requireAuth, verifyPassword } from './auth.ts'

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
