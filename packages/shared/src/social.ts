// Sosyal medya akışı: ayarların istemciye giden hali ve ajanların teslim biçimleri.
import { z } from 'zod'

/** Günün üç gönderisi, sırasıyla: işe yarar bilgi, Setüstü tanıtımı, yayımlanan haberin özeti. */
export const SocialKind = z.enum(['bilgi', 'tanitim', 'haber'])
export type SocialKind = z.infer<typeof SocialKind>
export const SOCIAL_KIND_LABEL: Record<SocialKind, string> = { bilgi: 'İşe yarar bilgi', tanitim: 'Setüstü tanıtımı', haber: 'Haber özeti' }

export const SocialPlatform = z.enum(['instagram', 'facebook', 'x', 'youtube', 'tiktok', 'linkedin'])
export type SocialPlatform = z.infer<typeof SocialPlatform>
export const SOCIAL_PLATFORM_LABEL: Record<SocialPlatform, string> = { instagram: 'Instagram', facebook: 'Facebook', x: 'X', youtube: 'YouTube', tiktok: 'TikTok', linkedin: 'LinkedIn' }
/** Hesabı kaydedilir ama gönderi hazırlanmaz: Studio'nun sosyal medya akışı henüz video üretmiyor. */
export const VIDEO_PLATFORMS: readonly SocialPlatform[] = ['youtube', 'tiktok']

/** Gönderi hesaba nasıl çıkar. otomatik: platform bağlantısıyla Studio yayımlar; öbürlerinde Studio taslağı hazırlar. */
export const SocialMethod = z.enum(['otomatik', 'chrome', 'elle'])
export type SocialMethod = z.infer<typeof SocialMethod>
export const SOCIAL_METHOD_LABEL: Record<SocialMethod, string> = { otomatik: 'Otomatik', chrome: "Chrome'dan", elle: 'Elle' }

export const SocialItem = z.object({
  at: z.string(), kind: SocialKind, title: z.string(), topic: z.string(), jobId: z.string(),
  /** Hangi hesap için hazırlandı. */
  accountId: z.string().nullable().default(null),
  /** Haber gönderisinde sitedeki adres: aynı haber iki kez paylaşılmasın. */
  source: z.string().nullable(),
  /** Yayımlandığı yerler; boşsa taslaktır. Adres okunamadıysa null. */
  posts: z.array(z.object({ platform: SocialPlatform, url: z.string().nullable() })),
})
export type SocialItem = z.infer<typeof SocialItem>

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Geçersiz saat')
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
/** Hazırlama saatleri aralığa eşit dağılır; son saat, paylaşmaya da vakit kalsın diye bitişten en az bir saat öncedir. Aralık darsa boş döner. */
export function socialTimes(perDay: number, from: string, to: string): string[] {
  const [start, room] = [minutes(from), minutes(to) - minutes(from) - 60]
  if (room < (perDay - 1) * 60) return []
  return Array.from({ length: perDay }, (_, i) => {
    const m = start + (perDay === 1 ? 0 : Math.floor((room * i) / (perDay - 1) / 5) * 5)
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
  })
}

const accountFields = {
  platform: SocialPlatform,
  /** Platformdaki kullanıcı ya da sayfa adı, @ olmadan. */
  handle: z.string().trim().transform((h) => h.replace(/^@/, '')).pipe(z.string().min(1, 'Hesap adını yazın').max(100)),
  url: z.union([z.literal(''), z.url({ protocol: /^https$/, error: 'Bağlantı https:// ile başlamalı' }).max(300)]),
  /** null: Setüstü'nün kendi hesabı; site içeriği, haberler ve amblem kullanılır. */
  brand: z.object({ name: z.string().trim().min(1, 'Marka adını yazın').max(80), about: z.string().trim().min(40, 'Markayı en az birkaç cümleyle anlatın').max(4000) }).nullable(),
  language: z.enum(['tr', 'en']),
  perDay: z.number().int().min(1).max(5),
  from: clock, to: clock,
  method: SocialMethod,
  /** Konu seçen ve yazan ajanların her gönderide okuduğu not. */
  guidance: z.string().trim().max(4000),
}
export const SocialAccountInput = z.object(accountFields).strict()
  .refine((a) => socialTimes(a.perDay, a.from, a.to).length > 0, 'Bu saat aralığı seçilen gönderi sayısına yetmiyor.')
export type SocialAccountInput = z.infer<typeof SocialAccountInput>

/** Sunucuda saklanan hesap. */
export const SocialAccountRecord = z.object({ id: z.string(), ...accountFields })
export type SocialAccountRecord = z.infer<typeof SocialAccountRecord>

export const SocialAccount = SocialAccountRecord.extend({
  /** Zamanı gelince gönderi hazırlanıyor mu. */
  active: z.boolean(),
  /** Studio durdurduysa nedeni. */
  pausedReason: z.string().nullable(),
  nextRunAt: z.string().nullable(),
  /** Bu platforma Studio'dan doğrudan bağlanılabiliyor mu. */
  connectable: z.boolean(),
  /** Platform bağlantısındaki hesap adı; bağlı değilse null. */
  connected: z.string().nullable(),
  /** Anahtarın bitişi; ilk yenilemeye kadar bilinmez. */
  expiresAt: z.string().nullable(),
  /** Son bağlantı sorunu. */
  problem: z.string().nullable(),
})
export type SocialAccount = z.infer<typeof SocialAccount>

export const SocialState = z.object({ accounts: z.array(SocialAccount), items: z.array(SocialItem) })
export type SocialState = z.infer<typeof SocialState>

export const SocialAccountUpdate = z.union([
  z.object({ active: z.boolean() }).strict(),
  /** Yalnız yazılır; boş metin bağlantıyı siler. */
  z.object({ token: z.string().trim().max(1000) }).strict(),
  SocialAccountInput,
])
export type SocialAccountUpdate = z.input<typeof SocialAccountUpdate>

// ——— Ajanların teslim biçimleri ———
const s = (min: number, max: number) => z.string().trim().min(min).max(max)

export const SocialIdeas = z.object({
  adaylar: z.array(z.object({
    konu: s(5, 120), aci: s(10, 400),
    /** Listedeki bölüm ya da haber numarası; bilgi gönderisinde 0. */
    kaynak: z.number().int().min(0),
  })).min(1).max(4),
})
export type SocialIdea = z.infer<typeof SocialIdeas>['adaylar'][number]

export const SocialDraft = z.object({
  /** Görselin üstünde yazan kısa başlık. */
  baslik: s(8, 48),
  /** Uzunluk platforma göre ayrıca denetlenir. */
  metin: s(40, 1500),
  etiketler: z.array(z.string().trim().regex(/^#[\p{L}\p{N}_]{2,30}$/u, 'Etiket # ile başlar; harf, rakam ve alt çizgiden oluşur')).min(1).max(5),
  /** İngilizce sahne tarifi. */
  sahne: s(20, 900),
})
export type SocialDraft = z.infer<typeof SocialDraft>

export const SocialReview = z.object({
  karar: z.enum(['HAZIR', 'DUZELT', 'RED']),
  /** onemli: yanlış, yanıltıcı ya da yasak içerik. Yalnız dil önerisi olan bulgu gönderiyi tek başına düşürmez. */
  bulgular: z.array(z.object({ onemli: z.boolean(), yer: s(1, 200), sorun: s(3, 1000), oneri: z.string().max(1000).default('') })).max(12).default([]),
})
export type SocialReview = z.infer<typeof SocialReview>

export const SocialScene = z.object({ tamam: z.literal(true) })

export const SocialImageCheck = z.object({
  yazilar: z.array(z.string().max(200)).max(40),
  gercek_kisi: z.boolean(), baska_logo: z.boolean(), uygulama_ekrani: z.boolean(), para: z.boolean(), gercek_fotograf_gibi: z.boolean(),
  amblem_gorunuyor: z.boolean(),
  kusur: z.string().max(500), aciklama: s(20, 400),
})
export type SocialImageCheck = z.infer<typeof SocialImageCheck>

export const SocialApproval = z.object({ karar: z.enum(['YAYINLA', 'REDDET']), gerekce: s(10, 600) })
export type SocialApproval = z.infer<typeof SocialApproval>
