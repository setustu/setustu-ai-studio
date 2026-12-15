# Tasarım Brief'i: Setüstü Studio uygulama arayüzü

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

Bekliyor. Bir sonraki adım: ürüne özgü 2–3 görsel yön alternatifi ve iş görünümünün tıklanabilir
prototipi.
