// Doğal yazım: okunmak için yazılan her metinde geçerli kural ve dosya yazılınca kendiliğinden çalışan denetim.
// Kalıplar kopyalanmaz; human-writing skill'inin scripts/patterns.tsv dosyasından okunur.
import type { Tool } from './loop.ts'

/** Sistem metnine her zaman girer; model skill'i yüklemeyi unutsa da geçerlidir. */
export const WRITING = `Doğal yazım (her zaman; istenmesini bekleme): insanların okuyacağı her metni (yanıtın, rapor, e-posta, mesaj, post altyazısı, görselin üstündeki yazı, reklam, sayfa ve ürün metni, haber, sunum, video metni, arayüz metni, belge) aynı ölçüyle, konuyu bilen bir insan gibi yaz.
- Doğrudan konuya gir. "Harika soru", "elbette", "umarım yardımcı olur" gibi açılış ve kapanış, sonda aynı şeyi özetleyen paragraf yazma.
- Somut yaz: abartı, dayanaksız övgü ("eşsiz", "çığır açan"), "önemli rol oynar", "uzmanlara göre" gibi boş veya sahipsiz ifade kullanma.
- Yapay düzen kurma: "sadece X değil, aynı zamanda Y", zorlama üçlemeler, uzun tire (—), gereksiz başlık, kalın yazı, emoji ve etiket yığını. Cümle uzunluğunu değiştir.
- Türkçede çeviri kokan yapıdan kaçın ("sahip olmak", "olarak hizmet vermek"); Türkçe karakterleri ve yazımı doğru kullan.
- Marka sesi veya kullanıcının üslup isteği varsa o önce gelir. Doğallık için bilgi, sayı, deneyim ya da tanık uydurma; metni bir insanın yazdığını iddia etme.
- Metin dosyası ve görsel yazısı kendiliğinden denetlenir, sonucu araç yanıtında görürsün; ayrıca human-writing çalıştırman gerekmez.
- Dokunma: kod, veri, doğrudan alıntı, hukuki metin ve kullanıcının aynen istediği metin.`

export interface ProsePattern { lang: 'tr' | 'en' | 'any'; category: string; re: RegExp; advice: string }
export interface ProseFinding { line: number; category: string; text: string; advice: string }

/** patterns.tsv: dil, kategori, ERE deseni (küçük harf), öneri; sekmeyle ayrılır. Bozuk satır atlanır. */
export function parseProsePatterns(tsv: string): ProsePattern[] {
  const out: ProsePattern[] = []
  for (const line of tsv.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue
    const [lang, category, pattern, advice] = line.split('\t')
    if ((lang !== 'tr' && lang !== 'en' && lang !== 'any') || !category || !pattern || !advice) continue
    try { out.push({ lang, category, re: new RegExp(`(?<![\\p{L}\\p{N}_])(?:${pattern})`, 'u'), advice }) } catch { /* desteklenmeyen desen */ }
  }
  return out
}

/** Okunan metin: kod bloğu, alıntı, ön bilgi, satır içi kod ve adresler dışarıda kalır; satır numarası korunur. */
function proseLines(text: string): string[] {
  let fence = false
  let front = false
  return text.split(/\r?\n/).map((raw, i) => {
    if (i === 0 && raw === '---') { front = true; return '' }
    if (front) { if (raw === '---' || raw === '...') front = false; return '' }
    if (/^\s*(```|~~~)/.test(raw)) { fence = !fence; return '' }
    if (fence || /^\s*(>|<!--)/.test(raw)) return ''
    return raw.replace(/`[^`]*`/g, ' ').replace(/\]\([^)]*\)/g, ']').replace(/https?:\/\/[^\s)>]+/g, ' ')
      .replace(/"[^"]*"|“[^”]*”|«[^»]*»/g, ' ')
  })
}

export function proseCheck(text: string, patterns: ProsePattern[]): ProseFinding[] {
  const lines = proseLines(text)
  const all = lines.join(' ')
  const words = all.split(/\s+/).filter(Boolean).length
  const lang = (all.match(/[ışğİŞĞ]/g)?.length ?? 0) * 50 > words ? 'tr' : 'en'
  const out: ProseFinding[] = []
  lines.forEach((line, i) => {
    if (!line.trim()) return
    // Kalıp satır sonunda bölünmüş olabilir; eşleşme başladığı satıra yazılır.
    const low = `${line} ${lines[i + 1] ?? ''}`.toLocaleLowerCase(lang)
    for (const p of patterns) {
      if (p.lang !== 'any' && p.lang !== lang) continue
      const m = p.re.exec(low)
      if (m && m.index < line.length) out.push({ line: i + 1, category: p.category, text: m[0].trim(), advice: p.advice })
    }
  })
  const dashes = all.match(/—/g)?.length ?? 0
  if (dashes >= 3) out.push({ line: lines.findIndex((l) => l.includes('—')) + 1, category: 'noktalama', text: `${dashes} uzun tire`, advice: 'Virgül, iki nokta veya ayrı cümle kullan.' })
  return out
}

const MAX_SHOWN = 12
/** Aynı dosyada bu kadar yazımdan sonra bulgu gönderilmez: ajan düzeltme döngüsüne girmesin. */
const MAX_ROUNDS = 2

const blank = (s: string) => s.replace(/[^\n]/g, ' ')

/** Dosyanın okura görünen metni; satır numaraları korunur. Metin taşımayan türde null. */
export function readerText(path: string, content: string): string | null {
  const ext = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase()
  switch (ext) {
    case 'md': case 'markdown': case 'txt': case 'srt': case 'vtt': return content
    case 'html': case 'htm':
      return content.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, blank).replace(/<!--[\s\S]*?-->/g, blank).replace(/<[^>]*>/g, blank)
    // Tırnak burada alıntı değil, hücre sınırıdır.
    case 'csv': case 'tsv': return content.replace(/"/g, ' ')
    // Yalnız değerler okunur; anahtarlar koddur.
    case 'json': return content.replace(/"(?:[^"\\]|\\.)*"\s*:/g, blank).replace(/"/g, ' ')
    default: return null
  }
}

const listing = (found: ProseFinding[], where: (f: ProseFinding) => string) =>
  `${found.length} öneri verdi${found.length > MAX_SHOWN ? ` (ilk ${MAX_SHOWN})` : ''}:\n`
  + found.slice(0, MAX_SHOWN).map((f) => `- ${where(f)}[${f.category}] "${f.text}": ${f.advice}`).join('\n')

/** write_file aracını sarar: okunacak metin yazılınca doğal yazım denetimi kendiliğinden çalışır, bulgular ajana döner. */
export function withProseCheck(tool: Tool, patterns: ProsePattern[]): Tool {
  if (!patterns.length) return tool
  const rounds = new Map<string, number>()
  return {
    ...tool,
    run: async (i) => {
      const out = await tool.run(i)
      if (typeof out !== 'string' || typeof i.path !== 'string' || i.content == null) return out
      const text = readerText(i.path, typeof i.content === 'string' ? i.content : JSON.stringify(i.content, null, 2))
      if (text === null) return out
      const found = proseCheck(text, patterns)
      if (!found.length) return `${out}\nDoğal yazım denetimi: temiz.`
      const round = (rounds.get(i.path) ?? 0) + 1
      if (round > MAX_ROUNDS) return `${out}\nDoğal yazım denetimi: ${found.length} öneri kaldı; bilerek bıraktıklarını raporda belirt.`
      rounds.set(i.path, round)
      return `${out}\n\nDoğal yazım denetimi ${listing(found, (f) => `satır ${f.line} `)}\n`
        + 'Haklı olanları düzeltip dosyayı bir kez daha yaz; anlamı, sayıları ve alıntıları değiştirme. Bağlamda doğru olanı bırak.'
    },
  }
}

/**
 * generate_image aracını sarar: istemde tırnak içinde verilen, görsele basılacak yazılar üretimden ÖNCE denetlenir
 * (yazı sonradan düzeltilemez, üretim uzun sürer). Aynı dosya için yalnız bir kez geri çevirir.
 */
export function withImageTextCheck(tool: Tool, patterns: ProsePattern[]): Tool {
  if (!patterns.length) return tool
  const asked = new Set<string>()
  return {
    ...tool,
    run: async (i) => {
      const path = String(i.path)
      if (typeof i.prompt === 'string' && !asked.has(path)) {
        const texts = [...i.prompt.matchAll(/"([^"]+)"|“([^”]+)”|«([^»]+)»/g)].map((m) => (m[1] ?? m[2] ?? m[3] ?? '').replace(/\s+/g, ' '))
        const found = proseCheck(texts.join('\n'), patterns)
        if (found.length) {
          asked.add(path)
          return `Görsel henüz üretilmedi. Görseldeki yazılar için doğal yazım denetimi ${listing(found, () => '')}\n`
            + 'Haklı olanları düzeltip aracı yeniden çağır. Yazıyı kullanıcı aynen verdiyse ya da bağlamda doğruysa aynı istemle yeniden çağır; bu kez üretilir.'
        }
      }
      return tool.run(i)
    },
  }
}
