// Prototipin oynattığı örnek iş. Ürün, metin ve tutarlar uydurmadır; arayüzde "Örnek veri" diye işaretlidir.

export type PlanStatus = 'pending' | 'in_progress' | 'completed'
export type Plan = { content: string; status: PlanStatus }[]
export type StepIcon = 'skill' | 'check' | 'upload' | 'info'
export type Tone = 'ok' | 'warn'

export type Step =
  | { k: 'user'; text: string }
  | { k: 'say'; text: string; cost: number }
  | { k: 'plan'; items: Plan }
  | { k: 'tool'; icon: StepIcon; title: string; detail?: string; tone?: Tone; cost?: number }
  | { k: 'file'; version: 1 | 2 }
  | { k: 'approval' }

export type FeedItem = Step & { id: number; decided?: 'approved' | 'rejected' }

const STEPS = ["Skill'i yükle", 'Listeleme taslağını yaz', 'Denetimden geçir', 'Pazaryerine yükle']
export const plan = (s: PlanStatus[]): Plan => STEPS.map((content, i) => ({ content, status: s[i] ?? 'pending' }))

export const SCRIPT: Step[] = [
  { k: 'user', text: 'Trendyol için lale desenli seramik kupa listelemesi hazırla. Fiyat 349 TL, 350 ml, bulaşık makinesinde yıkanabilir.' },
  { k: 'plan', items: plan(['in_progress']) },
  { k: 'tool', icon: 'skill', title: 'ecommerce-listing skill\'i yüklendi', detail: 'Pazaryeri ürün listeleme talimatı\nDenetim betiği: scripts/listing_check.py', cost: 0.002 },
  { k: 'plan', items: plan(['completed', 'in_progress']) },
  { k: 'say', text: 'Ürün bilgisinden başlık, özellikler ve açıklamayı çıkarıyorum. Malzeme bilgisi verilmedi; taslakta boş bırakıyorum.', cost: 0.006 },
  { k: 'file', version: 1 },
  { k: 'plan', items: plan(['completed', 'completed', 'in_progress']) },
  { k: 'tool', icon: 'check', title: 'listing_check: 2 uyarı', detail: 'başlık: 112 karakter, sınır 100\nmalzeme: zorunlu alan boş', tone: 'warn', cost: 0.001 },
  { k: 'say', text: 'Başlığı 100 karakterin altına indiriyorum ve malzemeyi "Seramik" olarak dolduruyorum. Malzeme bir varsayım; yayından önce kontrol edin.', cost: 0.005 },
  { k: 'file', version: 2 },
  { k: 'tool', icon: 'check', title: 'listing_check: denetim geçti', detail: '14 kural kontrol edildi, uyarı yok.', tone: 'ok', cost: 0.001 },
  { k: 'plan', items: plan(['completed', 'completed', 'completed', 'in_progress']) },
  { k: 'approval' },
]

export const LISTING = {
  1: {
    title: 'Lale Desenli El Yapımı Seramik Kupa 350 ml Bulaşık Makinesinde Yıkanabilir Hediyelik Kahve ve Çay Fincanı',
    material: '',
    check: { tone: 'warn' as const, text: '2 uyarı', detail: 'Başlık sınırı aşıyor, malzeme boş' },
  },
  2: {
    title: 'Lale Desenli Seramik Kupa 350 ml, Bulaşık Makinesinde Yıkanabilir',
    material: 'Seramik',
    check: { tone: 'ok' as const, text: 'Denetim geçti', detail: '14 kural, uyarı yok' },
  },
}

export const SKILLS = [
  { name: 'ecommerce-listing', desc: 'Pazaryeri ürün listelemesi' },
  { name: 'ad-copy', desc: 'Reklam metni varyantları' },
  { name: 'social-content', desc: 'Sosyal medya içeriği' },
  { name: 'logo-design', desc: 'Logo ve marka işareti' },
  { name: 'presentation-design', desc: 'Sunum ve pitch deck' },
  { name: 'executive-assistant', desc: 'Toplantı, gündem, tutanak' },
]

export const money = (n: number) => `$${n.toFixed(3).replace('.', ',')}`
