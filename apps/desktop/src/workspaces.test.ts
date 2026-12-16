import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execIn, listTree, readText, within, WorkspaceStore, writeText } from './workspaces.ts'

const tmp = (p: string) => mkdtemp(join(tmpdir(), p))

test('alan deposu: ekler, aynı klasörü ikilemez, kaldırır, dosyadan geri yükler', async () => {
  const dir = await tmp('wsstore-')
  const folder = await tmp('proje-')
  const file = join(dir, 'w.json')
  const s = await new WorkspaceStore(file).load()
  const a = await s.add(folder)
  assert.equal((await s.add(folder)).id, a.id)
  assert.equal((await new WorkspaceStore(file).load()).list().length, 1)
  await s.remove(a.id)
  assert.equal((await new WorkspaceStore(file).load()).list().length, 0)
  await assert.rejects(s.add(join(folder, 'yok')))
})

test('yollar klasör içinde kalır; ../ ve dışarı giden bağlantı reddedilir', async () => {
  const root = await tmp('kok-')
  const outside = await tmp('dis-')
  await symlink(outside, join(root, 'kacis'))
  assert.equal(await within(root, 'a/b.txt'), join(root, 'a', 'b.txt'))
  await assert.rejects(within(root, '../x'), /dışında/)
  await assert.rejects(within(root, '/etc/passwd'), /dışında/)
  await assert.rejects(within(root, 'kacis/x.txt'), /dışında/)
})

test('liste ağır klasörleri atlar; okuma ikili dosyayı reddeder; yazma yedek alır', async () => {
  const root = await tmp('agac-')
  const backups = await tmp('yedek-')
  await mkdir(join(root, 'src'))
  await mkdir(join(root, 'node_modules', 'x'), { recursive: true })
  await writeFile(join(root, 'src', 'a.ts'), 'eski')
  await writeFile(join(root, 'resim.bin'), Buffer.from([0, 1, 2]))
  const tree = await listTree(root)
  assert.match(tree, /src\/\n  a\.ts/)
  assert.match(tree, /node_modules\/ \(atlandı\)/)
  await assert.rejects(readText(root, 'resim.bin'), /İkili/)
  assert.match(await writeText(root, 'src/a.ts', 'yeni', backups), /yedeklendi/)
  assert.equal(await readText(root, 'src/a.ts'), 'yeni')
  const [stamp] = await readdir(backups)
  assert.equal(await readFile(join(backups, stamp!, 'src', 'a.ts'), 'utf8'), 'eski')
  assert.match(await writeText(root, 'yeni/klasor/b.md', '# b', backups), /Yazıldı: yeni\/klasor\/b\.md/)
})

test('komut klasörde çalışır, çıktı ve çıkış kodu döner, süre sınırı işler', { skip: process.platform === 'win32' }, async () => {
  const root = await tmp('komut-')
  const chunks: string[] = []
  const r = await execIn(root, 'pwd; echo hata 1>&2; exit 3', { onData: (c) => chunks.push(c), env: { ...process.env, SHELL: '/bin/sh' } })
  assert.equal(r.exitCode, 3)
  assert.match(r.stdout, /komut-/)
  assert.match(r.stderr, /hata/)
  assert.ok(chunks.join('').includes('hata'))
  const slow = await execIn(root, 'sleep 5', { timeoutMs: 100, env: { ...process.env, SHELL: '/bin/sh' } })
  assert.match(slow.stderr, /süre doldu/)
})
