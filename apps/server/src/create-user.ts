// Sunucuda kullanıcı açar ya da parolasını değiştirir. Parola ekrana yazılmadan okunur.
//   node create-user.mjs <e-posta>            (AUTH_FILE ile dosya; yoksa .data/auth.json)
//   node create-user.mjs --sil <e-posta>
//   node create-user.mjs --liste
import { fileURLToPath } from 'node:url'
import { AuthStore, MIN_PASSWORD } from './auth.ts'

const file = process.env.AUTH_FILE ?? fileURLToPath(new URL('../../../.data/auth.json', import.meta.url))
const store = await AuthStore.load(file)
const [a, b] = process.argv.slice(2)

function ask(q: string): Promise<string> {
  return new Promise((resolve) => {
    process.stdout.write(q)
    const stdin = process.stdin
    let s = ''
    if (stdin.isTTY) stdin.setRawMode(true)
    stdin.resume()
    stdin.setEncoding('utf8')
    const on = (raw: string) => {
      // Yapıştırma işaretleri (ESC[200~ … ESC[201~) ve ok tuşları gibi kaçış dizileri parolaya girmesin.
      const ch = raw.replace(/\u001b\[[0-9;?]*[ -\/]*[@-~]/g, '').replace(/\u001b./g, '')
      for (const c of ch) {
        if (c === '\r' || c === '\n') { stdin.off('data', on); if (stdin.isTTY) stdin.setRawMode(false); stdin.pause(); process.stdout.write('\n'); return resolve(s) }
        if (c === '\u0003') process.exit(130)
        if (c === '\u007f' || c === '\b') s = [...s].slice(0, -1).join('')
        else if (c >= ' ') s += c
      }
    }
    stdin.on('data', on)
  })
}

if (a === '--liste') {
  console.log(store.emails().join('\n') || '(kullanıcı yok)')
} else if (a === '--sil' && b) {
  console.log((await store.removeUser(b)) ? 'Silindi.' : 'Bulunamadı.')
} else if (a && !a.startsWith('--')) {
  const p1 = await ask(`Parola (en az ${MIN_PASSWORD} karakter): `)
  const p2 = await ask('Parola (tekrar): ')
  if (p1 !== p2) { console.error('Parolalar aynı değil.'); process.exit(1) }
  try { await store.setUser(a, p1) } catch (e) { console.error((e as Error).message); process.exit(1) }
  console.log(`Hazır: ${a.trim().toLowerCase()} · parola ${[...p1].length} karakter olarak kaydedildi (${file})`)
} else {
  console.log('Kullanım: create-user <e-posta> | --sil <e-posta> | --liste')
  process.exit(2)
}
