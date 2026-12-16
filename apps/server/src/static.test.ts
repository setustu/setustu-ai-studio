import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { staticFiles } from './static.ts'

test('dışa aktarılmış arayüz dosyaları sunulur, dizin dışı reddedilir', async () => {
  const root = await mkdtemp(join(tmpdir(), 'web-'))
  await writeFile(join(root, 'index.html'), '<h1>ana</h1>')
  await writeFile(join(root, 'ayarlar.html'), '<h1>ayarlar</h1>')
  await mkdir(join(root, '_next', 'static'), { recursive: true })
  await writeFile(join(root, '_next', 'static', 'a.js'), 'x')
  await writeFile(join(root, '404.html'), 'yok')
  const serve = staticFiles(root)
  assert.equal(await (await serve('/'))!.text(), '<h1>ana</h1>')
  const ay = (await serve('/ayarlar'))!
  assert.equal(await ay.text(), '<h1>ayarlar</h1>')
  assert.match(ay.headers.get('content-type')!, /text\/html/)
  assert.match((await serve('/_next/static/a.js'))!.headers.get('cache-control')!, /immutable/)
  assert.equal((await serve('/yok'))!.status, 404)
  assert.equal((await serve('/../../etc/passwd'))?.status ?? 404, 404)
  assert.equal(await serve('/%2e%2e/%2e%2e/etc/passwd').then((r) => r?.status ?? 404), 404)
})

test('Range: aralık 206, geçersiz 416, çoklu aralık tam dosya', async () => {
  const { parseRange, staticFiles } = await import('./static.ts')
  const { mkdtemp, writeFile } = await import('node:fs/promises')
  const { join } = await import('node:path')
  const { tmpdir } = await import('node:os')
  assert.deepEqual(parseRange('bytes=2-5', 10), { start: 2, end: 5 })
  assert.deepEqual(parseRange('bytes=-3', 10), { start: 7, end: 9 })
  assert.deepEqual(parseRange('bytes=8-', 10), { start: 8, end: 9 })
  assert.equal(parseRange('bytes=12-', 10), 'unsatisfiable')
  assert.equal(parseRange('bytes=0-1,4-5', 10), null)
  const dir = await mkdtemp(join(tmpdir(), 'range-'))
  await writeFile(join(dir, 'p.exe'), '0123456789')
  const files = staticFiles(dir)
  const part = (await files('/p.exe', 'bytes=2-5'))!
  assert.equal(part.status, 206)
  assert.equal(part.headers.get('content-range'), 'bytes 2-5/10')
  assert.equal(await part.text(), '2345')
  const full = (await files('/p.exe'))!
  assert.deepEqual([full.status, full.headers.get('content-length'), await full.text()], [200, '10', '0123456789'])
  assert.equal((await files('/p.exe', 'bytes=20-'))!.status, 416)
})
