import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isLogin, loginPath, safeNext } from './login-path.ts'

test('mesajlaşma kendi giriş ekranına, öbür sayfalar Studio girişine gider', () => {
  assert.equal(loginPath('/mesajlar'), '/mesajlar/giris')
  assert.equal(loginPath('/mesajlar/giris'), '/mesajlar/giris')
  assert.equal(loginPath('/ayarlar'), '/giris')
  assert.equal(loginPath('/mesajlarim'), '/giris')
  assert.ok(isLogin('/giris') && isLogin('/mesajlar/giris') && !isLogin('/mesajlar'))
})

test('girişten sonra yalnız site içi yola dönülür', () => {
  const go = (next: string) => safeNext(`?next=${encodeURIComponent(next)}`, '/mesajlar')
  assert.equal(safeNext('', '/mesajlar'), '/mesajlar')
  assert.equal(go('/mesajlar?sohbet=hope'), '/mesajlar?sohbet=hope')
  for (const bad of ['//kotu.test', '/\\kotu.test', 'https://kotu.test', '/giris', '/mesajlar/giris']) assert.equal(go(bad), '/mesajlar')
})
