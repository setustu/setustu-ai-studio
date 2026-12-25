import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Upscayl, upscaylRoots } from './upscayl.ts'
import { WorkBridge } from './work-bridge.ts'
import { WorkspaceStore } from './workspaces.ts'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])
const posix = { skip: process.platform === 'win32' }

/** Upscayl'ın yerine geçen betik: argümanları kaydeder, girdiyi sonuna ek yazarak kopyalar. */
async function fake(body = 'printf X | cat "$2" - > "$4"') {
  const root = await mkdtemp(join(tmpdir(), 'upscayl-test-'))
  await mkdir(join(root, 'bin'))
  const bin = join(root, 'bin', 'upscayl-bin')
  await writeFile(bin, `#!/bin/sh\necho "$@" >> "${root}/args"\n${body}\n`)
  await chmod(bin, 0o755)
  return { root, u: new Upscayl([join(root, 'yok'), root], 'upscayl-bin'), args: () => readFile(join(root, 'args'), 'utf8') }
}

test('kurulu değilse bildirmez; kurulum yolları sisteme göre bulunur', async () => {
  const u = new Upscayl(['/yok/boyle/yer'])
  assert.equal(u.available(), false)
  await assert.rejects(u.run(PNG), /kurulu değil/)
  assert.ok(upscaylRoots('darwin', {}, '/Users/k').includes('/Users/k/Applications/Upscayl.app/Contents/Resources'))
  assert.equal(upscaylRoots('win32', {}).length, 0)
})

test('oran ve tür Upscayl argümanlarına çevrilir; geçersiz girdi çalıştırılmaz', posix, async () => {
  const f = await fake()
  assert.equal(f.u.available(), true)
  assert.equal(Buffer.from(await f.u.run(PNG, { scale: 2, style: 'cizim' })).toString('latin1'), PNG.toString('latin1') + 'X')
  assert.match(await f.args(), /-n digital-art-4x -z 4 -s 2 -f png/)
  await assert.rejects(f.u.run(Buffer.from('metin')), /PNG, JPEG/)
  await assert.rejects(f.u.run(PNG, { scale: 16 }), /2, 3 ya da 4/)
  await assert.rejects(f.u.run(PNG, { style: 'constructor' }), /Geçersiz görsel türü/)
  assert.equal((await f.args()).trim().split('\n').length, 1)
})

test('hata, çıktısız bitiş ve durdurma açıklanır; sonraki iş çalışır', posix, async () => {
  await assert.rejects((await fake('echo vkCreateInstance failed >&2; exit 3')).u.run(PNG), /kod 3[\s\S]*vkCreateInstance/)
  await assert.rejects((await fake('true')).u.run(PNG), /çıktı üretmedi/)
  const slow = await fake('exec sleep 20')
  const ctl = new AbortController()
  const p = slow.u.run(PNG, { signal: ctl.signal })
  setTimeout(() => ctl.abort(), 100)
  await assert.rejects(p, /durduruldu/)
})

test('köprü: iş görseli sunucudan alınıp geri yollanır, yerel dosya klasörde kalır ve üzerine yazılmaz', posix, async () => {
  const f = await fake()
  const folder = await mkdtemp(join(tmpdir(), 'kopru-'))
  await writeFile(join(folder, 'a.png'), PNG)
  const store = await new WorkspaceStore(join(await mkdtemp(join(tmpdir(), 'ws-')), 'w.json')).load()
  const w = await store.add(folder, 'site')
  const log: { url: string; method: string; body: unknown }[] = []
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    log.push({ url, method: init?.method ?? 'GET', body: init?.body })
    return new Response(init?.method ? '{}' : new Uint8Array(PNG))
  }) as typeof fetch
  const b = new WorkBridge({ api: 'https://s', fetch: fetchImpl, store, device: 'd1', deviceName: 'm', platform: 'darwin', backupDir: () => folder, upscayl: f.u })
  await b.announce()
  assert.equal((JSON.parse(String(log[0]!.body)) as { upscale: boolean }).upscale, true)
  await b.handle({ type: 'call', id: 'c1', workspace: '', op: 'upscale', input: { scale: 4, style: 'fotograf' } })
  assert.deepEqual(log.slice(1).map((x) => `${x.method} ${x.url.split('/work/')[1]}`), ['GET c1/file?device=d1', 'POST c1/file?device=d1', 'POST c1?device=d1'])
  assert.equal((log[2]!.body as Uint8Array).byteLength, PNG.length + 1)
  const local = async (path: string, output: string) => {
    log.length = 0
    await b.handle({ type: 'call', id: 'c2', workspace: w.id, op: 'upscale', input: { scale: 4, style: 'fotograf', path, output } })
    assert.equal(log.length, 1)
    return JSON.parse(String(log[0]!.body)) as { ok: boolean; error?: string }
  }
  assert.equal((await local('a.png', 'buyuk/a-4x.png')).ok, true)
  assert.equal((await readFile(join(folder, 'buyuk/a-4x.png'))).length, PNG.length + 1)
  assert.match((await local('a.png', 'buyuk/a-4x.png')).error!, /zaten var/)
  assert.match((await local('../a.png', 'b.png')).error!, /dışında/)
  assert.match((await local('a.png', '../b.png')).error!, /dışında/)
})
