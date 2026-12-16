import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { UpdateController, type Updater } from './updater.ts'

function fake() {
  const e = new EventEmitter()
  const calls: string[] = []
  const u: Updater & { emit: EventEmitter['emit'] } = {
    autoDownload: false, autoInstallOnAppQuit: false,
    on: (ev, fn) => e.on(ev, fn),
    emit: e.emit.bind(e),
    checkForUpdates: async () => { calls.push('check'); e.emit('checking-for-update') },
    quitAndInstall: () => { calls.push('install') },
  }
  return { u, calls }
}

test('denetle, indir, hazır, kur', async () => {
  const { u, calls } = fake()
  const seen: string[] = []
  const c = new UpdateController({ updater: u, version: '0.1.0', disabledReason: null, onChange: (s) => seen.push(s.status) })
  assert.equal(u.autoDownload, true)
  assert.equal(c.install(), false)
  await c.check()
  u.emit('update-available', { version: '0.2.0' })
  u.emit('download-progress', { percent: 41.6 })
  assert.equal(c.state().percent, 42)
  u.emit('update-downloaded', { version: '0.2.0' })
  assert.deepEqual([c.state().status, c.state().next], ['ready', '0.2.0'])
  await c.check()
  assert.deepEqual(calls, ['check'])
  u.emit('error', new Error('x'))
  assert.equal(c.state().status, 'ready')
  assert.equal(c.install(), true)
  assert.deepEqual(calls, ['check', 'install'])
  assert.deepEqual(seen, ['checking', 'downloading', 'downloading', 'ready'])
})

test('güncel, hata mesajı sadeleşir, kapalıyken denetlemez', async () => {
  const { u } = fake()
  const c = new UpdateController({ updater: u, version: '1.0.0', disabledReason: null, onChange: () => {} })
  u.emit('update-not-available')
  assert.equal(c.state().status, 'latest')
  u.emit('error', new Error('getaddrinfo ENOTFOUND studio.ornek.com'))
  assert.equal(c.state().message, 'Güncelleme sunucusuna ulaşılamadı.')
  const off = fake()
  const d = new UpdateController({ updater: off.u, version: '1.0.0', disabledReason: 'Geliştirme sürümü', onChange: () => {} })
  await d.check()
  assert.deepEqual([d.state().status, off.calls.length], ['disabled', 0])
})
