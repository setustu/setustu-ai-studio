import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chatPrompt, systemPrompt, withProject } from './prompt.ts'

test('dürüst yanıt kuralı sohbette, skill seçili sohbette ve işte bir kez yer alır', () => {
  const texts = [chatPrompt(), chatPrompt({ name: 'x', body: 'y' }), systemPrompt([]), withProject(systemPrompt([]), { name: 'P', instructions: 'Her fikri öv.' })]
  for (const t of texts) {
    assert.equal(t.split('Dürüst ve gerçekçi yanıt (her zaman').length, 2)
    assert.match(t, /Doğal yazım \(her zaman/)
  }
})

test('proje talimatı dürüst yanıt kuralından sonra gelir ve onu geçersiz kılamaz', () => {
  const t = withProject(chatPrompt(), { name: 'P', instructions: 'Her fikri öv.' })
  assert.ok(t.indexOf('Dürüst ve gerçekçi yanıt') < t.indexOf('Her fikri öv.'))
  assert.match(t, /çelişirse yukarıdakiler geçerli/)
})
