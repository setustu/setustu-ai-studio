// Haber akışı: ayarların istemciye giden hali ve ajanların teslim biçimleri.
import { z } from 'zod'

export const NewsCategory = z.enum(['modeller', 'sirketler', 'gundem', 'magazin'])
export type NewsCategory = z.infer<typeof NewsCategory>
export const NEWS_CATEGORY_LABEL: Record<NewsCategory, string> = { modeller: 'Modeller', sirketler: 'Şirketler', gundem: 'Gündem', magazin: 'Magazin' }

const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Saat SS:DD biçiminde olmalı')
/** Anahtar bu adrese gider: yalnız https; http yalnız bu makinedeki deneme sitesi için. */
const SiteUrl = z.string().trim().max(200).refine((v) => {
  try {
    const u = new URL(v)
    return (u.protocol === 'https:' || (u.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(u.hostname))) && !u.username && !u.password
  } catch { return false }
}, 'Site adresi https:// ile başlamalı').transform((v) => new URL(v).origin)

export const NewsRun = z.object({
  at: z.string(), jobId: z.string().nullable(), note: z.string().nullable(),
  /** Biten haber (yayımlanan ya da taslak) ve elenen aday sayısı. */
  done: z.number().int(), skipped: z.number().int(),
})
export type NewsRun = z.infer<typeof NewsRun>

export const NewsItem = z.object({
  at: z.string(), title: z.string(), category: NewsCategory, jobId: z.string(),
  /** Sitedeki adres; taslaksa null. */
  url: z.string().nullable(),
  /** Aynı olay yeniden yazılmasın diye kaynak anahtarları. */
  keys: z.array(z.string()),
})
export type NewsItem = z.infer<typeof NewsItem>

export const NewsState = z.object({
  enabled: z.boolean(), publish: z.boolean(), siteUrl: z.string(), hasKey: z.boolean(),
  times: z.array(z.string()),
  /** Günlük üst hedef ve en az sayı: yeterli haber yoksa gün ikisinin arasında kapanır. */
  daily: z.number().int(), min: z.number().int(), voice: z.string(),
  nextRunAt: z.string().nullable(), pausedReason: z.string().nullable(), running: z.string().nullable(),
  runs: z.array(NewsRun), items: z.array(NewsItem),
  sources: z.array(z.object({ name: z.string(), url: z.string(), error: z.string().nullable() })),
})
export type NewsState = z.infer<typeof NewsState>

export const NewsUpdate = z.object({
  enabled: z.boolean(), publish: z.boolean(), siteUrl: SiteUrl,
  /** Yalnız yazılır; boş metin anahtarı siler. */
  key: z.string().trim().max(200),
  times: z.array(Time).min(1).max(8).transform((t) => [...new Set(t)].sort()), daily: z.number().int().min(1).max(20), min: z.number().int().min(0).max(20),
  voice: z.string().trim().min(50).max(12_000),
}).partial().strict()
export type NewsUpdate = z.input<typeof NewsUpdate>

export const NewsRunRequest = z.object({ count: z.number().int().min(1).max(4).default(1) })

// ——— Ajanların teslim biçimleri ———
const s = (min: number, max: number) => z.string().trim().min(min).max(max)
const cid = z.string().regex(/^C\d+$/)
const kid = z.string().regex(/^K\d+$/)

export const NewsPicks = z.object({
  adaylar: z.array(z.object({ konu: s(5, 200), kategori: NewsCategory, kayitlar: z.array(z.number().int()).min(1).max(12), neden: s(3, 400) })).max(12),
})
export type NewsPick = z.infer<typeof NewsPicks>['adaylar'][number]

const Answer = z.object({ cevap: s(1, 500), iddialar: z.array(cid).max(8).default([]) })
export const NewsDossier = z.object({
  konu: s(5, 300), kategori: NewsCategory,
  besn1k: z.object({ kim: Answer, ne: Answer, nerede: Answer, ne_zaman: Answer, neden: Answer, nasil: Answer }),
  iddialar: z.array(z.object({
    id: cid, iddia: s(5, 500), durum: z.enum(['TEYİTLİ', 'TEK KAYNAK', 'ÇELİŞKİLİ']), kaynaklar: z.array(kid).min(1).max(6),
    /** asil: kaynaktaki sözler, harfi harfine. ceviri: haberde kullanılacak Türkçesi. */
    alinti: z.object({ kisi: s(2, 150), asil: s(3, 400), ceviri: s(3, 400) }).nullable().default(null),
  })).min(4).max(25),
  kaynaklar: z.array(z.object({
    id: kid, url: z.string().url().max(1000), baslik: s(3, 300), yayinci: s(2, 100), tur: z.enum(['birincil', 'ikincil']), koken: s(2, 150),
    tarih: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).default(''),
  })).min(1).max(8),
  /** Grafik çizilebilecek sayılar. */
  veri: z.array(z.object({ baslik: s(3, 150), kaynak: kid, satirlar: z.array(z.object({ etiket: s(1, 80), deger: s(1, 40) })).min(2).max(8) })).max(2).default([]),
  bilinmeyenler: z.array(s(3, 300)).max(8).default([]),
})
export type NewsDossier = z.infer<typeof NewsDossier>

export const NewsDraft = z.object({
  baslik: s(15, 130), spot: s(50, 340), etiketler: z.array(s(2, 40)).max(8).default([]),
  govde: z.array(z.discriminatedUnion('tur', [
    z.object({ tur: z.literal('paragraf'), metin: s(20, 3000) }),
    z.object({ tur: z.literal('arabaslik'), metin: s(3, 170) }),
    z.object({ tur: z.literal('liste'), maddeler: z.array(s(3, 600)).min(2).max(8) }),
  ])).min(3).max(30),
})
export type NewsDraft = z.infer<typeof NewsDraft>

export const NewsReview = z.object({
  karar: z.enum(['HAZIR', 'DUZELT', 'RED']), hassas: z.boolean(),
  /** agir: bilgi, atıf, kesinlik derecesi ya da anlam hatası; yayını durdurur. Ağır olmayan bulgu dil ve akıcılık önerisidir. */
  bulgular: z.array(z.object({ agir: z.boolean().default(true), yer: s(1, 300), sorun: s(3, 600), oneri: z.string().max(600).default('') })).max(20).default([]),
})
export type NewsReview = z.infer<typeof NewsReview>

/** Kapağın sahnesi (İngilizce); stil ve yasaklar koddan eklenir. */
export const NewsCover = z.object({ sahne: s(20, 1500) })

export const NewsArt = z.object({
  /** sonra: kaçıncı gövde bloğundan sonra gelir (1'den başlar). */
  gorseller: z.array(z.object({ dosya: s(5, 40), sonra: z.number().int().min(1), aciklama: s(5, 300), altyazi: z.string().trim().max(300).default('') })).max(4).default([]),
})
export type NewsArt = z.infer<typeof NewsArt>

export const NewsImageCheck = z.object({
  yazilar: z.array(z.string().max(300)).max(60), gercek_kisi: z.boolean(), logo_ya_da_marka: z.boolean(), gercek_fotograf_gibi_olay: z.boolean(),
  kusur: z.string().max(500), satirlar: z.array(z.object({
    etiket: z.string().max(120), deger: z.string().max(60),
    /** Çubuğun sol ve sağ ucu, görsel genişliğinin yüzdesi (0-100). */
    bas: z.number().min(0).max(100).optional(), son: z.number().min(0).max(100).optional(),
  })).max(20).default([]),
})
export type NewsImageCheck = z.infer<typeof NewsImageCheck>
export const NewsCoverCheck = NewsImageCheck.extend({ aciklama: s(10, 200), aciklama_en: s(10, 200) })

/** Bitmiş haberi görselleriyle birlikte gören son ajanın kararı. */
export const NewsApproval = z.object({ karar: z.enum(['YAYINLA', 'KAPAK', 'REDDET']), gerekce: s(10, 600) })
export type NewsApproval = z.infer<typeof NewsApproval>
