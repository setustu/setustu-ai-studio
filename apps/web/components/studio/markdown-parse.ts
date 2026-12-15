// Markdown blok ayrıştırıcı: saf fonksiyon, React'e bağlı değil (node --test ile denenir).
export type Block =
  | { t: 'h'; level: number; text: string }
  | { t: 'p'; text: string }
  | { t: 'code'; lang: string; text: string }
  | { t: 'ul' | 'ol'; items: string[]; start: number }
  | { t: 'quote'; text: string }
  | { t: 'hr' }
  | { t: 'table'; head: string[]; rows: string[][] }

/** Metni bloklara ayırır. Saf fonksiyon; testlenir. */
export function parseBlocks(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n')
  const out: Block[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]!
    const fence = line.match(/^\s*(```|~~~)\s*([\w+-]*)/)
    if (fence) {
      const body: string[] = []
      i++
      while (i < lines.length && !lines[i]!.trim().startsWith(fence[1]!)) body.push(lines[i++]!)
      i++
      out.push({ t: 'code', lang: fence[2] ?? '', text: body.join('\n') })
      continue
    }
    if (!line.trim()) { i++; continue }
    // Tablo: | a | b | satırı ve ardından |---|---| ayırıcı.
    if (/^\s*\|/.test(line) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? '')) {
      const cells = (l: string) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
      const head = cells(line)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && /^\s*\|/.test(lines[i]!)) rows.push(cells(lines[i++]!))
      out.push({ t: 'table', head, rows })
      continue
    }
    const h = line.match(/^(#{1,6})\s+(.*)$/)
    if (h) { out.push({ t: 'h', level: h[1]!.length, text: h[2]!.replace(/\s+#+\s*$/, '') }); i++; continue }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push({ t: 'hr' }); i++; continue }
    if (/^\s*>/.test(line)) {
      const body: string[] = []
      while (i < lines.length && /^\s*>/.test(lines[i]!)) body.push(lines[i++]!.replace(/^\s*>\s?/, ''))
      out.push({ t: 'quote', text: body.join('\n') })
      continue
    }
    const bullet = /^\s*[-*+•]\s+/
    const num = /^\s*(\d+)[.)]\s+/
    if (bullet.test(line) || num.test(line)) {
      const ordered = num.test(line)
      const re = ordered ? num : bullet
      const start = ordered ? Number(line.match(num)![1]) : 1
      const items: string[] = []
      while (i < lines.length && (re.test(lines[i]!) || (items.length && /^\s{2,}\S/.test(lines[i]!)))) {
        if (re.test(lines[i]!)) items.push(lines[i]!.replace(re, ''))
        else items[items.length - 1] += ` ${lines[i]!.trim()}`
        i++
      }
      out.push({ t: ordered ? 'ol' : 'ul', items, start })
      continue
    }
    const para: string[] = []
    while (i < lines.length && lines[i]!.trim() && !/^(#{1,6}\s|\s*```|\s*~~~|\s*>|\s*\||\s*[-*+•]\s|\s*\d+[.)]\s)/.test(lines[i]!)) para.push(lines[i++]!)
    if (!para.length) para.push(lines[i++]!)
    out.push({ t: 'p', text: para.join('\n') })
  }
  return out
}

/**
 * Kod bloğu bir SVG çizimiyse çizimin kaynağını döndürür, değilse null.
 * Dil etiketi `svg`/`xml` olabilir ya da hiç olmayabilir; etiketin ayrı satıra düştüğü yapıştırmalar da tanınır.
 */
export function svgSource(lang: string, text: string): string | null {
  let body = text.trim()
  if (/^(svg|xml)\s*\n/i.test(body)) body = body.replace(/^\w+\s*\n/, '')
  if (lang && !/^(svg|xml|html)$/i.test(lang)) return null
  const start = body.search(/<svg[\s>]/i)
  const end = body.toLowerCase().lastIndexOf('</svg>')
  if (start < 0 || end < start) return null
  if (body.slice(0, start).replace(/<\?xml[^>]*\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>/gi, '').trim()) return null
  let svg = body.slice(start, end + 6)
  // img içinde çizilmesi için ad alanı şart.
  if (!/<svg[^>]*\sxmlns=/i.test(svg)) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"')
  return svg
}
