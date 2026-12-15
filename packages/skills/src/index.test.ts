import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { loadRegistry, parseFrontmatter } from './index.ts'

// Studio, skill grubu repolarıyla aynı çalışma alanında durur.
const ROOT = process.env.SETUSTU_SKILLS_ROOT ?? fileURLToPath(new URL('../../../../', import.meta.url))

test('ön bilgi ayrıştırılır, tırnaklar atılır', () => {
  const fm = parseFrontmatter('---\nname: "a-b"\ndescription: Bir iş yapar\nversion: 1\n---\n# x')
  assert.deepEqual(fm, { name: 'a-b', description: 'Bir iş yapar' })
})

test('ön bilgi yoksa boş döner', () => {
  assert.deepEqual(parseFrontmatter('# başlık'), {})
})

test('çalışma alanındaki skill grupları okunur', async () => {
  const reg = await loadRegistry(ROOT)
  assert.ok(reg.list().length >= 80, `skill sayısı: ${reg.list().length}`)
  const listing = reg.get('ecommerce-listing')
  assert.equal(listing?.group, 'setustu-ai-marketing')
  assert.match(await reg.body('ecommerce-listing'), /listing_check\.py/)
  await assert.rejects(reg.body('yok-boyle-skill'))
})
