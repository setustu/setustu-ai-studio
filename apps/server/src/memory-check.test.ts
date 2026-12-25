import { test } from 'node:test'
import assert from 'node:assert/strict'
import { verifiedChange } from './memory-check.ts'
import type { MemoryFact } from './memory.ts'

const known = [{ id: 'a', text: 'Kullanıcı Kuzey Fırın için çalışıyor.' }, { id: 'b', text: 'Kullanıcı Ankara\'da.' }] as MemoryFact[]
const words = ['Artık Kuzey Fırın\'da çalışmıyorum, malzeme listesini hazırla.']

test('hafıza değişikliği: birebir alıntı şart, sözcük parçası yetmez, numara listede olmalı', () => {
  const c = verifiedChange('```json\n' + JSON.stringify({
    ekle: [{ olgu: 'Uydurma.', alinti: 'hiç söylemedi' }, { olgu: 'Parça.', alinti: 'alz' }, { olgu: 'Alıntısız.' }, { olgu: 'Fırından ayrıldı.', kategori: 'yok', onem: 9, alinti: 'artık KUZEY fırın\'da çalışmıyorum' }],
    unut: [{ no: 1, alinti: 'Kuzey Fırın\'da çalışmıyorum' }, { no: 2, alinti: 'Ankara' }, { no: 7, alinti: 'malzeme listesini' }],
  }) + '\n```', words, known)
  assert.deepEqual(c.add.map((f) => f.text), ['Fırından ayrıldı.'])
  assert.deepEqual(c.removeIds, ['a'])
  assert.deepEqual(verifiedChange('üzgünüm', words, known), { add: [], removeIds: [] })
})
