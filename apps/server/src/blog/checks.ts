// Blog yazısının kod kapıları. Ajan ne derse desin bunlardan geçmeyen yazı yayımlanmaz.
import type { BlogDossier, BlogDraft, BlogTopics } from '@setustu/shared'
import { copied, numbers, small, untag } from '../news/checks.ts'
import { hasMoney, hasName, similar } from '../social/checks.ts'

const LINK = /\[([^\]\n]+)\]\(([^\s)]*)\)/g
const CITE = /\[\s*(C\d+(?:\s*,\s*C\d+)*)\s*\]/g
export const blockTexts = (b: BlogDraft['govde'][number]) => (b.tur === 'liste' ? b.maddeler : [b.metin])
export const linksOf = (d: BlogDraft) => d.govde.flatMap(blockTexts).flatMap((t) => [...t.matchAll(LINK)].map((m) => m[2]!))
const plain = (t: string) => untag(t).replace(LINK, '$1')
export const plainBlog = (d: BlogDraft) => [d.baslik, d.ozet, ...d.govde.flatMap(blockTexts)].map(plain).join('\n')
export const wordsOf = (d: BlogDraft) => d.govde.flatMap(blockTexts).map(plain).join(' ').split(/\s+/).filter(Boolean).length

export interface PageLink { title: string; url: string; about: string }
/** Sitenin llms.txt dökümünden bir dilin bağlantı verilebilecek sayfaları. Müşteri projeleri ajana gösterilmez. */
export function pagesOf(txt: string, lang: 'tr' | 'en', site: string): PageLink[] {
  const list = [...txt.matchAll(/^- \[([^\]]+)\]\((https?:\/\/[^\s)]+)\)(?:: (.*))?$/gm)].map((m) => ({ title: m[1]!, url: m[2]!, about: m[3] ?? '' }))
    .filter((p) => p.url.startsWith(`${site}/${lang}`) && !hasName(`${p.title} ${p.url} ${p.about}`))
  return [...list, { title: lang === 'tr' ? 'İletişim' : 'Contact', url: `${site}/${lang}/${lang === 'tr' ? 'iletisim' : 'contact'}`, about: '' }]
}

export function topicProblems(v: BlogTopics, o: { count: number; perArea: number; past: readonly string[] }): string[] {
  const k = v.konular
  const areas = k.slice(0, o.perArea).map((x) => x.alan)
  return [
    ...(k.length !== o.count ? [`Tam ${o.count} konu ver.`] : []),
    ...(new Set(areas).size < Math.min(4, areas.length) ? [o.perArea > 4 ? `İlk ${o.perArea} konu dört alanın hepsini kapsamalı.` : `İlk ${o.perArea} konu farklı alanlardan olmalı.`] : []),
    ...k.flatMap((x, i) => [
      ...k.slice(0, i).filter((y) => similar(y.baslik, x.baslik) || similar(y.sorgu, x.sorgu)).map((y) => `"${x.baslik}" ile "${y.baslik}" aynı aramaya sesleniyor; birini değiştir.`),
      ...o.past.filter((p) => similar(p, x.baslik) || similar(p, x.sorgu)).slice(0, 1).map((p) => `"${x.baslik}" daha önce yazılan "${p}" ile çakışıyor.`),
      ...(hasName(`${x.baslik} ${x.sorgu} ${x.neden}`) ? [`"${x.baslik}": müşteri ya da kişi adı geçemez.`] : []),
      ...(x.alan === 'setustu' && hasMoney(`${x.baslik} ${x.sorgu}`) ? [`"${x.baslik}": kendi işlerimizde fiyat konusu yok.`] : []),
      ...(x.sorgu.split(/\s+/).length < 2 ? [`"${x.sorgu}": tek sözcük fazla geniş; insanların yazacağı daha belirli bir arama seç.`] : []),
    ]),
  ]
}

const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } }
export function blogDossierProblems(d: BlogDossier, pages: ReadonlyMap<string, string>, o: { own: boolean; site: string }): string[] {
  const src = new Map(d.kaynaklar.map((k) => [k.id, k]))
  const out: string[] = []
  if (src.size !== d.kaynaklar.length) out.push('Kaynak kimlikleri yineleniyor.')
  if (new Set(d.iddialar.map((c) => c.id)).size !== d.iddialar.length) out.push('İddia kimlikleri yineleniyor.')
  for (const k of d.kaynaklar) {
    if (!k.url.startsWith('https://')) out.push(`${k.id}: adres https olmalı.`)
    if (!pages.has(k.url)) out.push(`${k.id}: bu sayfayı open_url ile açmadın; açmadığın sayfa kaynak olamaz (${k.url}).`)
    if ((host(k.url) === host(o.site)) !== o.own) out.push(o.own ? `${k.id}: Setüstü'nün işleri yalnız kendi sitemizden anlatılır.` : `${k.id}: kendi sitemiz bu yazıya kaynak olamaz; dış kaynak bul.`)
  }
  if (!o.own && new Set(d.kaynaklar.map((k) => host(k.url))).size < 2) out.push('En az iki farklı siteden kaynak gerekli.')
  for (const c of d.iddialar) {
    const missing = c.kaynaklar.filter((k) => !src.has(k))
    if (missing.length) { out.push(`${c.id}: tanımsız kaynak ${missing.join(', ')}.`); continue }
    const known = new Set(numbers(c.kaynaklar.map((k) => pages.get(src.get(k)!.url) ?? '').join('\n')))
    for (const n of numbers(c.iddia)) if (!small(n) && !known.has(n)) out.push(`${c.id}: ${n} sayısı gösterdiğin kaynakta geçmiyor.`)
  }
  return out
}

/** Yaşamadığımız deneyimi, olmayan müşteriyi ya da araştırmayı anlatan kalıplar. */
const CLAIMED = /müşteri(?:miz|lerimiz)(?!\p{L})|(?:deneyim|tecrübe|gözlem)(?:imiz|lerimiz)|(?:gördük|yaşadık|ölçtük|test ettik|yaptığımız (?:bir )?(?:proje|araştırma|test))|araştırmalar (?:gösteriyor|ortaya)|uzmanlar(?:a göre| belirt)|our (?:clients?|customers?|experience|research)|we(?:'ve| have) (?:seen|found|measured|tested)|studies show|experts (?:say|agree)/iu

const stems = (t: string) => t.toLocaleLowerCase('tr').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2).map((w) => w.slice(0, 4))
/** Hedef aramanın sözcüklerinden metinde geçenlerin oranı (Türkçe ekler için ilk dört harf). */
export function queryCover(query: string, text: string): number {
  const q = [...new Set(stems(query))]
  const t = new Set(stems(text))
  return q.length ? q.filter((w) => t.has(w)).length / q.length : 1
}

interface DraftRules { lang: 'tr' | 'en'; links: ReadonlySet<string>; own: boolean; min: number; max: number }
function common(d: BlogDraft, o: DraftRules): string[] {
  const all = plainBlog(d)
  const n = wordsOf(d)
  const title = untag(d.baslik).length
  const sum = untag(d.ozet).length
  const links = linksOf(d)
  const bad = links.filter((l) => !o.links.has(l))
  const heads = d.govde.filter((b) => b.tur === 'arabaslik')
  return [
    ...(title < 20 || title > 70 ? [`Başlık ${title} karakter; 20-70 olmalı (arama sonucunda kesilmesin).`] : []),
    ...(sum < 80 || sum > 165 ? [`Özet ${sum} karakter; 80-165 olmalı.`] : []),
    ...(n < o.min || n > o.max ? [`Metin ${n} sözcük; ${o.min}-${o.max} olmalı.`] : []),
    ...(d.govde[0]!.tur !== 'paragraf' ? ['Yazı paragrafla başlamalı.'] : []),
    ...(heads.length < 4 ? ['En az dört ara başlık gerekli.'] : []),
    ...(d.govde.some((b, i) => b.tur === 'arabaslik' && (d.govde[i + 1]?.tur ?? 'arabaslik') === 'arabaslik') ? ['Bir ara başlığın altı boş.'] : []),
    ...(bad.length ? [`Listede olmayan bağlantı: ${[...new Set(bad)].slice(0, 4).join(', ')}. Yalnız verilen sayfaları, adresini aynen yazarak kullan.`] : []),
    ...(new Set(links).size < 2 ? ['Konuyla ilgili en az iki farklı site sayfasına bağlantı ver.'] : []),
    ...(links.length > 8 ? ['Bağlantı çok fazla; en çok sekiz.'] : []),
    ...([d.baslik, d.ozet, ...heads.flatMap(blockTexts)].some((t) => /\]\(/.test(t)) ? ['Başlık, özet ve ara başlıkta bağlantı olmaz.'] : []),
    ...(/https?:\/\/|<\/?[a-z][^>]*>|\*\*|```|^#+ /im.test(all) ? ['Metinde çıplak adres, HTML ya da biçim işareti olmamalı.'] : []),
    ...(/[—–]/.test(all) ? ['Uzun tire kullanma.'] : []),
    ...(/\p{Extended_Pictographic}/u.test(all) ? ['Emoji kullanma.'] : []),
    ...(/BİLİNMİYOR|DOĞRULANAMADI|NOT_TESTED/.test(all) ? ['Metinde editör işareti kalmış.'] : []),
    ...(hasName(all) ? ['Müşteri ve kişi adı yazılamaz.'] : []),
    ...(o.own && hasMoney(all) ? ['Kendi işlerimizi anlatırken fiyat ve para konusu yazılmaz.'] : []),
    ...(CLAIMED.test(all) ? [`Dayanağı olmayan deneyim ya da araştırma sözü: "${CLAIMED.exec(all)![0]}". Çıkar ya da kaynağı adıyla an.`] : []),
  ]
}

export function blogDraftProblems(d: BlogDraft, o: DraftRules & { dossier: BlogDossier; query: string; pages: ReadonlyMap<string, string>; slugs: readonly string[] }): string[] {
  const claims = new Map(o.dossier.iddialar.map((c) => [c.id, c.iddia]))
  const cited = new Set<string>()
  const out = common(d, o)
  for (const t of [d.baslik, d.ozet, ...d.govde.flatMap(blockTexts)]) {
    const ids = [...t.matchAll(CITE)].flatMap((m) => m[1]!.split(/\s*,\s*/))
    ids.forEach((i) => cited.add(i))
    const unknown = ids.filter((i) => !claims.has(i))
    if (unknown.length) out.push(`Tanımsız iddia: ${unknown.join(', ')}.`)
    const known = new Set(numbers(ids.map((i) => claims.get(i) ?? '').join(' ')))
    for (const n of numbers(plain(t))) if (!small(n) && !known.has(n)) out.push(`"${plain(t).slice(0, 60)}…": ${n} sayısı işaret ettiğin iddialarda yok.`)
  }
  if (cited.size < 5) out.push(`Yalnız ${cited.size} iddiaya dayanıyor; olgu içeren cümlelere dayandığı iddiayı [C1] biçiminde yaz (en az beş).`)
  if (queryCover(o.query, d.baslik) < 0.6) out.push(`Başlık hedef aramayı karşılamıyor: "${o.query}". Sözcüklerini doğal biçimde başlığa yerleştir.`)
  if (queryCover(o.query, d.govde.slice(0, 2).flatMap(blockTexts).join(' ')) < 0.6) out.push(`İlk iki paragraf hedef aramaya cevap vermiyor: "${o.query}".`)
  if (o.slugs.includes(d.adres)) out.push('Bu adres daha önce kullanıldı.')
  const same = copied(plainBlog(d), o.dossier.kaynaklar.map((k) => o.pages.get(k.url) ?? ''))
  if (same.length) out.push(`Kaynakla aynı ifade: "${same.slice(0, 3).join('", "')}". Kendi cümlenle yeniden kur.`)
  return out
}

const sorted = (d: string[]) => d.flatMap((t) => numbers(plain(t))).filter((n) => !small(n)).sort().join(' ')
/** İngilizce sürüm aynı yazıdır: aynı kuruluş, aynı sayılar, kendi dilindeki sayfalara bağlantı. */
export function englishProblems(en: BlogDraft, tr: BlogDraft, o: DraftRules): string[] {
  const out = common(en, o)
  if (en.govde.map((b) => b.tur).join() !== tr.govde.map((b) => b.tur).join()) return [...out, `Bölümlerin sırası ve türü Türkçesiyle aynı olmalı (${tr.govde.length} blok).`]
  en.govde.forEach((b, i) => {
    const [x, y] = [sorted(blockTexts(b)), sorted(blockTexts(tr.govde[i]!))]
    if (x !== y) out.push(`${i + 1}. blokta sayılar Türkçesiyle tutmuyor (${y || 'yok'} olmalı, ${x || 'yok'} yazılmış).`)
    if (b.tur === 'liste' && b.maddeler.length !== blockTexts(tr.govde[i]!).length) out.push(`${i + 1}. bloktaki listenin madde sayısı farklı.`)
  })
  const text = plainBlog(en).replaceAll('Setüstü', '').replaceAll('SetüstüCMS', '')
  if (/[ğışİĞŞ]/.test(text)) out.push('İngilizce metinde Türkçe sözcük kalmış.')
  return out
}

export const blogMd = (d: BlogDraft) => [`# ${untag(d.baslik)}`, `> ${untag(d.ozet)}`, ...d.govde.map((b) => (b.tur === 'liste' ? b.maddeler.map((m) => `- ${untag(m)}`).join('\n') : b.tur === 'arabaslik' ? `## ${untag(b.metin)}` : untag(b.metin)))].join('\n\n')
