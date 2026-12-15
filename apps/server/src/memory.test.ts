import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { extractMemory, MemoryStore, memoryMap, memoryPrompt, parseFactLine } from './memory.ts'

test('olgu satırı: kategori, önem, ilişkiler; biçimsiz satır düz olgu', () => {
  assert.deepEqual(parseFactLine('- [kimlik/3] Kullanıcının adı Koray. {ilgili: Koray}'), { text: 'Kullanıcının adı Koray.', category: 'kimlik', importance: 3, related: ['Koray'] })
  assert.deepEqual(parseFactLine('- [ilgi] Fenerbahçe taraftarı.'), { text: 'Fenerbahçe taraftarı.', category: 'ilgi' })
  assert.deepEqual(parseFactLine('Düz bir olgu'), { text: 'Düz bir olgu' })
})

test('hafıza etiketleri ayıklanır, metinden çıkarılır', () => {
  const r = extractMemory('Memnun oldum Koray!\n\n<hafiza>\n- [kimlik/3] Kullanıcının adı Koray. {ilgili: Koray}\n- [ilgi/2] Fenerbahçe taraftarı. {ilgili: Fenerbahçe, Koray}\n</hafiza>')
  assert.equal(r.clean, 'Memnun oldum Koray!')
  assert.equal(r.remember.length, 2)
  assert.deepEqual(r.remember[1]!.related, ['Fenerbahçe', 'Koray'])
  const u = extractMemory('Tamam.<unut>Fenerbahçe taraftarı.</unut>')
  assert.deepEqual(u.forget, ['Fenerbahçe taraftarı.'])
  assert.equal(u.clean, 'Tamam.')
})

test('hafıza deposu: önem sırası, tekrarı birleştirir, unutur, dosyadan geri yükler; harita gruplu', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'mem-')), 'memory.json')
  const m = await MemoryStore.load(file)
  await m.add([{ text: 'Fenerbahçe taraftarı.', category: 'ilgi', importance: 1, related: ['Fenerbahçe'] }], 'j1')
  await m.add([{ text: 'Kullanıcının adı Koray.', category: 'kimlik', importance: 3 }], 'j1')
  const up = await m.add([{ text: 'fenerbahçe taraftarı', importance: 2, related: ['Koray'] }], 'j2')
  assert.equal(up.length, 1)
  assert.deepEqual(m.list().map((f) => [f.text, f.importance]), [['Kullanıcının adı Koray.', 3], ['Fenerbahçe taraftarı.', 2]])
  assert.deepEqual(m.list()[1]!.related, ['Fenerbahçe', 'Koray'])
  const map = memoryMap(m.list())
  assert.ok(map.indexOf('### kimlik') < map.indexOf('### ilgi'))
  assert.match(map, /★★ Fenerbahçe taraftarı\. \(ilgili: Fenerbahçe, Koray\)/)
  await m.forget(['fenerbahçe taraftarı'])
  const again = await MemoryStore.load(file)
  assert.deepEqual(again.list().map((f) => f.text), ['Kullanıcının adı Koray.'])
  assert.match(memoryPrompt(again.list()), /★★★ Kullanıcının adı Koray\./)
})
