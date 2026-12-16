// Gateway'i başlatır: `node src/main.ts`. Masaüstü uygulaması bunu alt süreç olarak çalıştırır.
// Hazır olunca stdout'a tek satır yazar: "http://127.0.0.1:<kapı>/v1 <anahtar dosyasının yolu>".
// Hata durumunda stderr'e "GATEWAY_ERROR <neden>" yazıp sıfırdan farklı kodla çıkar.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { createGateway } from './gateway.ts'
import { ensureKey, keyPath } from './key.ts'

const port = Number(process.env.SETUSTU_GATEWAY_PORT ?? 8317)
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  console.error('GATEWAY_ERROR bad-port')
  process.exit(2)
}
// OpenAI API anahtarı yalnız bellekte tutulur ve yalnız OpenAI hedefine gider; ortamdan hemen silinir.
const apiKey = process.env.OPENAI_API_KEY?.trim() || undefined
delete process.env.OPENAI_API_KEY
delete process.env.CODEX_API_KEY

let key: string
const file = keyPath()
try { key = ensureKey(file) } catch {
  console.error('GATEWAY_ERROR key-file')
  process.exit(4)
}
const cwd = mkdtempSync(join(tmpdir(), 'setustu-gateway-run-'))
const gateway = createGateway({
  port: () => port, key, apiKey, spawn, fetch: globalThis.fetch, env: process.env, cwd,
  claudeDir: join(homedir(), '.setustu-claude'),
  // Aynı anda kaç model isteği (her biri bir CLI süreci). Fazlası sıraya girer.
  concurrency: Number(process.env.SETUSTU_GATEWAY_CONCURRENCY) || 3,
})
const server = createServer((req, res) => { void gateway.handle(req, res) })
server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(`GATEWAY_ERROR ${e.code === 'EADDRINUSE' ? 'port-in-use' : e.code === 'EACCES' || e.code === 'EPERM' ? 'port-denied' : 'listen'}`)
  process.exit(3)
})
server.listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/v1 ${file}`))

function stop() {
  gateway.abort()
  server.close()
  server.closeAllConnections()
  try { rmSync(cwd, { recursive: true, force: true }) } catch {}
  process.exit(0)
}
process.once('SIGTERM', stop)
process.once('SIGINT', stop)
// Üst süreç (masaüstü uygulaması) kapanırsa stdin kapanır; Gateway de kapanır.
if (process.env.SETUSTU_GATEWAY_PARENT === '1') {
  process.stdin.resume()
  process.stdin.once('end', stop)
}
