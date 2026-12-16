import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { jpegCommand, psQuote, resolveCommand } from './command.ts'

test('Windows: CLI PATH içinde .exe olarak bulunur; diğer sistemlerde dokunulmaz', () => {
  const env = { PATH: 'C:\\a;C:\\b' }
  const has = (p: string) => p === join('C:\\b', 'codex.exe')
  assert.equal(resolveCommand('codex', env, 'win32', has), join('C:\\b', 'codex.exe'))
  assert.equal(resolveCommand('claude', env, 'win32', has), 'claude')
  assert.equal(resolveCommand('codex', env, 'darwin', has), 'codex')
})

test('PowerShell JPEG komutu yolları güvenli tırnaklar', () => {
  assert.equal(psQuote("C:\\Users\\O'Neil\\a.png"), "'C:\\Users\\O''Neil\\a.png'")
  const args = jpegCommand('C:\\t\\in.png', 'C:\\t\\out.jpg')
  assert.deepEqual(args.slice(0, 3), ['-NoProfile', '-NonInteractive', '-Command'])
  assert.match(args[3]!, /FromFile\('C:\\t\\in\.png'\)/)
  assert.match(args[3]!, /Save\('C:\\t\\out\.jpg'/)
})
