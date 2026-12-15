import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalize } from './browser.ts'

test('adres çubuğu girdisi tam adrese çevrilir', () => {
  assert.equal(normalize(' esensogutma.com '), 'https://esensogutma.com')
  assert.equal(normalize('http://example.com/a'), 'http://example.com/a')
})
