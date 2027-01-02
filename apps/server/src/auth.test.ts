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

test('SETPROJECT ile giriş: durum çerezi, PKCE, hesap bağlama ve yönetici', async () => {
  const store = AuthStore.memory()
  await store.setUser('k@ornek.com', 'eski-parola-12345', { admin: true })
  await store.setUser('dev@ornek.com', 'gelistirici-12345')
  const calls: { url: string; body: Record<string, string> }[] = []
  let reply: Record<string, unknown> = { sub: 'sp-kullanici-dev', email: 'Dev@ornek.com', name: 'Dev', admin: false, roles: ['PROJECT_MANAGER'] }
  const fakeFetch = (async (url: URL, init: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init.body)) as Record<string, string> })
    return new Response(JSON.stringify(reply), { status: reply.sub ? 200 : 400, headers: { 'content-type': 'application/json' } })
  }) as unknown as typeof fetch
  const o = { store, publicUrl: 'https://studio.ornek.com', setproject: { url: 'https://proje.ornek.com', clientId: 'setustu-studio', clientSecret: 'gizli-istemci-sirri', fetch: fakeFetch } }
  const app = new Hono()
  app.use('/api/*', requireAuth(o))
  authRoutes(app, o)
  app.get('/api/jobs', (c) => c.json({ by: c.get('userEmail' as never), admin: c.get('userAdmin' as never) }))

  // Girişsiz ziyaretçi SETPROJECT'in adresini öğrenmez.
  assert.deepEqual(await (await app.request('/api/auth/me')).json(), { auth: true, email: null, setproject: true })

  const begin = async (next: string) => {
    const r = await app.request(`/api/auth/setproject/start?next=${encodeURIComponent(next)}`)
    assert.equal(r.status, 302)
    const to = new URL(r.headers.get('location') ?? '')
    assert.equal(to.origin + to.pathname, 'https://proje.ornek.com/oauth/authorize')
    assert.equal(to.searchParams.get('redirect_uri'), 'https://studio.ornek.com/api/auth/setproject/callback')
    assert.equal(to.searchParams.get('code_challenge_method'), 'S256')
    const state = to.searchParams.get('state') ?? ''
    const jar = /studio_sp=([^;]+)/.exec(r.headers.get('set-cookie') ?? '')?.[1] ?? ''
    assert.equal(jar, state)
    return { state, challenge: to.searchParams.get('code_challenge') ?? '', jar }
  }
  const finish = (state: string, jar: string) =>
    app.request(`/api/auth/setproject/callback?code=${'k'.repeat(43)}&state=${state}`, { headers: jar ? { cookie: `studio_sp=${jar}` } : {} })

  // Başka tarayıcıdan (çerezsiz) dönen kod reddedilir ve durum bir daha kullanılamaz.
  const stolen = await begin('/isler')
  const noCookie = await finish(stolen.state, '')
  assert.equal(noCookie.headers.get('location'), '/giris?hata=setproject')
  assert.equal((await finish(stolen.state, stolen.jar)).headers.get('location'), '/giris?hata=setproject')
  assert.equal(calls.length, 0)

  // İlk giriş: aynı e-postalı yerel hesaba bağlanır; yönetici değil.
  const a = await begin('/isler?x=1')
  const done = await finish(a.state, a.jar)
  assert.equal(done.headers.get('location'), '/isler?x=1')
  const { createHash } = await import('node:crypto')
  assert.equal(createHash('sha256').update(calls[0]?.body.code_verifier ?? '').digest('base64url'), a.challenge)
  assert.equal(calls[0]?.url, 'https://proje.ornek.com/api/oauth/token')
  assert.equal(calls[0]?.body.client_secret, 'gizli-istemci-sirri')
  const session = /studio_oturum=([^;]+)/.exec(done.headers.get('set-cookie') ?? '')?.[1] ?? ''
  assert.match(done.headers.get('set-cookie') ?? '', /Max-Age=43200/)
  assert.deepEqual(await (await app.request('/api/jobs', { headers: { cookie: `studio_oturum=${session}` } })).json(), { by: 'dev@ornek.com', admin: false })
  assert.equal(((await (await app.request('/api/auth/me', { headers: { cookie: `studio_oturum=${session}` } })).json()) as { setprojectUrl?: string }).setprojectUrl, 'https://proje.ornek.com')
  assert.equal(store.users().length, 2)

  // SETPROJECT yöneticisi: yeni, parolasız hesap açılır ve Studio yöneticisi olur; eski yönetici yetkisini korur.
  reply = { sub: 'sp-kullanici-sahip', email: 'sahip@ornek.com', name: 'Sahip', admin: true, roles: ['OWNER'] }
  const b = await begin('//kotu.ornek')
  const owner = await finish(b.state, b.jar)
  assert.equal(owner.headers.get('location'), '/')
  assert.equal(store.isAdmin('sahip@ornek.com'), true)
  assert.equal(store.isAdmin('k@ornek.com'), true)
  assert.equal(await store.login('sahip@ornek.com', ''), null)

  // SETPROJECT reddederse (ör. müşteri hesabı) oturum açılmaz.
  reply = {}
  const c = await begin('/')
  const refused = await finish(c.state, c.jar)
  assert.equal(refused.headers.get('location'), '/giris?hata=setproject')
  assert.doesNotMatch(refused.headers.get('set-cookie') ?? '', /studio_oturum=[\w-]{20}/)

  // Kapalıyken uçlar yok.
  const plain = new Hono()
  authRoutes(plain, { store })
  assert.equal((await plain.request('/api/auth/setproject/start')).status, 404)
})

test('SETPROJECT hesabı: aynı e-posta başka bir SETPROJECT kimliğine bağlanamaz', async () => {
  const store = AuthStore.memory()
  assert.ok(await store.ssoLogin({ sub: 'sp-kimlik-0001', email: 'a@ornek.com', admin: false }))
  assert.equal(await store.ssoLogin({ sub: 'sp-kimlik-0002', email: 'A@ornek.com', admin: false }), null)
  assert.equal(await store.ssoLogin({ sub: 'kisa', email: 'b@ornek.com', admin: false }), null)
})
