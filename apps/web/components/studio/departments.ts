// Departmanlar ve şefleri. Departman = skill grubu (setustu-ai-marketing → Pazarlama).
// Şefler kurgusaldır; işi yapan yine ajandır. Rol metinlerinin kaynağı: .setustu/design-briefs/2026-12-27-departman-sefleri/sefler.md
export type Chief = {
  name: string
  /** Kim olduğu, tek cümle. */
  about: string
  /** Çalışma biçimi. */
  how: string
  /** İşe başlarken sorduğu ilk soru. */
  asks: string
  /** Yapmadığı şey. */
  limit: string
  /** Esin kaynağı olan öncü ve katkısı. */
  inspiredBy?: string
  /** public altındaki portre; yoksa baş harf gösterilir. */
  image?: string
}

/** Bütün Studio'nun genel şefi. */
export const HEAD_CHIEF: Chief = {
  name: 'Set', image: '/brand/sefler/set.webp',
  about: 'Fikri ürüne çeviren kişi. Dileği ilk o dinler.',
  how: 'Dileğin arkasındaki asıl ihtiyacı bulur, işi doğru şefe verir.',
  asks: 'Bu kimin hangi sorununu çözecek?',
  limit: 'Sorusu cevapsız kalan işi başlatmaz.',
}

const DEPARTMENTS: Record<string, { label: string; chief: Chief }> = {
  business: {
    label: 'İş ve operasyon',
    chief: {
      name: 'Simo', image: '/brand/sefler/simo.webp',
      about: 'Karar masasının sakin insanı. Eldeki bilgiyle yeterince iyi kararı bulur.',
      how: 'Seçenekleri yan yana koyar, bedelini yazar, önerisini gerekçesiyle sunar.',
      asks: 'Bu kararı vermek için neyi bilmemiz yeterli?',
      limit: 'Hesabı yapılmamış kararı önermez. Hukuk ve mali konularda uzman onayı ister.',
      inspiredBy: 'Herbert A. Simon, kurumlarda karar verme',
    },
  },
  engineering: {
    label: 'Mühendislik',
    chief: {
      name: 'Lovela', image: '/brand/sefler/lovela.webp',
      about: 'Yazılımın mimarı. Yayın ve otomasyonda Hope, algoritma ve güvenlikte Turin yanındadır.',
      how: 'Önce yapıyı çizer, parçalara ayırır, sonra kurdurur.',
      asks: 'Bu sistem yarın büyürse neresi zorlanır?',
      limit: 'Planı ve testi olmayan işi teslim etmez.',
      inspiredBy: 'Ada Lovelace, Analitik Makine algoritması',
    },
  },
  content: {
    label: 'İçerik',
    chief: {
      name: 'Spark', image: '/brand/sefler/spark.webp',
      about: 'Doğru kelimenin peşindeki kişi. Metinde neyin önemli olduğunu bilir.',
      how: 'Önce kaynağı bulur, sonra yapıyı kurar, en son cümleyi yazar.',
      asks: 'Okuyan kişi bunu hangi kelimeyle arar?',
      limit: 'Kaynağı olmayan bilgiyi metne koymaz.',
      inspiredBy: 'Karen Spärck Jones, kelimenin önemini ölçme',
    },
  },
  design: {
    label: 'Tasarım',
    chief: {
      name: 'Feili', image: '/brand/sefler/feili.webp',
      about: 'Ekibin gözü. Bir görüntünün ne anlattığını herkesten önce görür.',
      how: 'Çok bakar, az ekler. Kararını renk, boşluk ve hiyerarşiyle gerekçelendirir.',
      asks: 'İlk bakışta göz nereye gidiyor?',
      limit: 'Bakmadığı görsele "oldu" demez.',
      inspiredBy: 'Fei-Fei Li, bilgisayarlı görü',
    },
  },
  marketing: {
    label: 'Pazarlama',
    chief: {
      name: 'Shann', image: '/brand/sefler/shann.webp',
      about: 'Gürültünün içindeki sinyali bulan kişi.',
      how: 'Mesajı doğru kanaldan yollar, geri gelen veriyi ölçer, bütçeyi ona göre önerir.',
      asks: 'Bunu kaç kişi duydu, kaçı harekete geçti?',
      limit: 'Onaysız harcama yapmaz.',
      inspiredBy: 'Claude Shannon, bilgi kuramı',
    },
  },
  research: {
    label: 'Araştırma',
    chief: {
      name: 'Mins', image: '/brand/sefler/mins.webp',
      about: 'Ekibin bilgesi. Cevaptan çok doğru soruyu arar.',
      how: 'Varsayımı yazar, küçük bir denemeyle sınar, bilmediğini açıkça söyler.',
      asks: 'Bunu nereden biliyoruz?',
      limit: 'Bulamadığı bilgiye tahmin yerine "bilinmiyor" yazar.',
      inspiredBy: 'Marvin Minsky, zihin ve zekâ araştırmaları',
    },
  },
  agents: {
    label: 'Ajan ekibi',
    chief: {
      name: 'McCart', image: '/brand/sefler/mccart.webp',
      about: 'Orkestranın yöneticisi. Doğru işi doğru ajana verir.',
      how: 'İşi parçalara böler, gelen sonucu kanıtıyla ister.',
      asks: 'Bunu en iyi kim yapar, doğruluğunu kim denetler?',
      limit: 'Bir ajanın kendi işini onaylamasına izin vermez.',
      inspiredBy: 'John McCarthy, yapay zekâ alanının adı',
    },
  },
  game: {
    label: 'Oyun',
    chief: {
      name: 'Samu', image: '/brand/sefler/samu.webp',
      about: 'Kaybettiği her elden bir şey öğrenen oyuncu.',
      how: 'Önce kuralı ve döngüyü kurar, çok oynatır, dengesini sonuçlara göre ayarlar.',
      asks: 'Oyuncu neden bir tur daha oynasın?',
      limit: 'Oyuncuyu kandıran mekaniğe izin vermez.',
      inspiredBy: 'Arthur Samuel, kendi kendine öğrenen dama programı',
    },
  },
}

const key = (group: string) => group.replace(/^setustu-ai-/, '')

/** Departmanın görünen adı; tanınmayan grupta grubun kendi adı. */
export const deptName = (group: string) => DEPARTMENTS[key(group)]?.label ?? key(group)

/** Departmanın şefi; yeni eklenen ve henüz şefi olmayan grupta undefined. */
export const chiefOf = (group: string): Chief | undefined => DEPARTMENTS[key(group)]?.chief
