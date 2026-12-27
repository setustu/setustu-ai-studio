// Gelen mailin modele gitmeden önceki süzgeci: gizli mailler hiç gönderilmez, kalanlardaki kimlik ve kart numaraları örtülür.
export interface Incoming {
  uid: number
  messageId: string
  references: string[]
  from: { name: string; address: string }
  /** Yanıtın gideceği adres: Reply-To, yoksa gönderen. */
  replyTo: string
  subject: string
  at: string
  text: string
  files: string[]
  /** Makinenin gönderdiği ileti (Auto-Submitted, noreply). Yanıtlanmaz. */
  automatic: boolean
  /** Bülten ya da liste iletisi. Modele sorulmaz. */
  bulk: boolean
}

const BANK = /(^|[.@-])(\w*bank(asi|a|as)?|garantibbva|yapikredi|enpara|qnb|teb|ing|hsbc|kuveytturk|albaraka|wise|papara|paypal|iyzico|param|bkm|troy)\b/i
const CODE_WORDS = '(?:doğrulama|onay|güvenlik|giriş|tek kullanımlık|aktivasyon|verification|security|sign-?in|log-?in|one-?time|authentication|access)'
const CODE = new RegExp(`${CODE_WORDS}[^\\n]{0,25}(?:kod|code|şifre|parola|password|passcode|pin)`, 'iu')
const OTP = /\b(otp|2fa|mfa)\b/i
/** Kodun kendisi: 4-8 hane ya da "G-123456", "ABC-DEF" biçimleri. */
const DIGITS = /(?<![\d.,/-])(?:[A-Z]-)?\d{3}[ -]?\d{1,5}(?![\d.,/-]\d)|\b[A-Z0-9]{3,4}-[A-Z0-9]{3,4}\b/
const RESET = /(şifre|parola)\S{0,8}[^\n]{0,30}(sıfırla|yenile|değiştir|belirle|oluştur)|(reset|change|set|forgot)\S{0,4}[^\n]{0,20}password|password[^\n]{0,20}(reset|change)|(giriş|oturum açma) (bağlantı|link)|(sign-?in|log-?in|magic) link/iu
const STATEMENT = /(hesap|kart|kredi kartı)\S{0,8}[^\n]{0,20}(ekstre|özet|hareket)|\bdekont\b|(account|card) statement/iu

/** Modele hiç gitmemesi gereken mailin türü. Emin olunamayan durumda gizli sayılır; kullanıcı özette sayısını ve göndereni görür. */
export function secret(m: Pick<Incoming, 'from' | 'subject' | 'text' | 'automatic'>): 'banka' | 'giriş kodu' | 'şifre işlemi' | null {
  const domain = m.from.address.split('@')[1] ?? ''
  if (BANK.test(domain)) return 'banka'
  if (m.automatic && STATEMENT.test(m.subject)) return 'banka'
  const all = `${m.subject}\n${m.text.slice(0, 20_000)}`
  if (CODE.test(all) || OTP.test(all)) {
    // Kod sözcüğünün yakınında kod da varsa. "Doğrulama kodu gelmiyor" diyen müşteri okunur.
    for (const re of [CODE, OTP]) {
      for (const hit of all.matchAll(new RegExp(re.source, `${re.flags.replace('g', '')}g`))) {
        if (DIGITS.test(all.slice(Math.max(0, hit.index - 80), hit.index + hit[0].length + 120))) return 'giriş kodu'
      }
    }
    if (m.automatic) return 'giriş kodu'
  }
  if (RESET.test(m.subject) || (m.automatic && RESET.test(all))) return 'şifre işlemi'
  return null
}

const luhn = (d: string) => [...d].reverse().reduce((n, c, i) => { const v = Number(c) * (i % 2 ? 2 : 1); return n + (v > 9 ? v - 9 : v) }, 0) % 10 === 0
function tckn(d: string): boolean {
  if (!/^[1-9]\d{10}$/.test(d)) return false
  const n = [...d].map(Number) as number[]
  const odd = n[0]! + n[2]! + n[4]! + n[6]! + n[8]!, even = n[1]! + n[3]! + n[5]! + n[7]!
  return (((odd * 7 - even) % 10) + 10) % 10 === n[9] && n.slice(0, 10).reduce((a, b) => a + b, 0) % 10 === n[10]
}

export function mask(text: string): string {
  return text
    .replace(/(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g, (x) => (luhn(x.replace(/\D/g, '')) ? '[kart numarası]' : x))
    .replace(/(?<!\d)\d{11}(?!\d)/g, (x) => (tckn(x) ? '[kimlik numarası]' : x))
    .replace(/(?<!\p{L})((?:şifre|parola|password)\S{0,4}\s*[:=]\s*)\S+/giu, '$1[örtüldü]')
}

/** Alıntılanan eski yazışma ve gereksiz boşluk atılır. */
export function clean(text: string, max = 6_000): string {
  const lines = text.replace(/\r/g, '').split('\n')
  const cut = lines.findIndex((l, i) => i > 0 && (/^(-{2,}\s*)?(Orijinal|Özgün|Original|Forwarded|İletilen)\s+(İleti|Mesaj|Message)/i.test(l.trim()) || /^(On .{5,120} wrote|.{5,120} (tarihinde|şunları yazdı|yazdı)[^\n]{0,80}):\s*$/i.test(l.trim())))
  const kept = (cut > 0 ? lines.slice(0, cut) : lines).filter((l) => !l.startsWith('>'))
  const body = mask(kept.join('\n').replace(/[ \t\u00a0\u200b-\u200f\u2060\ufeff]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim())
  return body.length > max ? `${body.slice(0, max)}\n(kısaltıldı)` : body
}

/** Mailden gelen metin sohbete düz yazı olarak girer: bağlantı ve biçim taşıyamaz. */
export const plain = (s: string, max: number): string =>
  s.replace(/https?:\/\/\S+|www\.\S+/gi, '[bağlantı]').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069]+/g, ' ').replace(/[<>[\]`*_|\\#]/g, (c) => (c === '[' ? '(' : c === ']' ? ')' : ''))
    .replace(/\s+/g, ' ').trim().slice(0, max)

const BLOCK = new Set(['p', 'div', 'br', 'tr', 'li', 'table', 'h1', 'h2', 'h3', 'h4', 'blockquote', 'hr'])
const SKIP = new Set(['style', 'script', 'head', 'title'])
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** HTML mailin düz yazısı. Tek geçiştir: iç içe binlerce etiketle gelen kötü niyetli mail sunucuyu bekletemez. */
export function htmlText(html: string): string {
  const low = html.toLowerCase()
  // Türkçe İ gibi harfler küçültülünce uzunluk değişebilir; o zaman özgün metinde aranır.
  const find = low.length === html.length ? low : html
  let out = '', i = 0
  while (i < html.length) {
    const open = html.indexOf('<', i)
    if (open === -1) { out += html.slice(i); break }
    out += html.slice(i, open)
    if (find.startsWith('<!--', open)) {
      const end = find.indexOf('-->', open + 4)
      if (end === -1) break
      i = end + 3
      continue
    }
    const name = /^[a-z][a-z0-9]*/.exec(find.slice(open + (find[open + 1] === '/' ? 2 : 1), open + 14))?.[0] ?? ''
    let from = open
    if (SKIP.has(name) && find[open + 1] !== '/') {
      from = find.indexOf(`</${name}`, open)
      if (from === -1) break
    }
    const end = html.indexOf('>', from)
    if (end === -1) break
    if (BLOCK.has(name)) out += '\n'
    i = end + 1
  }
  return out.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{2,6});/gi, (x, k: string) => {
    if (k[0] !== '#') return NAMED[k.toLowerCase()] ?? x
    const n = k[1]?.toLowerCase() === 'x' ? parseInt(k.slice(2), 16) : Number(k.slice(1))
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''
  })
}
