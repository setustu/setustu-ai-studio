import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileTools } from './tools.ts'
import { dockerSandbox } from './sandbox.ts'

test('write_file: nesne içerik JSON metni olarak yazılır, boş dosya oluşmaz', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tools-'))
  const write = fileTools(dir).find((t) => t.name === 'write_file')!
  await write.run({ path: 'a.json', content: { k: 'değer' } })
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'a.json'), 'utf8')), { k: 'değer' })
  await assert.rejects(write.run({ path: 'b.txt' }), /content/)
})

test('docker yoksa araç açıklayıcı hata döner', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sb-'))
  const r = await dockerSandbox({ image: 'x', docker: '/yok/docker-yok' }).exec!({ jobDir: dir, command: 'true' })
  assert.equal(r.exitCode, 127)
  assert.match(r.stderr, /yeniden deneme/)
})
