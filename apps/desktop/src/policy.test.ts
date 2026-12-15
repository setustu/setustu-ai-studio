import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allowedScheme, device, normalize, privateHost, rect, SID } from './policy.ts'

test('oturum kimliği biçimi', () => {
  assert.ok(SID.test('job-1234abcd'))
  assert.ok(!SID.test('kısa'))
  assert.ok(!SID.test('../../etc/passwd'))
})

test('panel dikdörtgeni sayıya çevrilir ve sınırlanır', () => {
  assert.deepEqual(rect({ x: 10.4, y: -5, width: 800, height: 600 }), { x: 10, y: 0, width: 800, height: 600 })
  assert.deepEqual(rect({ x: 0, y: 0, width: 1e9, height: 1 }), { x: 0, y: 0, width: 20_000, height: 1 })
  assert.equal(rect({ x: 'a', y: 0, width: 1, height: 1 }), null)
  assert.equal(rect(null), null)
})

test('cihaz ölçüsü yalnız makul tam sayılarla kabul edilir', () => {
  assert.deepEqual(device({ w: 390, h: 844, mobile: true }), { w: 390, h: 844, mobile: true })
  assert.deepEqual(device({ w: 1440, h: 900, mobile: 'evet' }), { w: 1440, h: 900, mobile: false })
  assert.equal(device({ w: 100, h: 844 }), null)
  assert.equal(device({ w: 390.5, h: 844 }), null)
})

test('adres çubuğu girdisi ve şema kuralı', () => {
  assert.equal(normalize(' esensogutma.com '), 'https://esensogutma.com')
  assert.ok(allowedScheme('https://example.com'))
  assert.ok(allowedScheme('about:blank'))
  assert.ok(!allowedScheme('file:///etc/passwd'))
  assert.ok(!allowedScheme('javascript:alert(1)'))
  assert.ok(!allowedScheme('chrome://settings'))
})

test('yerel ve özel ağ adresleri engellenir', () => {
  for (const u of ['http://localhost:3300', 'http://127.0.0.1:8788', 'http://10.0.0.5', 'http://192.168.1.1', 'http://172.20.0.1',
    'http://169.254.169.254/latest', 'http://[::1]/', 'http://printer.local', 'http://db.internal']) assert.ok(privateHost(u), u)
  for (const u of ['https://example.com', 'http://8.8.8.8', 'https://172.32.0.1']) assert.ok(!privateHost(u), u)
})
