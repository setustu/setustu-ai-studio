import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { test } from 'node:test'
import { imageFinisher, imageSize, logoKind } from './finish-image.ts'

const jpeg = Buffer.from('ffd8ffe000040000ffc0000b080600040001011100ffd9', 'hex')
const svg = Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>')

test('görsel ölçüsü ve logo türü içerikten okunur', () => {
  assert.deepEqual(imageSize(jpeg), { w: 1024, h: 1536 })
  assert.equal(logoKind(svg), 'svg')
  assert.equal(logoKind(Buffer.from('<html>404</html>')), null)
})

test('SVG logo önce çizilir, sonra ölçüye kırpılan görsele bindirilir', async () => {
  const calls: [string, string[]][] = []
  const finish = imageFinisher(async (cmd, args) => {
    calls.push([cmd, args])
    if (cmd === 'convert') await writeFile(args.at(-1)!.replace('jpeg:', ''), 'bitti')
  })
  const out = await finish({ bytes: jpeg, format: 'jpeg', postSize: '1080x1350', logo: svg })
  assert.equal(Buffer.from(out).toString(), 'bitti')
  assert.deepEqual(calls.map((c) => c[0]), ['rsvg-convert', 'convert'])
  const a = calls[1]![1].join(' ')
  assert.match(a, /-resize 1080x1350\^ -gravity center -extent 1080x1350/)
  assert.match(a, /-resize 432x135 \) -gravity north -geometry \+0\+65 -composite/)
})

test('logo olmayan içerik ve eksik araç açık hata verir', async () => {
  await assert.rejects(imageFinisher(async () => {})({ bytes: jpeg, format: 'jpeg', logo: Buffer.from('<html>') }), /Logo SVG/)
  await assert.rejects(imageFinisher(async () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }) })({ bytes: jpeg, format: 'jpeg', logo: svg }), /kurulu değil/)
})
