import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { browseTool, downloadFile, findLogos, dockerExecArgs, htmlToText, isPrivateAddress, terminalTool, visit, type PageVisit, type TerminalRun } from './index.ts'

const publicDns = async () => ['93.184.216.34']

test('özel ve yerel adresler tanınır', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.5', '169.254.169.254', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '100.64.0.1'])
    assert.equal(isPrivateAddress(ip), true, ip)
  for (const ip of ['93.184.216.34', '8.8.8.8', '2606:4700::1111'])
    assert.equal(isPrivateAddress(ip), false, ip)
})

test('yerel adres, özel ağa çözülen ad ve http dışı şema reddedilir', async () => {
  const never: typeof fetch = async () => { throw new Error('istek gitmemeliydi') }
  await assert.rejects(visit('http://127.0.0.1:8317/v1/models', { fetchImpl: never }), /özel ağ/)
  await assert.rejects(visit('http://localhost:8788/api/settings', { fetchImpl: never }), /Yerel adres/)
  await assert.rejects(visit('file:///etc/passwd', { fetchImpl: never }), /http ve https/)
  await assert.rejects(visit('http://evil.test/', { fetchImpl: never, resolve: async () => ['192.168.0.10'] }), /özel ağ/)
})

test('yerel adrese yönlendirme durdurulur', async () => {
  const f: typeof fetch = async () => new Response('', { status: 302, headers: { location: 'http://127.0.0.1:8317/' } })
  await assert.rejects(visit('http://site.test/', { fetchImpl: f, resolve: publicDns }), /özel ağ/)
})

test('HTML okunabilir metne ve bağlantılara çevrilir', () => {
  const r = htmlToText(
    '<html><head><title>Örnek &amp; Sayfa</title><style>.x{}</style></head><body><script>alert(1)</script>' +
    '<h1>Başlık</h1><p>Birinci&nbsp;paragraf.</p><ul><li>bir</li><li>iki</li></ul><a href="/hakkinda">Hakkında</a><a href="javascript:x()">kötü</a></body></html>',
    'https://site.test/a/',
  )
  assert.equal(r.title, 'Örnek & Sayfa')
  assert.match(r.text, /^# Başlık$/m)
  assert.match(r.text, /Birinci paragraf\./)
  assert.match(r.text, /• iki/)
  assert.doesNotMatch(r.text, /alert/)
  assert.deepEqual(r.links, [{ text: 'Hakkında', href: 'https://site.test/hakkinda' }])
})

test('tarayıcı aracı sayfayı açar ve olay yayınlar', async () => {
  const seen: PageVisit[] = []
  const f: typeof fetch = async () => new Response('<title>Merhaba</title><p>İçerik</p>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })
  const out = String(await browseTool((v) => seen.push(v), { fetchImpl: f, resolve: publicDns }).run({ url: 'https://site.test/' }))
  assert.match(out, /Başlık: Merhaba/)
  assert.equal(seen[0]?.title, 'Merhaba')
  assert.equal(seen[0]?.status, 200)
})

test('terminal aracı komutu sandbox\'ta çalıştırır', async () => {
  const runs: TerminalRun[] = []
  const dir = await mkdtemp(join(tmpdir(), 'term-'))
  const tool = terminalTool({ run: async () => ({ exitCode: 0, stdout: '', stderr: '' }), exec: async (r) => ({ exitCode: 0, stdout: `çalıştı: ${r.command}`, stderr: '' }) }, dir, (r) => runs.push(r))
  assert.match(String(await tool.run({ command: 'ls -la' })), /^çıkış kodu: 0/)
  assert.equal(runs[0]?.stdout, 'çalıştı: ls -la')
  const none = terminalTool({ run: async () => ({ exitCode: 0, stdout: '', stderr: '' }) }, dir, () => {})
  await assert.rejects(none.run({ command: 'ls' }), /terminal yok/)
})

test('terminal ağı kapalı ve sürüm kayıtları salt okunur', () => {
  const a = dockerExecArgs({ image: 'img' }, { jobDir: '/j', command: 'echo hi' })
  assert.deepEqual(a.slice(a.indexOf('--network'), a.indexOf('--network') + 2), ['--network', 'none'])
  assert.ok(a.includes('/j/.studio:/work/.studio:ro'))
  assert.deepEqual(a.slice(a.indexOf('--pull'), a.indexOf('--pull') + 2), ['--pull', 'never'])
  assert.deepEqual(a.slice(-3), ['sh', '-c', 'echo hi'])
})

test('downloadFile: ikili içeriği bozmaz; özel ağa yönlendirmeyi, hatayı ve büyük dosyayı reddeder', async () => {
  const resolve = async (h: string) => [h === 'ic.test' ? '10.0.0.5' : '93.184.216.34']
  const f = (r: Response) => (async () => r) as unknown as typeof fetch
  assert.deepEqual([...await downloadFile('https://a.test/l.png', { resolve, fetchImpl: f(new Response(new Uint8Array([137, 80, 255, 0]))) })], [137, 80, 255, 0])
  await assert.rejects(downloadFile('https://a.test/l', { resolve, fetchImpl: f(new Response(null, { status: 302, headers: { location: 'http://ic.test/' } })) }), /özel ağ/)
  await assert.rejects(downloadFile('https://a.test/l', { resolve, fetchImpl: f(new Response('x', { status: 404 })) }), /404/)
  await assert.rejects(downloadFile('https://a.test/l', { resolve, maxBytes: 3, fetchImpl: f(new Response('uzun')) }), /çok büyük/)
})

test('findLogos: göreli logo adresini tamamlar, diğer görselleri ve data: adresini atlar', () => {
  const html = '<img src="/images/esen-logo.svg" alt="x"><img src="/urun.jpg"><img alt="Logo" src="data:image/png;base64,AA"><img class="logo" src="https://b.test/a.png">'
  assert.deepEqual(findLogos(html, 'https://a.test/hakkimizda'), ['https://a.test/images/esen-logo.svg', 'https://b.test/a.png'])
})

test('192.0.x.x: ayrılmış iki aralık kapalı, herkese açık adresler açık', () => {
  assert.deepEqual(['192.0.0.1', '192.0.2.5', '192.168.1.1', '192.0.66.2'].map(isPrivateAddress), [true, true, true, false])
})
