import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stamp } from './time-stamp.ts'

test('zaman damgası: bugün, dün, tarih, başka yıl', () => {
  const now = new Date(2026, 11, 16, 10, 0)
  const at = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m, d, h, min).toISOString()
  assert.equal(stamp(at(2026, 11, 16, 9, 5), now)?.short, 'Bugün 09:05')
  assert.equal(stamp(at(2026, 11, 15, 23, 40), now)?.short, 'Dün 23:40')
  assert.match(stamp(at(2026, 11, 12, 14, 5), now)!.short, /^12 Ara 14:05$/)
  assert.match(stamp(at(2025, 11, 12, 14, 5), now)!.short, /^12 Ara 2025 14:05$/)
  assert.equal(stamp('bozuk'), null)
})
