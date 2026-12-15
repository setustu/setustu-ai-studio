# Tasarım Brief'i: Setüstü AI Studio uygulama arayüzü

> 2026-12-15 · Aşama: keşif tamam, yön bekliyor · İlgili: `docs/adr/0001-yol-b-mimari.md`

## 1. Hedef ve kabul kriterleri

**Hedef.** Setüstü skill'lerini ajanlarla ve birden çok modelle çalıştıran uygulamanın web,
masaüstü ve mobil arayüzü. Kullanıcının isteği: Claude Code ve ChatGPT gibi araçların güçlü
yanlarını göz önüne alarak UX açısından çok güçlü bir ürün.

Bu brief o araçların görünüşünü değil, işe yarayan **etkileşim desenlerini** alır. Logo, renk,
yazı tipi ve ekran düzeni kopyalanmaz.

**Kabul kriterleri**

1. Yeni kullanıcı ilk işini 60 saniye içinde başlatır; skill adı bilmesi gerekmez.
2. Uzun süren iş sırasında kullanıcı her an şunu görür: ajan ne yapıyor, ne kadar ilerledi,
   şimdiye kadar ne kadar tuttu, durdurabilir mi.
3. Onay gerektiren her adım; ne yapılacağı, nereye etki edeceği ve geri alınıp alınamayacağıyla
   birlikte tek ekranda görünür. Mobilde tek dokunuşla karar verilir.
4. Çıktı (listeleme, belge, SVG, sunum taslağı) sohbet akışının içinde kaybolmaz; yan panelde
   açılır, sürümlenir ve düzenlenir.
5. Klavyeyle tüm ana akışlar yapılabilir; WCAG 2.2 AA.
6. Türkçe önce; metin genişlemesine dayanıklı düzen.

## 2. Keşif (design-intelligence)

### Ürün tipi

**AI/ajan platformu** satırı (liste + detay + zaman çizelgesi; teknik ama sıcak ton; durum
renkleri belirgin; uzun işlerin ilerleme ve iptal durumu; maliyet görünürlüğü).

Değiştiriciler:
- **Mobil ağırlıklı kullanım (yalnız onay ve izleme için):** alt navigasyon, en az 44 px
  hedefler, yapışkan birincil eylem.
- **Teknik olmayan kullanıcı (pazarlama, satış, İK ekipleri):** açık etiketler, yalnız ikonlu
  buton yok, model ve token dili varsayılan olarak gizli.
- **Veri hassasiyeti yüksek:** müşteri verisi modele gider; projeye göre veri uyarısı, hassas
  alan maskeleme.

Matristeki satır "ajan yapılandırma ve izleme" için yazılmış; burada birincil kullanım
**sohbetle iş yaptırmak**. Önerilen yeni satır: *Sohbet öncelikli ajan çalışma alanı*
(sohbet + yan çıktı paneli + iş listesi; orta yoğunluk; durum değişiminde hareket).

### Kullanıcı görevleri (öncelik sırasıyla)

| # | Görev | Kim | Sıklık |
|---|---|---|---|
| 1 | Bir işi doğal dille anlatıp başlatmak ("Trendyol için kupa listelemesi hazırla") | Herkes | Günde çok kez |
| 2 | Çalışan işi izlemek, gerekirse yön vermek veya durdurmak | Herkes | Her işte |
| 3 | Onay bekleyen adıma karar vermek (masada veya telefonda) | Yönetici, iş sahibi | Günde birkaç kez |
| 4 | Çıktıyı incelemek, düzeltmek, dışa aktarmak, paylaşmak | Herkes | Her işte |
| 5 | Geçmiş bir işi bulup devam ettirmek veya yeniden kullanmak | Herkes | Haftada çok kez |
| 6 | Proje bağlamını (marka profili, talimat, dosyalar) bir kez kurmak | Ekip lideri | Proje başına bir |
| 7 | Harcamayı ve iş başına maliyeti görmek, bütçe koymak | Yönetici | Haftalık |

Kaynak: `KARAR-NOTU.md` ve ADR 0001. Gerçek kullanıcı araştırması yapılmadı; sıralama `ASSUMED`.

### Referans desenler: ne alınıyor, neden

| Desen | Görüldüğü yer | Studio'daki karşılığı | Hizmet ettiği görev |
|---|---|---|---|
| Her an erişilebilir yazma alanı; `/` komutları ve `@` anmaları | ChatGPT, Claude Code | `/` ile skill, `@` ile proje dosyası, bağlayıcı veya önceki iş | 1 |
| Sol kenarda konuşma ve proje listesi, arama | ChatGPT, Claude | İşler, projeler, onay kutusu (sayaçlı) | 5 |
| Çıktının sohbetin yanında açılan panelde durması, sürümlenmesi | Claude (artifact), ChatGPT (canvas) | **Çıktı paneli**: listeleme, belge, SVG, tablo; sürüm geçmişi ve düzenleme | 4 |
| Sabitlenmiş görev listesi; adımlar ilerledikçe işaretlenir | Claude Code | **Plan şeridi**: ajanın adımları; biten, süren, bekleyen | 2 |
| Araç çağrılarının katlanabilir satırlar olarak gösterilmesi | Claude Code | **Adım kartları**: "Skill yüklendi", "listing_check çalıştı: 2 uyarı"; ham çıktı tıklayınca | 2 |
| Onay istemi ve izin modları | Claude Code | **Onay kartı** (eylem, hedef, geri alınabilirlik, önizleme) ve proje başına izin modu: her şeyi sor / güvenli adımlar otomatik / yalnız plan | 3 |
| Çalışırken mesaj gönderip yön verme; durdurma | Claude Code | İş çalışırken yazma alanı açık kalır; `Esc` durdurur | 2 |
| Mesajı düzenleyip yeniden çalıştırma, dallanma | ChatGPT, Claude | "Buradan yeniden çalıştır", farklı katmanla yeniden dene | 4 |
| Arka planda iş ve bitince bildirim | Claude Code (arka plan görevleri), ChatGPT (görevler) | İş arka planda sürer; bitince ya da onay gerekince bildirim, mobilde push | 2, 3 |
| Proje talimatı ve hafıza | Claude Code (`CLAUDE.md`), ChatGPT ve Claude projeleri | **Proje bağlamı**: talimat, marka sesi, dosyalar, bağlayıcılar | 6 |
| Komut paleti ve kısayollar | Claude Code, masaüstü uygulamalar | `Cmd/Ctrl+K` palet; `Cmd/Ctrl+Enter` gönder | 1, 5 |

Studio'ya özgü, referanslarda olmayanlar:

- **Başlangıç kartları**: departmana göre gruplanmış hazır işler (Pazarlama, Satış, Tasarım,
  İK…). Her kart bir skill'e ve örnek göreve bağlı; skill adı bilmek gerekmez.
- **Denetim rozeti**: skill betiğinin sonucu çıktının üstünde görünür ("Denetim geçti",
  "2 uyarı"). Nesnel kapı kullanıcıya görünür olur.
- **Katman, model değil**: kullanıcı "Otomatik / Ekonomik / Dengeli / Güçlü" seçer. Model adı
  ayarlarda ve ayrıntı görünümünde durur. İşten önce maliyet tahmini, iş sırasında canlı sayaç.
- **Onay kutusu**: tüm projelerden bekleyen onaylar tek listede; mobilin ana ekranı.

### Bilgi mimarisi

| Ekran | Birincil eylem | Görev | Boş / yükleniyor / hata |
|---|---|---|---|
| **Ana sayfa / yeni iş** | Görevi yazıp başlat | 1 | Boş: başlangıç kartları. Hata: sunucuya ulaşılamıyor + tekrar dene |
| **İş görünümü** (sohbet + plan şeridi + çıktı paneli) | Yön ver / durdur / onayla | 2, 3, 4 | Yükleniyor: akış iskeleti. Hata: adım kartında neden ve "yeniden dene" |
| **Onay kutusu** | Onayla / reddet | 3 | Boş: "Bekleyen onay yok" |
| **İşler** (arama, filtre: proje, durum, skill) | Bir işi aç | 5 | Boş: ilk iş daveti |
| **Proje** (talimat, dosyalar, marka, bağlayıcılar, izin modu) | Bağlamı kaydet | 6 | Boş: kurulum adımları |
| **Skill kataloğu** | Bu skill ile iş başlat | 1 | Arama sonucu yok: yakın öneriler |
| **Kullanım** (iş başına maliyet, katman dağılımı, bütçe) | Bütçe koy | 7 | Veri yok: açıklama |
| **Ayarlar** (katman politikası, ekip, bildirim) | Kaydet | 6, 7 | Bölüm başına |

Navigasyon:
- **Web ve masaüstü:** sol kenar çubuğu (Yeni iş, Ara, Onaylar [sayaç], İşler, Projeler,
  Skill'ler, Kullanım). Daraltılabilir. İş görünümünde üç bölge: kenar çubuğu, akış, çıktı paneli.
  Dar ekranda çıktı paneli tam ekran sayfa olur.
- **Mobil:** alt sekmeler: Onaylar, İşler, Yeni, Ayarlar. Onaylar varsayılan sekme.

### İş görünümünün anatomisi

```
┌ kenar çubuğu ┐┌──────────── akış ─────────────┐┌──── çıktı paneli ────┐
│ + Yeni iş    ││ İş başlığı · proje · katman   ││ listing.json  v3 ▾  │
│ Ara          ││ [Plan şeridi: ✓ skill ✓ taslak││ [Denetim geçti]     │
│ Onaylar  (2) ││  ● denetim  ○ rapor]          ││                     │
│ İşler        ││                               ││  Başlık …           │
│  · Kupa list.││ Kullanıcı: görev metni        ││  Özellikler …       │
│  · Logo      ││ ▸ Skill yüklendi: ecommerce…  ││                     │
│ Projeler     ││ ▸ listing.json yazıldı        ││ [Düzenle] [İndir]   │
│ Skill'ler    ││ ▸ listing_check: 2 uyarı      ││ [Paylaş]            │
│ Kullanım     ││ ┌ Onay gerekiyor ───────────┐ ││                     │
│              ││ │ Trendyol'a yükle · geri   │ ││                     │
│              ││ │ alınamaz  [Onayla][Reddet]│ ││                     │
│              ││ └───────────────────────────┘ ││                     │
│              ││ ─────────────────────────────  ││                     │
│              ││ [ Yön ver veya soru sor…  ⏎ ] ││                     │
│              ││ Otomatik ▾ · 0,04 $ · Durdur  ││                     │
└──────────────┘└───────────────────────────────┘└─────────────────────┘
```

Bu yalnız bölge yerleşimidir; görsel yön sonraki aşamada seçilir.

### Kararlar

| Karar | Gerekçe | Kaynak |
|---|---|---|
| Sohbet öncelikli; form tabanlı sihirbaz değil | Görev 1: kullanıcı işi doğal dille anlatır, skill adı bilmez | Görev listesi, referans desenler |
| Çıktı ayrı panelde, sürümlü | Görev 4: çıktı sohbette kaybolur; düzeltmeler sürüm olarak izlenir | Kabul kriteri 4 |
| Araç adımları varsayılan olarak katlı | Teknik olmayan kullanıcı ayrıntıda boğulmaz, isteyen açar | Değiştirici: teknik olmayan kullanıcı |
| Onay kartı akışın içinde ve onay kutusunda | Masada akış içinde, telefonda kutudan; ikisi aynı kayda bağlı | ADR 0001 §8, görev 3 |
| Katman seçimi, model seçimi değil | Yönlendirme ilkesi: model adı yapılandırmada durur; kullanıcı maliyet ve kaliteyi düşünür | KARAR-NOTU yönlendirme ilkesi |
| Maliyet her işte görünür | Ürünün ana iddiası iş başına düşük maliyet | KARAR-NOTU, ürün tipi satırı |
| Mobil yalnız onay, izleme ve kısa iş başlatma | Uzun çıktı düzenleme telefonda verimsiz | ADR 0001 §1, `ASSUMED` |

### Kısıtlar

- **Arka uç:** şu an iş tek görevlik ve sohbet devam etmiyor. Sohbet öncelikli tasarım için iş
  bir **konuşma dizisi** olmalı: aynı işe yeni mesaj, çalışırken yön verme, durdurma. Sunucuya
  `POST /api/jobs/:id/messages` ve `POST /api/jobs/:id/stop` eklenmeli.
- **Plan şeridi:** ajanın plan araçları yok. `update_plan` benzeri bir araç eklenmeli; yoksa
  şerit araç adımlarından türetilir.
- **Çıktı paneli:** işin klasöründeki dosyaları listeleyen ve sürümleyen uç nokta gerekli.
- **Maliyet tahmini:** iş başlamadan tahmin için geçmiş işlerin skill ve katman ortalaması
  gerekir; ilk sürümde yalnız canlı sayaç.
- **Kimlik doğrulama yok:** ekip, paylaşım ve onaylayan kişi kaydı buna bağlı (ADR 0001 açık karar 2).
- **Erişilebilirlik:** canlı akış `aria-live="polite"`; onay kartı odağı çalmaz ama kenar
  çubuğu sayacı ekran okuyucuya duyurulur.

### Açık sorular

1. İlk kullanıcı kitlesi: Setüstü iç ekibi mi, ajanslar mı, KOBİ'ler mi? Mobilin ağırlığını ve
   teknik dilin ne kadar gizleneceğini değiştirir.
2. Varsayılan izin modu: "her şeyi sor" mu, "güvenli adımlar otomatik" mi?
3. Marka: Setüstü markası mı kullanılacak, ürüne ayrı bir kimlik mi verilecek?
   (`.setustu/BRAND.md` bu repoda yok.)

## 3. Yön (creative-direction)

> Durum: kullanıcı 2026-12-15'te üç yönlü ilk prototipi yeterince profesyonel bulmadı ve
> Tailwind CSS ile shadcn/ui istedi. Aşağıdaki tablo ilk turun kaydıdır; geçerli karar
> "İkinci tur" bölümündedir.

### Ürüne özgü gerçekler

1. 8 grupta 88 skill var; gruplar departmanlara denk düşüyor (pazarlama, satış, tasarım, İK…).
2. Skill'lerin çoğunda nesnel denetim betiği var (`listing_check`, `slot_finder` vb.); çıktı
   betikten geçer ya da uyarı alır.
3. Her işin maliyeti ağ geçidinden dolar olarak gelir; katman E/D/G ile seçilir.
4. Onay kapısı modelden bağımsızdır: para harcayan, gönderen, yayınlayan her adım insan onayı ister.
5. Çıktılar iş teslimleridir: ürün listelemesi, SVG logo, sunum taslağı, davet dosyası.
6. Türkçe önce; Türk pazar yerleri ve KVKK gibi yerel kurallarla çalışır.
7. Kullanıcıların çoğu teknik değil (`ASSUMED`, brief §2 açık soru 1).

### Yönler

| | A. İş defteri | B. Kontrol masası | C. Kanıt önce |
|---|---|---|---|
| Fikir cümlesi | Her işin maliyeti ve onayı kayıtlı (gerçek 3, 4) → iş, satır satır tutulan bir iş emri gibi okunur | Uzun işler, katmanlar ve onaylar (gerçek 3, 4) → işi izleyen ve yöneten bir kumanda yüzeyi | Her çıktı betikle denetlenir (gerçek 2, 5) → denetim sonucu ekranın kahramanı |
| Tipografi | Başlıklarda serif, gövdede sistem sans; maliyet ve sürümlerde eşit genişlikli rakam | Tek sans aile, küçük ölçek, sıkı satır; durumlar büyük harf değil renk ve ikonla | Sans; denetim sonucu ve çıktı başlığı büyük, akış küçük |
| Renk rolleri | Kâğıt zemin, koyu yeşil tek vurgu, uyarıda toprak turuncu | Koyu zemin, durum renkleri belirgin (çalışıyor, onay, hata, bitti) | Beyaz zemin, nötr gri; yeşil yalnız "denetim geçti", amber yalnız uyarı |
| Düzen ritmi | Akış ortada ve geniş; çıktı paneli belge gibi | Üç bölge eşit ağırlıkta; plan şeridi üstte sabit | Çıktı paneli geniş, akış dar sütun |
| Yoğunluk | Orta | Yüksek | Orta-düşük |
| Hareket | Ölçülü: yalnız yeni adım girişi | Ölçülü: durum değişimi, ilerleme | Ölçülü: denetim sonucu belirişi |
| Risk | Uzun işlerde ilerleme daha az göze çarpar | Teknik olmayan kullanıcıya ağır gelir | Denetim betiği olmayan skill'lerde kahraman alanı boş kalır |

**Rakip testi:** üç cümlede de "Setüstü AI Studio" yerine genel bir sohbet aracının adı konunca
cümle doğru olmuyor: onlarda iş başına maliyet kaydı, modelden bağımsız onay kapısı ve skill
denetim betiği yok. Geçti.

**Jenerik kalıp kontrolü:** degrade, cam panel, emoji ikon, uydurma metrik yok. Tek ikon seti
yerine prototipte metin ve basit işaretler kullanıldı; ürüne geçerken tek bir ikon setine
karar verilecek. Her bölgede aynı radius ve gölge yerine ton ayrımı kullanıldı.

**Marka uyumu:** marka profili yok (§2 açık soru 3). A, mevcut iskeletin token'larını
(`#f7f6f3` zemin, `#1f4d3a` vurgu) sürdürür; B ve C yeni renk önerisidir.

**İçerik ihtiyacı:** prototipteki ürün ("Lale desenli seramik kupa") ve tüm değerler uydurma
örnektir, ekranda öyle işaretlidir.

**Önerilen yön: A, C'nin denetim rozetiyle.** Kullanıcıların çoğu teknik değil (gerçek 7);
B'nin yoğunluğu onlara ağır gelir. A ürünün iki ayırt edici vaadini, maliyeti ve onayı, her
satırda görünür kılar. C'nin "denetim geçti / 2 uyarı" rozeti yöne bağlı değildir; A'da çıktı
panelinin başına konur.

### İkinci tur: shadcn/ui üzerinde tek yön

- **Yığın:** Tailwind CSS 4 (`@tailwindcss/turbopack`), shadcn/ui (new-york), lucide ikonları,
  Geist yazı tipi (`latin-ext`, Türkçe karakterler için).
- **Görsel dil:** nötr zemin, tek vurgu (koyu petrol yeşili, `--primary`); durum renkleri ayrı
  roller: `--info` çalışıyor, `--warning` onay ve uyarı, `--success` denetim geçti. Açık ve koyu tema.
- **Yerleşim:** shadcn `Sidebar` (simgeye daralır, mobilde çekmece), üst çubukta iz, durum
  rozeti ve canlı maliyet; ortada en çok 3xl genişlikte akış; sağda çıktı paneli (dar ekranda `Sheet`).
- **Akış:** kullanıcı mesajı balon, ajan metni düz; art arda araç adımları tek çerçevede satır
  satır, ayrıntı katlanır; onay kartı etki, denetim ve geri alma bilgisini gösterir.
- **Yazma alanı:** `/` skill menüsü, `@` anma, katman seçici, çalışırken Durdur (`Esc`).
- Prototip: `apps/web/app/prototip/` (`page.tsx`, `parts.tsx`, `scenario.ts`). Eski Faz 2 deneme
  sayfası `app/legacy.css` ile ayrıldı.
- Durum: `NEEDS_APPROVAL` (kullanıcı görsel onayı).

### Seçilen yön için uygulama notları (onaydan sonra)

- `design-system`: token'lar `--surface`, `--ink`, `--accent`, durum renkleri (çalışıyor,
  onay, uyarı, hata, bitti); radius dili; eşit genişlikli rakam sınıfı.
- Kritik bileşenler: yazma alanı (`/` ve `@` menüsü), plan şeridi, adım kartı (katlı/açık),
  onay kartı, çıktı paneli (sürüm seçici, denetim rozeti), maliyet sayacı, mobil onay kutusu.
- Hareket anları: yeni adım girişi, onay kartı belirişi, denetim sonucu.
  `prefers-reduced-motion` ile kapanır.
