import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { KEEP, LocalBackups, type LocalBackupState } from './local-backups.ts'

const BODY = Buffer.from('age-encryption.org/v1 sahte şifreli yedek')
const SHA = createHash('sha256').update(BODY).digest('hex')
const NAME = 'studio-20261217-034000.tar.gz.age'

function server(o: { status?: number; name?: string; sha?: string; body?: Buffer } = {}) {
  const calls: string[] = []
  const f = (async (url: string) => {
    calls.push(url.replace('http://s', ''))
    if (o.status) return new Response('{}', { status: o.status })
    if (url.endsWith('/api/backup-status')) {
      return Response.json({ download: { name: o.name ?? NAME, bytes: (o.body ?? BODY).length, sha256: o.sha ?? SHA } })
    }
    return new Response(o.body ?? BODY, { headers: { 'x-backup-sha256': o.sha ?? SHA } })
  }) as unknown as typeof fetch
  return { f, calls }
}

function make(fetchImpl: typeof fetch) {
  const root = mkdtempSync(join(tmpdir(), 'yerel-yedek-'))
  const states: LocalBackupState[] = []
  const b = new LocalBackups({
    api: 'http://s', fetch: fetchImpl, configFile: join(root, 'ayar.json'), defaultDir: join(root, 'Yedekler'),
    onChange: (s) => states.push(s), now: () => new Date('2026-12-17T08:00:00Z'),
  })
  return { b, root, states }
}

test('yerel yedek: şifreli kopyayı indirir, sağlama değerini doğrular, ikinci çalışmada yeniden indirmez', async () => {
  const s = server()
  const { b, root } = make(s.f)
  const st = await b.run()
  assert.equal(st.status, 'ok')
  assert.deepEqual(readFileSync(join(root, 'Yedekler', NAME)), BODY)
  assert.deepEqual(st.lastSaved, { name: NAME, at: '2026-12-17T08:00:00.000Z' })
  assert.equal(st.count, 1)
  assert.equal((await b.run()).status, 'ok')
  assert.equal(s.calls.filter((c) => c === '/api/backups/latest').length, 1)
  // Ayar kalıcı: yeniden açılan uygulama son kaydı bilir.
  const again = await new LocalBackups({ api: 'http://s', fetch: s.f, configFile: join(root, 'ayar.json'), defaultDir: 'x', onChange: () => {} }).load()
  assert.equal(again.state().lastSaved?.name, NAME)
  assert.equal(again.state().dir, join(root, 'Yedekler'))
})

test('yerel yedek: sağlama değeri tutmayan indirme tutulmaz, yarım dosya kalmaz', async () => {
  const { b, root } = make(server({ sha: 'f'.repeat(64) }).f)
  const st = await b.run()
  assert.equal(st.status, 'error')
  assert.match(st.message, /sağlama değeri tutmuyor/)
  assert.deepEqual(readdirSync(join(root, 'Yedekler')), [])
})

test('yerel yedek: yönetici değilse sessizce durur; uygun olmayan ad indirilmez', async () => {
  assert.equal((await make(server({ status: 403 }).f).b.run()).status, 'not-admin')
  const s = server({ name: '../kotu.age' })
  assert.equal((await make(s.f).b.run()).status, 'none')
  assert.equal(s.calls.includes('/api/backups/latest'), false)
})

test('yerel yedek: klasör değiştirilir ve hemen kaydedilir; en fazla KEEP yedek kalır, başka dosyalara dokunulmaz', async () => {
  const { b, root } = make(server().f)
  const dir = join(root, 'secilen')
  const { mkdirSync } = await import('node:fs')
  mkdirSync(dir)
  for (let i = 0; i < KEEP + 3; i++) writeFileSync(join(dir, `studio-201001${String(i).padStart(2, '0')}-000000.tar.gz.age`), 'eski')
  writeFileSync(join(dir, 'notlarim.txt'), 'kullanıcı dosyası')
  const st = await b.setDir(dir)
  assert.equal(st.status, 'ok')
  assert.equal(st.dir, dir)
  assert.ok(existsSync(join(dir, NAME)))
  assert.ok(existsSync(join(dir, 'notlarim.txt')))
  assert.equal(st.count, KEEP)
  assert.equal(existsSync(join(dir, 'studio-20100100-000000.tar.gz.age')), false)
  assert.equal(JSON.parse(readFileSync(join(root, 'ayar.json'), 'utf8')).dir, dir)
})

test('yerel yedek: yazılamayan klasör reddedilir, eski klasör korunur', async () => {
  const { b, root } = make(server().f)
  writeFileSync(join(root, 'dosya'), 'x')
  const st = await b.setDir(join(root, 'dosya', 'alt'))
  assert.equal(st.status, 'error')
  assert.match(st.message, /yazılamıyor/)
  assert.equal(st.dir, join(root, 'Yedekler'))
})
