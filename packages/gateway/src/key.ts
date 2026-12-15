// Gateway anahtarı: os.tmpdir()/setustu-gateway-<uid>/local.key (dizin 0700, dosya 0600). Geçerli anahtar
// yeniden kullanılır, yoksa 32 rastgele bayttan 64 hex üretilir. Anahtarın kendisi hiçbir yere yazdırılmaz.
import { randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export function keyPath(dir = tmpdir()): string {
  return join(dir, `setustu-gateway-${process.getuid?.() ?? 0}`, 'local.key')
}

export function ensureKey(file = keyPath()): string {
  const dir = file.slice(0, file.lastIndexOf('/'))
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  try {
    const existing = readFileSync(file, 'utf8').trim()
    if (/^[0-9a-f]{64}$/.test(existing)) { chmodSync(file, 0o600); return existing }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
  const key = randomBytes(32).toString('hex')
  writeFileSync(file, key, { mode: 0o600 })
  chmodSync(file, 0o600)
  return key
}
