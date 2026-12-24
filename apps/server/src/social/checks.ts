// Sosyal medya gönderisinin kod kapıları: ajan ne derse desin bunlardan geçmeyen gönderi yayımlanmaz.
import type { SocialDraft, SocialImageCheck, SocialItem, SocialPlatform } from '@setustu/shared'

/** Gönderilerde fiyat ve para tutarı paylaşılmaz (kullanıcı kuralı, 23 Aralık 2026). */
const MONEY = /[₺€$£]|(?<!\p{L})(?:fiyat|ücret|indirim|lira|dolar|euro|avro|sterlin|pric(?:e|ing)|discount|dollar)\p{L}*|(?<!\p{L})(?:tl|usd|eur)(?!\p{L})/gu
/** İzni olmadan anılmayacak müşteri ve kişi adları. */
const NAMES = /talia|akarsu|esen\s*so[ğg]utma/u
const low = (s: string) => s.toLocaleLowerCase('tr').normalize('NFC')

/** Yazar neyi değiştireceğini bilsin diye takılan sözcükler de döner. */
// Türkçe küçültme İngilizce büyük harfte yanılır (PRICING), iki biçime de bakılır.
const money = (s: string) => [...new Set(`${low(s)} ${s.toLowerCase()}`.match(MONEY) ?? [])]
export const hasMoney = (s: string) => money(s).length > 0
/** brand: gönderi bu markanın kendi hesabındaysa kendi adı müşteri adı sayılmaz. */
export const hasName = (s: string, brand = '') => NAMES.test(low(brand).split(/\s+/).filter((w) => w.length > 2).reduce((t, w) => t.replaceAll(w, ''), low(s)))

/** Platformun metin sınırları. total: etiketlerle birlikte en çok karakter. */
export interface TextRule { min: number; total: number; tags: [number, number]; brief: string }
const LONG: TextRule = { min: 150, total: 1700, tags: [2, 5], brief: '60-130 sözcük, kısa paragraflar' }
export const TEXT_RULES: Record<SocialPlatform, TextRule> = {
  instagram: LONG, facebook: { ...LONG, tags: [1, 3] }, tiktok: LONG, youtube: LONG,
  linkedin: { min: 200, total: 1700, tags: [2, 4], brief: '80-160 sözcük, kısa paragraflar; iş yaşamındaki bir okura mesleki ama sıcak bir dille' },
  x: { min: 60, total: 280, tags: [1, 2], brief: 'etiketler dahil en çok 280 karakter; tek fikir, bir iki kısa cümle' },
}

const flat = (s: string) => low(s).replace(/[^\p{L}\p{N}]+/gu, '')
const words = (s: string) => new Set(low(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3).map((w) => w.slice(0, 5)))
/** Türkçe ekler yüzünden sözcüğün ilk beş harfi karşılaştırılır. */
export function similar(a: string, b: string): boolean {
  if (flat(a) === flat(b)) return true
  const [x, y] = [words(a), words(b)]
  const common = [...x].filter((w) => y.has(w)).length
  return common >= 2 && common / Math.min(x.size, y.size) >= 0.7
}

export const captionOf = (d: SocialDraft) => `${d.metin}\n\n${d.etiketler.join(' ')}`

export function draftProblems(d: SocialDraft, o: { source: string | null; items: readonly SocialItem[]; rule?: TextRule; brand?: string }): string[] {
  const all = `${d.baslik}\n${captionOf(d)}`
  const rule = o.rule ?? LONG
  const size = [...captionOf(d)].length
  const numbers = [...new Set(d.metin.match(/\d+(?:[.,]\d+)*/g) ?? [])]
  return [
    ...(hasMoney(all) ? [`Para çağrıştıran sözcük yazılamaz: ${money(all).map((w) => `"${w}"`).join(', ')}. Cümleyi bu sözcük olmadan kur ya da çıkar.`] : []),
    ...(d.metin.length < rule.min ? [`Metin çok kısa: en az ${rule.min} karakter.`] : []),
    ...(size > rule.total ? [`Etiketlerle birlikte ${size} karakter; en çok ${rule.total} olabilir.`] : []),
    ...(d.etiketler.length < rule.tags[0] || d.etiketler.length > rule.tags[1] ? [`${rule.tags[0]}-${rule.tags[1]} etiket yaz.`] : []),
    ...(hasName(all, o.brand) ? ['Müşteri ve kişi adı yazılamaz.'] : []),
    ...(/https?:|www\./i.test(all) ? ['Tıklanabilir adres yazma. Gerekirse "setustu.com" ya da "Bağlantı profilde" de.'] : []),
    ...(/[@]/.test(all) ? ['Hesap etiketleme.'] : []),
    ...(/[—–]/.test(all) ? ['Uzun tire kullanma.'] : []),
    ...(/\p{Extended_Pictographic}/u.test(all) ? ['Emoji kullanma.'] : []),
    ...(/\*\*|^#+ /m.test(d.metin) ? ['Markdown kullanma; gönderide düz metin görünür.'] : []),
    ...(d.metin.includes('#') ? ['Etiketleri metne değil etiketler alanına yaz.'] : []),
    ...(new Set(d.etiketler.map(low)).size !== d.etiketler.length ? ['Aynı etiket iki kez var.'] : []),
    ...(o.items.some((i) => flat(i.title) === flat(d.baslik)) ? ['Bu başlık daha önce kullanıldı.'] : []),
    ...(o.source === null
      ? (/%|(?<!\p{L})yüzde(?!\p{L})|araştırma(?:ya|lar)|istatisti/iu.test(all) ? ['Kaynaksız oran, istatistik ya da araştırma anma.'] : [])
      : numbers.filter((n) => !o.source!.includes(n)).map((n) => `${n} kaynakta geçmiyor.`)),
  ]
}

export function imageProblems(v: SocialImageCheck, title: string, emblem = true): string[] {
  return [
    // Yazı modelce çizilir: harf hatası ya da fazladan yazı tek tek değil, bütün olarak yakalanır.
    ...(flat(v.yazilar.join('')) !== flat(title) ? [`görselde yalnız "${title}" yazmalı, okunan: ${v.yazilar.join(' | ').slice(0, 200) || 'hiç yazı yok'}`] : []),
    ...(v.gercek_kisi ? ['gerçek bir kişiye benziyor'] : []), ...(v.baska_logo ? ['amblem dışında logo ya da marka var'] : []),
    ...(v.uygulama_ekrani ? ['uydurma uygulama ekranı var'] : []), ...(v.para ? ['para ya da fiyat çağrıştırıyor'] : []),
    ...(!emblem || v.amblem_gorunuyor ? [] : ['sol alttaki amblem okunmuyor; o köşeyi düz ve boş bırak']),
    ...(v.kusur.trim() ? [v.kusur.trim()] : []),
  ]
}

export interface Section { title: string; text: string }
/** Sitenin llms-full.txt dökümünden Türkçe bölümler. Müşteri projeleri ve para geçen satırlar ajana hiç gösterilmez. */
export function sections(full: string): Section[] {
  const tr = full.split(/^# .*English.*$/m)[0]!
  const clean = (s: string) => s.split('\n').filter((l) => !hasMoney(l) && !hasName(l)).join('\n').trim()
  return tr.split(/^## /m).slice(1).flatMap((part) => {
    const title = part.slice(0, part.indexOf('\n')).trim()
    if (hasName(title)) return []
    // Karakterlerin her biri ayrı bir gönderi konusudur.
    if (/karakter/i.test(title)) {
      return part.split(/^### /m).slice(1).map((p) => ({ title: `Karakter: ${p.slice(0, p.indexOf('\n')).trim()}`, text: clean(p) }))
    }
    return [{ title, text: clean(part) }]
  }).filter((s) => s.title && s.text.length > 200)
}
