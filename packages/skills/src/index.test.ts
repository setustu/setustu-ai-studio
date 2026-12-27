import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { DEPARTMENTS } from '@setustu/shared'
import { loadRegistry, loadSpecialists, parseFrontmatter, parseSpecialist } from './index.ts'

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

test('uzman tanımları okunur; her departmanın uzmanı ve becerisi vardır', async () => {
  const list = await loadSpecialists(ROOT), reg = await loadRegistry(ROOT)
  for (const d of Object.keys(DEPARTMENTS)) assert.ok(list.some((s) => s.department === d), d)
  const w = list.find((s) => s.id === 'setustu-copywriter')!
  assert.deepEqual([w.name, w.department, w.write, w.shell, w.web], ['Metin yazarı', 'content', true, false, true])
  assert.match(w.body, /^# Copywriter/)
  for (const s of list) for (const k of s.skills) assert.ok(reg.get(k), `${s.id}: ${k}`)
})

test('eksik ya da departmanı bilinmeyen uzman tanımı alınmaz', () => {
  assert.equal(parseSpecialist('# başlık'), undefined)
  assert.equal(parseSpecialist('---\nid: x\nrole: r\ndomain: yok\n---\nmetin'), undefined)
})
