// Blog akışı: haftalık konu planı, ekrana giden durum ve ajanların teslim biçimleri.
import { z } from 'zod'

export const BlogArea = z.enum(['yapay-zeka', 'yazilim', 'tasarim', 'setustu'])
export type BlogArea = z.infer<typeof BlogArea>
export const BLOG_AREA_LABEL: Record<BlogArea, string> = { 'yapay-zeka': 'İşletmede yapay zekâ', yazilim: 'Yazılım ve ürün', tasarim: 'Tasarım ve marka', setustu: 'Setüstü’nün işleri' }

const s = (min: number, max: number) => z.string().trim().min(min).max(max)
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tarih YYYY-AA-GG biçiminde olmalı')

export const BlogTopic = z.object({
  id: z.string(), area: BlogArea, title: z.string(),
  /** Hedef arama: okurun arama motoruna yazdığı söz. */
  query: z.string(), why: z.string(),
  /** Yazılacağı gün; yedek konuda null. */
  date: z.string().nullable(),
  status: z.enum(['bekliyor', 'yaziliyor', 'bitti', 'elendi']), note: z.string().nullable(), jobId: z.string().nullable(),
})
export type BlogTopic = z.infer<typeof BlogTopic>

export const BlogPlan = z.object({
  /** Haftanın pazartesisi. */
  week: z.string(), topics: z.array(BlogTopic),
  mailedAt: z.string().nullable(), mailError: z.string().nullable(),
})
export type BlogPlan = z.infer<typeof BlogPlan>

export const BlogItem = z.object({ at: z.string(), title: z.string(), query: z.string(), area: BlogArea, jobId: z.string(), url: z.string().nullable(), urlEn: z.string().nullable() })
export type BlogItem = z.infer<typeof BlogItem>
export const BlogRun = z.object({ at: z.string(), kind: z.enum(['konu', 'makale']), jobId: z.string().nullable(), note: z.string().nullable() })
export type BlogRun = z.infer<typeof BlogRun>

export const BlogState = z.object({
  enabled: z.boolean(), publish: z.boolean(), days: z.array(z.number().int()), time: z.string(), planTime: z.string(), voice: z.string(),
  pausedReason: z.string().nullable(), running: z.string().nullable(), nextAt: z.string().nullable(),
  plan: BlogPlan.nullable(), items: z.array(BlogItem), runs: z.array(BlogRun), siteUrl: z.string(), hasKey: z.boolean(),
  /** Konu listesinin gideceği adres; boşsa yayın açılamaz. */
  mailTo: z.string(), mailReady: z.boolean(),
})
export type BlogState = z.infer<typeof BlogState>

const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Saat SS:DD biçiminde olmalı')
export const BlogUpdate = z.object({
  enabled: z.boolean(), publish: z.boolean(),
  /** 1 = pazartesi … 7 = pazar. Konular pazartesi sabahı belirlenir. */
  days: z.array(z.number().int().min(1).max(7)).min(1).max(7).transform((d) => [...new Set(d)].sort()),
  time: Time, planTime: Time, voice: s(50, 12_000), mailTo: z.union([z.literal(''), z.email('E-posta adresi geçersiz').max(200)]),
}).partial().strict()
export type BlogUpdate = z.input<typeof BlogUpdate>

export const BlogTopicInput = z.object({ area: BlogArea, title: s(5, 200), query: s(2, 120), date: Day.nullable() }).strict()
export type BlogTopicInput = z.infer<typeof BlogTopicInput>

// ——— Ajanların teslim biçimleri ———
const cid = z.string().regex(/^C\d+$/)
const kid = z.string().regex(/^K\d+$/)

export const BlogTopics = z.object({ konular: z.array(z.object({ alan: BlogArea, baslik: s(10, 120), sorgu: s(4, 80), neden: s(10, 350) })).min(1).max(10) })
export type BlogTopics = z.infer<typeof BlogTopics>

export const BlogDossier = z.object({
  /** Okurun yazıyı bitirdiğinde aklında kalacak tek cümle. */
  ana_fikir: s(10, 400),
  iskelet: z.array(z.object({ baslik: s(3, 120), gorev: s(5, 300) })).min(4).max(10),
  iddialar: z.array(z.object({ id: cid, iddia: s(5, 500), kaynaklar: z.array(kid).min(1).max(5) })).min(8).max(35),
  kaynaklar: z.array(z.object({ id: kid, url: z.string().url().max(1000), baslik: s(3, 300), yayinci: s(2, 100), tur: z.enum(['birincil', 'ikincil']) })).min(1).max(10),
})
export type BlogDossier = z.infer<typeof BlogDossier>

export const BlogBlock = z.discriminatedUnion('tur', [
  z.object({ tur: z.literal('paragraf'), metin: s(10, 3000) }),
  z.object({ tur: z.literal('arabaslik'), metin: s(3, 150) }),
  z.object({ tur: z.literal('liste'), maddeler: z.array(s(3, 600)).min(2).max(10) }),
])
export const BlogDraft = z.object({
  baslik: s(15, 100), adres: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'yalnız küçük harf, rakam ve tire').max(70), ozet: s(70, 200),
  etiketler: z.array(s(2, 40)).min(2).max(6), govde: z.array(BlogBlock).min(8).max(60),
})
export type BlogDraft = z.infer<typeof BlogDraft>

