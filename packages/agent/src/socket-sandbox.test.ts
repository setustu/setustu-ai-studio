import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { mkdir, mkdtemp, readFile, stat, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { socketSandbox } from './socket-sandbox.ts'

const b64 = (s: string) => Buffer.from(s).toString('base64')
// Unix soket yolu kısa olmalı (macOS'ta en çok 104 bayt).
const tmp = () => mkdtemp(join(process.env.KUM_TEST_TMP ?? '/tmp', 'kum-'))

async function fake(reply: object) {
  const path = join(await tmp(), 's')
  const seen: Array<Record<string, any>> = []
  const server = createServer({ allowHalfOpen: true }, (c) => {
    let body = ''
    c.on('data', (d) => { body += d })
    c.on('end', () => { seen.push(JSON.parse(body)); c.end(JSON.stringify(reply)) })
  })
  await new Promise<void>((r) => server.listen(path, r))
  return { path, seen, close: () => server.close() }
}

test('yalnız iş ve skill dosyaları gider; değişenler sürümlenir, silinenler silinir', async () => {
  const job = await tmp()
  const skill = await tmp()
  await mkdir(join(job, '.studio'))
  await writeFile(join(job, '.studio', 'gizli'), 'x')
  await writeFile(join(job, 'a.md'), 'eski')
  await writeFile(join(job, 'b.md'), 'b')
  await symlink('/etc/passwd', join(job, 'bag'))
  await mkdir(join(skill, 'scripts'))
  await writeFile(join(skill, 'scripts', 'x.py'), 'print(1)')
  const f = await fake({ exitCode: 3, stdout: 'o', stderr: 'e', changed: { 'a.md': b64('yeni') }, deleted: ['b.md', '../../kacis'], skipped: [] })
  const r = await socketSandbox({ path: f.path }).run({ skillDir: skill, script: 'x.py', args: ['/work/a.md'], jobDir: job })
  f.close()
  assert.deepEqual(r, { exitCode: 3, stdout: 'o', stderr: 'e' })
  assert.deepEqual(f.seen[0]!.argv, ['python3', '/skill/scripts/x.py', '/work/a.md'])
  assert.deepEqual(Object.keys(f.seen[0]!.work).sort(), ['a.md', 'b.md'])
  assert.deepEqual(Object.keys(f.seen[0]!.skill), ['scripts/x.py'])
  assert.equal(await readFile(join(job, 'a.md'), 'utf8'), 'yeni')
  assert.equal(await readFile(join(job, '.studio', 'versions', 'a.md', '1'), 'utf8'), 'yeni')
  await assert.rejects(stat(join(job, 'b.md')))
})

test('yanıttaki yol iş klasöründen çıkamaz; büyük dosya bildirilir', async () => {
  const job = await tmp()
  await writeFile(join(job, 'buyuk.bin'), 'x'.repeat(100))
  const f = await fake({ exitCode: 0, stdout: '', stderr: '', changed: { '../kacis': b64('x'), '.studio/versions/a/1': b64('x') }, deleted: ['buyuk.bin'], skipped: [] })
  const r = await socketSandbox({ path: f.path, maxBytes: 50 }).exec!({ jobDir: job, command: 'true' })
  f.close()
  assert.match(r.stderr, /buyuk\.bin: çok büyük/)
  assert.match(r.stderr, /\.\.\/kacis: kaydedilmedi/)
  assert.match(r.stderr, /\.studio\/versions\/a\/1: kaydedilmedi/)
  await assert.rejects(stat(join(job, '..', 'kacis')))
  await stat(join(job, 'buyuk.bin'))
})

test('kum havuzu yoksa açıklayıcı 127, hata yanıtı istisna olur', async () => {
  const job = await tmp()
  const r = await socketSandbox({ path: join(job, 'yok') }).exec!({ jobDir: job, command: 'true' })
  assert.equal(r.exitCode, 127)
  assert.match(r.stderr, /yeniden deneme/)
  const f = await fake({ error: 'ValueError: x' })
  await assert.rejects(socketSandbox({ path: f.path }).exec!({ jobDir: job, command: 'true' }), /ValueError/)
  f.close()
})
