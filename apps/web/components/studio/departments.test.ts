import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { HEAD_CHIEF, chiefOf, deptName } from './departments.ts'

const GROUPS = ['agents', 'business', 'content', 'design', 'engineering', 'game', 'marketing', 'research']

test('her departmanın ayrı bir şefi var', () => {
  const names = GROUPS.map((g) => chiefOf(`setustu-ai-${g}`)?.name)
  assert.ok(names.every(Boolean))
  assert.equal(new Set([...names, HEAD_CHIEF.name]).size, GROUPS.length + 1)
})

test('departman adı önekli ve öneksiz grupta aynı', () => {
  assert.equal(deptName('setustu-ai-marketing'), 'Pazarlama')
  assert.equal(deptName('marketing'), 'Pazarlama')
})

test('tanınmayan departman şefsiz de çalışır', () => {
  assert.equal(chiefOf('setustu-ai-yeni'), undefined)
  assert.equal(deptName('setustu-ai-yeni'), 'yeni')
})

test('her şefin portre dosyası yerinde', () => {
  for (const c of [HEAD_CHIEF, ...GROUPS.map((g) => chiefOf(g)!)]) {
    assert.ok(c.image && existsSync(new URL(`../../public${c.image}`, import.meta.url)), c.name)
  }
})
