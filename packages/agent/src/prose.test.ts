import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Tool } from './loop.ts'
import { chatPrompt, parseProsePatterns, proseCheck, readerText, systemPrompt, withImageTextCheck, withProseCheck } from './index.ts'

const TSV = '# yorum\ntr\tabarti\t(kritik|önemli) bir rol oyna\tSomut yaz.\ntr\tyazim\tyada([^a-z]|$)\t"ya da"\nen\tpazarlama\tseamless\tDrop it.\nany\tbozuk\t(açık\tx\neksik satır\n'
const P = parseProsePatterns(TSV)

test('doğal yazım kuralı iş ve sohbet sistem metninde her zaman var', () => {
  for (const s of [systemPrompt([]), chatPrompt(), chatPrompt({ name: 'x', body: 'y' })]) assert.match(s, /Doğal yazım \(her zaman/)
})

test('desen dosyası: yorum, eksik ve bozuk satır atlanır', () => assert.equal(P.length, 3))

test('proseCheck: kalıbı satırıyla bulur; büyük harf ve satır sonu bölünmesi engel değil', () => {
  const r = proseCheck('Başlık ışığı\n\nBakım, sistemde ÖNEMLİ bir\nrol oynar.\nBugün yada yarın.', P)
  assert.deepEqual(r.map((f) => [f.line, f.category]), [[3, 'abarti'], [5, 'yazim']])
})

test('proseCheck: kod, alıntı, adres ve kelime içi eşleşme sayılmaz', () => {
  const t = 'Şu ışık değişti.\n```\nönemli bir rol oynar\n```\n> önemli bir rol oynar\nBaşkan "önemli bir rol oynar" dedi.\n`yada` ve dünyada durum aynı.'
  assert.deepEqual(proseCheck(t, P), [])
})

test('proseCheck: İngilizce metinde İngilizce desenler, uzun tire yoğunluğu', () => {
  assert.equal(proseCheck('A seamless flow.', P)[0]?.category, 'pazarlama')
  assert.equal(proseCheck('One — two — three — four.', P)[0]?.category, 'noktalama')
})

const inner = (): Tool => ({ name: 'write_file', description: '', parameters: {}, run: async () => 'Yazıldı' })

test('withProseCheck: metin dosyasında bulgu döner, en çok iki tur; kod ve veri dosyasına karışmaz', async () => {
  const t = withProseCheck(inner(), P)
  const bad = 'Bu ışık önemli bir rol oynar.'
  assert.match(String(await t.run({ path: 'a.md', content: bad })), /satır 1 \[abarti\]/)
  assert.match(String(await t.run({ path: 'a.md', content: bad })), /öneri verdi/)
  assert.match(String(await t.run({ path: 'a.md', content: bad })), /1 öneri kaldı/)
  assert.equal(await t.run({ path: 'b.md', content: 'Bu ışık yandı.' }), 'Yazıldı\nDoğal yazım denetimi: temiz.')
  assert.equal(await t.run({ path: 'c.ts', content: bad }), 'Yazıldı')
  assert.match(String(await t.run({ path: 'd.json', content: { metin: bad } })), /abarti/)
})

test('readerText: her içerik türünde yalnız okura görünen metin denetlenir', () => {
  const hit = (path: string, s: string) => proseCheck(readerText(path, s) ?? '', P).map((f) => f.line)
  const bad = 'Işık önemli bir rol oynar.'
  assert.deepEqual(hit('post.txt', bad), [1])
  assert.deepEqual(hit('a.html', `<style>\n.yada{}\n</style>\n<p class="yada">${bad}</p>`), [4])
  assert.deepEqual(hit('urun.csv', `ad,açıklama\n"Işık","${bad}"`), [2])
  assert.deepEqual(hit('tr.json', `{\n "yada": "ışığı aç",\n "b": "${bad}"\n}`), [3])
  assert.equal(readerText('a.py', bad), null)
})

test('withImageTextCheck: görseldeki yazı üretimden önce denetlenir, ikinci çağrı üretir', async () => {
  let made = 0
  const t = withImageTextCheck({ name: 'generate_image', description: '', parameters: {}, run: async () => { made++; return 'Üretildi' } }, P)
  const prompt = 'Kart. Başlık: "Işık önemli bir rol oynar"'
  assert.match(String(await t.run({ path: 'p.jpg', prompt })), /henüz üretilmedi[\s\S]*abarti/)
  assert.equal(made, 0)
  assert.equal(await t.run({ path: 'p.jpg', prompt }), 'Üretildi')
  assert.equal(await t.run({ path: 'q.jpg', prompt: 'Işık önemli bir rol oynar. Başlık: "Mutlu yıllar"' }), 'Üretildi')
})
