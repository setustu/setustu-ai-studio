import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseFeed } from './update-feed.ts'

test('güncelleme bilgisinden sürüm ve dosyalar okunur', () => {
  const yml = 'version: 0.2.0\nfiles:\n  - url: setustu-studio-0.2.0-mac-arm64.zip\n    sha512: x\n  - url: setustu-studio-0.2.0-mac-arm64.dmg\n    size: 1\npath: a\n'
  assert.deepEqual(parseFeed(yml), { version: '0.2.0', files: ['setustu-studio-0.2.0-mac-arm64.zip', 'setustu-studio-0.2.0-mac-arm64.dmg'] })
  assert.equal(parseFeed('bozuk'), null)
})
