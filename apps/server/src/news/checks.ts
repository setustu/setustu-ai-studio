// Yayın kapılarının modelsiz kısmı. Ajan ne derse desin haber bunlardan geçmeden ilerlemez.
import type { NewsDossier, NewsDraft } from '@setustu/shared'

const TAG = /\[\s*(?:C\d+(?:\s*,\s*C\d+)*|BİLİNMİYOR)\s*\]/g
export const untag = (s: string) => s.replace(new RegExp(`[ \\t]*${TAG.source}`, 'g'), '').replace(/\s+([.,!?…])/g, '$1').trim()

/** 1.500.000, 1,500,000 ve 1500000 aynı sayılır. 12 ve altı denetlenmez (kaynakta yazıyla geçebilir). */
export const numbers = (s: string) => (s.match(/\d+(?:[.,:]\d+)*/g) ?? []).map((n) => n.replace(/[.,:]/g, '').replace(/^0+(?=\d)/, ''))
export const small = (n: string) => Number(n) <= 12
const flat = (s: string) => s.toLowerCase().replace(/[“”«»"]/g, '').replace(/[’‘]/g, "'").replace(/[–—]/g, '-').replace(/\s+/g, ' ').replace(/^[\s.,…]+|[\s.,…]+$/g, '')
const siteOf = (url: string) => new URL(url).hostname.replace(/^www\./, '').toLowerCase()

/** pages: araştırmacının bu işte gerçekten açtığı sayfalar (adres → metin). */
export function dossierProblems(d: NewsDossier, pages: ReadonlyMap<string, string>, now: number, maxAgeDays = 4): string[] {
  const out: string[] = []
  const src = new Map(d.kaynaklar.map((k) => [k.id, k]))
  const ids = new Set(d.iddialar.map((c) => c.id))
  if (src.size !== d.kaynaklar.length) out.push('Kaynak kimlikleri yineleniyor.')
  if (ids.size !== d.iddialar.length) out.push('İddia kimlikleri yineleniyor.')
  for (const k of d.kaynaklar) {
    if (!k.url.startsWith('https://')) out.push(`${k.id}: adres https olmalı.`)
    if (!pages.has(k.url)) out.push(`${k.id}: bu sayfayı open_url ile açmadın ya da açılmadı; açmadığın sayfa kaynak olamaz (${k.url}).`)
  }
  const textOf = (list: string[]) => list.map((id) => pages.get(src.get(id)?.url ?? '') ?? '').join('\n')
  const seenNumbers = (list: string[]) => new Set(numbers(`${textOf(list)} ${list.map((id) => src.get(id)?.tarih ?? '').join(' ')}`.replace(/-/g, ' ')))
  for (const c of d.iddialar) {
    const missing = c.kaynaklar.filter((k) => !src.has(k))
    if (missing.length) { out.push(`${c.id}: tanımsız kaynak ${missing.join(', ')}.`); continue }
    const rows = c.kaynaklar.map((k) => src.get(k)!)
    if (c.durum === 'TEYİTLİ' && !rows.some((r) => r.tur === 'birincil') && new Set(rows.map((r) => flat(r.koken))).size < 2) out.push(`${c.id}: TEYİTLİ için birincil kaynak ya da kökeni farklı iki kaynak gerekir.`)
    const known = seenNumbers(c.kaynaklar)
    for (const n of numbers(`${c.iddia} ${c.alinti?.ceviri ?? ''}`)) if (!small(n) && !known.has(n)) out.push(`${c.id}: ${n} sayısı gösterdiğin kaynakta geçmiyor. Kaynaktaki sayıyı aynen kullan, hesaplama ya da birim çevirme.`)
    if (c.alinti && !flat(textOf(c.kaynaklar)).includes(flat(c.alinti.asil))) out.push(`${c.id}: alıntının aslı kaynakta harfi harfine yok.`)
    if (c.alinti && c.alinti.asil.split(/\s+/).length > 40) out.push(`${c.id}: alıntı çok uzun (en çok 40 sözcük).`)
  }
  for (const [q, a] of Object.entries(d.besn1k)) {
    const bad = a.iddialar.filter((c) => !ids.has(c))
    if (bad.length) out.push(`5N1K ${q}: tanımsız iddia ${bad.join(', ')}.`)
    if (!a.iddialar.length && !/^BİLİNMİYOR/.test(a.cevap)) out.push(`5N1K ${q}: iddia göster ya da cevaba BİLİNMİYOR yaz.`)
  }
  for (const v of d.veri) {
    const known = seenNumbers([v.kaynak])
    if (!src.has(v.kaynak)) out.push(`Veri "${v.baslik}": tanımsız kaynak.`)
    else for (const r of v.satirlar) {
      const n = numbers(r.deger)
      if (!n.length || n.some((x) => !known.has(x))) out.push(`Veri "${v.baslik}": ${r.etiket} değeri (${r.deger}) kaynakta geçmiyor.`)
    }
  }
  if (!d.kaynaklar.some((k) => k.tur === 'birincil') && new Set(d.kaynaklar.flatMap((k) => { try { return [siteOf(k.url)] } catch { return [] } })).size < 2) out.push('Birincil kaynak ya da iki farklı siteden kaynak gerekli.')
  const dates = d.kaynaklar.map((k) => Date.parse(k.tarih)).filter(Number.isFinite)
  if (!dates.length) out.push('Kaynakların yayın tarihini yaz (YYYY-AA-GG); tarihi bilinmeyen olay haber yapılmaz.')
  else if (now - Math.max(...dates) > (maxAgeDays + 1) * 86_400_000) out.push('Olay eski: en yeni kaynak dört günden önce yayımlanmış. atla ile bitir.')
  return out
}

const cell = (s: string) => s.replace(/\s+/g, ' ').replaceAll('|', '\\|').trim() || '-'
export const bodyLines = (d: NewsDraft) => d.govde.map((b) => (b.tur === 'liste' ? b.maddeler.map((m) => `- ${m}`).join('\n') : b.tur === 'arabaslik' ? `### ${b.metin}` : b.metin))

/** news-editor skill'inin haber.md biçimi; news_check.py bunu denetler. */
export function haberMd(n: NewsDraft, d: NewsDossier, today: string): string {
  const src = new Map(d.kaynaklar.map((k) => [k.id, k]))
  const q = d.besn1k
  const line = (s: string) => s.replace(/\s+/g, ' ').trim()
  return [
    `# ${line(n.baslik)}`, '', `> ${line(n.spot)}`, '', '## Haber', '', bodyLines(n).join('\n\n'), '', '## 5N1K', '', '| Soru | Cevap | Dayanak |', '|---|---|---|',
    ...([['Kim', q.kim], ['Ne', q.ne], ['Nerede', q.nerede], ['Ne zaman', q.ne_zaman], ['Neden', q.neden], ['Nasıl', q.nasil]] as const).map(([k, a]) => `| ${k} | ${cell(a.cevap)} | ${a.iddialar.join(', ') || '-'} |`),
    '', '## İddia defteri', '', '| ID | İddia | Kaynak | Tür | Köken | Adres | Yayın | Erişim | Alıntı | Durum |', '|---|---|---|---|---|---|---|---|---|---|',
    ...d.iddialar.flatMap((c) => c.kaynaklar.map((k) => { const r = src.get(k)!; return `| ${c.id} | ${cell(c.iddia)} | ${cell(`${r.yayinci}: ${r.baslik}`)} | ${r.tur} | ${cell(r.koken)} | ${r.url} | ${r.tarih || '-'} | ${today} | ${cell(c.alinti?.ceviri ?? '')} | ${c.durum} |` })), '',
  ].join('\n')
}

const words = (s: string) => s.toLocaleLowerCase('tr').match(/[\p{L}\p{N}]+/gu) ?? []
/** Tırnak dışındaki metinde kaynakla aynen örtüşen sözcük dizileri. */
export function copied(article: string, sources: Iterable<string>, run = 8): string[] {
  const own = words(article.replace(/"[^"]*"|“[^”]*”|«[^»]*»/g, ' \u0001 '))
  const grams = new Set<string>()
  for (const t of sources) { const w = words(t); for (let i = 0; i + run <= w.length; i++) grams.add(w.slice(i, i + run).join(' ')) }
  const out: string[] = []
  for (let i = 0; i + run <= own.length; i++) {
    const g = own.slice(i, i + run).join(' ')
    if (grams.has(g)) { out.push(g); i += run - 1 }
  }
  return out
}

export const plainText = (n: NewsDraft) => [n.baslik, n.spot, ...n.govde.flatMap((b) => (b.tur === 'liste' ? b.maddeler : [b.metin]))].map(untag).join('\n')

/** Sitenin kendi sınırları (setustu-web src/lib/news/format.ts); taslak aşamasında da geçerlidir. */
export function draftProblems(n: NewsDraft, d: NewsDossier, pages: ReadonlyMap<string, string>): string[] {
  const out: string[] = []
  const title = untag(n.baslik).length
  const spot = untag(n.spot).length
  if (title < 15 || title > 90) out.push(`Başlık ${title} karakter; 15-90 olmalı.`)
  if (spot < 50 || spot > 280) out.push(`Spot ${spot} karakter; 50-280 olmalı.`)
  const count = words(n.govde.flatMap((b) => (b.tur === 'paragraf' ? [untag(b.metin)] : b.tur === 'liste' ? b.maddeler.map(untag) : [])).join(' ')).length
  if (count < 180 || count > 900) out.push(`Metin ${count} sözcük; 180-900 olmalı.`)
  if (n.govde[0]?.tur !== 'paragraf') out.push('Haber paragrafla başlamalı.')
  const text = plainText(n)
  if (/https?:\/\/|<\/?[a-z][^>]*>|\*\*|```/i.test(text)) out.push('Metinde adres, HTML ya da biçim işareti olmamalı; kaynaklar ayrıca listelenir.')
  if (/HUKUKİ İNCELEME|DOĞRULANAMADI|NOT_TESTED|BİLİNMİYOR/.test(text)) out.push('Metinde editör işareti kalmış.')
  const same = copied(text, d.kaynaklar.map((k) => pages.get(k.url) ?? ''))
  if (same.length) out.push(`Kaynakla aynı ifade: "${same.slice(0, 3).join('", "')}". Kendi cümlenle yeniden kur.`)
  return out
}

/** Görselden okunan satırlar veriyle birebir tutuyor mu. */
export function chartProblems(want: { etiket: string; deger: string }[], read: { etiket: string; deger: string }[]): string[] {
  const norm = (s: string) => s.toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}%$€]+/gu, '')
  const out = want.filter((w) => !read.some((r) => norm(r.etiket) === norm(w.etiket) && norm(r.deger) === norm(w.deger))).map((w) => `"${w.etiket}: ${w.deger}" grafikte doğru okunmuyor`)
  if (read.length !== want.length) out.push(`grafikte ${read.length} satır var, ${want.length} olmalı`)
  return out
}

const ATTRIBUTION = /göre(?!v)|anlat|rapor|değerlendir|düşün|açıkla|söyle|belirt|bildir|duyur|aktar|savun|kaydet|paylaş|yazdı|dedi/i
/**
 * news_check.py atfı her cümlede arar; bu "X'e göre" yığını üretir. Paragrafın önceki bir cümlesinde aynı kaynak
 * adıyla anıldıysa atıf paragrafın devamını taşır. Başlık, spot, ara başlık ve ilk anma için kural aynen geçerlidir.
 */
export function carriedAttribution(finding: string, n: NewsDraft, d: NewsDossier): boolean {
  const m = /^Haber: "(.+)": (C\d+) (?:TEK KAYNAK|ÇELİŞKİLİ); kaynağı cümlede/.exec(finding)
  const claim = m && d.iddialar.find((c) => c.id === m[2])
  if (!m || !claim || claim.durum === 'ÇELİŞKİLİ') return false
  const squeeze = (s: string) => untag(s).replace(/\s+/g, ' ')
  const start = squeeze(m[1]!.replace(/…$/, ''))
  const names = claim.kaynaklar.flatMap((k) => { const r = d.kaynaklar.find((x) => x.id === k); return r ? [r.koken, r.yayinci] : [] }).map((x) => x.split(/[\s,(]/)[0]!.toLocaleLowerCase('tr')).filter((x) => x.length > 2)
  return n.govde.some((b) => {
    if (b.tur !== 'paragraf') return false
    const text = squeeze(b.metin)
    const at = text.indexOf(start)
    // Cümlenin kendisi de sayılır: betik "X'in raporu şöyle anlatıyor" gibi atıfları tanımıyor.
    return at >= 0 && (text.slice(0, at) + text.slice(at).split(/(?<=[.!?])\s/)[0]).split(/(?<=[.!?])\s/).some((x) => ATTRIBUTION.test(x) && names.some((w) => x.toLocaleLowerCase('tr').includes(w)))
  })
}

/** Dil önerisi: aynı atıf kalıbı art arda gelince metin okunmaz olur. */
export function styleNotes(n: NewsDraft): string[] {
  const text = plainText(n)
  const count = text.match(/göre(?![\p{L}])/gu)?.length ?? 0
  const reported = text.match(/(?:bildirdi|açıkladı|belirtti|duyurdu|söyledi|yazdı|aktardı|kaydetti)(?=[.!?])/gu)?.length ?? 0
  return [
    ...(count > 4 ? [`"... göre" ${count} kez geçiyor. Kaynağı paragrafın ilk cümlesinde bir kez an, devamında doğrudan anlat; TEYİTLİ iddialarda hiç atıf kullanma.`] : []),
    ...(reported > 5 ? [`${reported} cümle "bildirdi / açıkladı / belirtti" gibi bir sözle bitiyor. Atfı paragrafın başında bir kez yap, ardından olayı doğrudan anlat; cümle kuruluşlarını ve uzunluklarını değiştir.`] : []),
    ...(/kaynaklarda|bilgi notu|iddia defteri/i.test(text) ? ['Okur masadaki notu bilmez: "kaynaklarda", "bilgi notu" deme; "şirket açıklamadı" gibi yaz.'] : []),
  ]
}

/** Grafik değeri Türkçe yazılır: "82.7%" → "%82,7", "1,234.5" → "1.234,5". Üç haneli tek ayraç (1.234) belirsizdir, dokunulmaz. */
export const trValue = (s: string) => s
  .replace(/\d+(?:[.,]\d+)*/g, (n) => /^\d{1,3}(?:,\d{3})+\.\d+$/.test(n) || /^\d{1,3}(?:,\d{3}){2,}$/.test(n) ? n.replace(/[.,]/g, (c) => (c === ',' ? '.' : ',')) : /^\d+\.\d{1,2}$/.test(n) ? n.replace('.', ',') : n)
  .replace(/(\d(?:[\d.,]*\d)?)\s?%/g, '%$1')

const valueOf = (s: string) => Number((/\d[\d.,]*/.exec(trValue(s))?.[0] ?? '').replace(/[.,]$/, '').replace(/\.(?=\d{3})/g, '').replace(',', '.'))
/** Çubuklar aynı yerden başlıyor ve boyları değerlerle orantılı mı. Ölçüyü denetçi verir, kararı kod verir. */
export function barProblems(data: readonly { etiket: string; deger: string }[], seen: readonly { etiket: string; bas?: number | undefined; son?: number | undefined }[]): string[] {
  const bars = data.map((r) => {
    const s = seen.find((x) => flat(x.etiket) === flat(r.etiket))
    return s?.bas === undefined || s.son === undefined ? null : { etiket: r.etiket, value: valueOf(r.deger), start: s.bas, length: s.son - s.bas }
  })
  if (bars.some((b) => !b || !(b.length > 0))) return ['çubuklar ölçülemedi']
  const all = bars as NonNullable<(typeof bars)[number]>[]
  const top = all.reduce((a, b) => (b.value > a.value ? b : a))
  const starts = all.map((b) => b.start)
  return [
    ...(Math.max(...starts) - Math.min(...starts) > 3 ? ['çubuklar aynı yerden başlamıyor'] : []),
    ...all.filter((b) => Math.abs(b.length / top.length - b.value / top.value) > 0.07).map((b) => `${b.etiket} çubuğunun boyu değeriyle orantılı değil`),
  ]
}
