import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseBlocks, svgSource } from './markdown-parse.ts'

test('markdown bloklara ayrılır', () => {
  const b = parseBlocks('# Başlık\n\nBir paragraf\nikinci satır.\n\n- bir\n- iki\n  devamı\n\n2. ikinci\n3. üçüncü\n\n```ts\nconst a = 1\n```\n\n> alıntı\n\n---')
  assert.deepEqual(b.map((x) => x.t), ['h', 'p', 'ul', 'ol', 'code', 'quote', 'hr'])
  assert.deepEqual(b[2], { t: 'ul', items: ['bir', 'iki devamı'], start: 1 })
  assert.deepEqual(b[3], { t: 'ol', items: ['ikinci', 'üçüncü'], start: 2 })
  assert.deepEqual(b[4], { t: 'code', lang: 'ts', text: 'const a = 1' })
})

test('kapanmamış kod bloğu metnin sonuna kadar sürer', () => {
  assert.deepEqual(parseBlocks('```\nx\ny'), [{ t: 'code', lang: '', text: 'x\ny' }])
})

test('tablo ayrıştırılır', () => {
  assert.deepEqual(parseBlocks('| a | b |\n|---|---|\n| 1 | 2 |\n\nsonra'), [
    { t: 'table', head: ['a', 'b'], rows: [['1', '2']] },
    { t: 'p', text: 'sonra' },
  ])
})

test('SVG kod bloğu tanınır; başka kodlar ve yarım SVG tanınmaz', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="5" height="5"/></svg>'
  assert.equal(svgSource('svg', svg), svg)
  assert.equal(svgSource('', 'svg\n' + svg), svg)
  assert.equal(svgSource('xml', '<?xml version="1.0"?>\n' + svg), svg)
  assert.match(svgSource('', '<svg viewBox="0 0 1 1"></svg>')!, /xmlns="http:\/\/www.w3.org\/2000\/svg"/)
  assert.equal(svgSource('ts', svg), null)
  assert.equal(svgSource('svg', '<svg viewBox="0 0 1 1">'), null)
  assert.equal(svgSource('', 'const x = 1; ' + svg), null)
})
