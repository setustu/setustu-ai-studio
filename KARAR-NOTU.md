# Setüstü AI Studio: karar notu ve yol haritası

> 2026-12-15 · Durum: taslak, karar verildi

## Karar

1. **Hedef (Yol B):** Setüstü'nün kendi arayüzü ve kendi ürünü. 85 skill'i ve ajanları birden
   fazla model sağlayıcısıyla çalıştıran, onay kapılarını ve kanıt kurallarını ürünün içinde
   uygulayan bir çalışma ortamı.
2. **Ara adım (Yol A):** Hazır, çok modelli bir ajan arayüzüyle pilot. Amaç ürünü beklemeden
   skill'leri kullanmak ve Yol B'nin en değerli verisini toplamak: hangi iş hangi modelde, hangi
   maliyetle, hangi kalitede çıkıyor.

3. **Platformlar [ZORUNLU]:** Yol B web, masaüstü (macOS, Windows) ve cep telefonunda (iOS,
   Android) çalışır.

Yol A'nın çıktısı atılmaz. Pilotta ölçülen model-skill tablosu, Yol B'deki model
yönlendiricisinin ilk yapılandırması olur.

## Model yönlendirme ilkesi

Hedef "en ucuz model" değil, **başarılı görev başına en düşük maliyet**. Ucuz bir model işi iki
denemede ve bir düzeltmeyle bitiriyorsa, pahalı modelin tek denemesinden daha pahalı olabilir.

### Üç katman

| Katman | Model sınıfı (örnek) | Kullanım |
|---|---|---|
| E (ekonomik) | Claude Haiku 5.5 sınıfı küçük modeller | Sınıflandırma, yönlendirme, özet, biçimlendirme, betik çıktısını yorumlama |
| D (dengeli) | Claude Sonnet 5.5 sınıfı | Skill işlerinin çoğu: içerik, pazarlama, tasarım promptları, rutin kod |
| G (güçlü) | Claude Opus 5.5, Fable 5.2 sınıfı | Mimari, güvenlik denetimi, strateji ve karar notu, `decision-audit`, uzun çok adımlı işler |

Claude fiyatları (2026-11 itibarıyla, milyon token başına giriş/çıkış): Haiku 5.5 0,10/0,50 $,
Sonnet 5.5 2/10 $, Opus 5.5 4/20 $, Fable 5.2 8/40 $. Diğer sağlayıcıların (OpenAI, Google,
açık modeller) güncel fiyat ve kaliteleri pilotta aynı görevlerle ölçülüp tabloya eklenecek;
burada tahmin yazılmadı.

### Yönlendirme kuralları

1. **Önce bedava yol.** Görev → skill seçimi `skill-catalog.sh route` ile yapılır; model
   çağrısı yok. Yalnızca belirsiz görevde E katmanı sorulur.
2. **Varsayılan katman skill'e göre.** Her skill'in katalog satırına bir varsayılan katman
   eklenir (ör. `listing_check` yorumu E, `architecture-review` G).
3. **Nesnel kapı ile yükseltme.** Skill betikleri (`skill-lint`, `deck_check`, `listing_check`,
   `print_calc`, testler) çıktıyı denetler. Kapıdan geçemeyen çıktı önce aynı katmanda hata
   mesajıyla bir kez düzeltilir, yine geçemezse bir üst katmana çıkar.
4. **Model değiştirmeden önce efor.** Aynı modelde düşük/orta efor çoğu işte yeterli; model
   değişikliği ikinci koldur.
5. **Önbellek ve toplu iş.** Anayasa ve `SKILL.md` gibi sabit metinler istem önbelleğine girer;
   acil olmayan işler toplu işleme (batch) gider.
6. **Bütçe tavanı.** Görev, kullanıcı ve gün başına tavan; tavana yaklaşınca kullanıcıya sorulur.
7. **Onay kapısı modelden bağımsızdır.** Para harcayan, yayınlayan, gönderen her adım hangi
   model çalışırsa çalışsın `NEEDS_APPROVAL` olarak durur.

### Kalite nasıl ölçülür

- Her skill için 5–10 gerçek görevlik bir değerlendirme seti ve puanlama ölçütü. Mevcut
  `evals/triggers.tsv` yalnızca tetiklenmeyi ölçüyor; çıktı kalitesi için yeni set gerekir.
- Aynı görev farklı modellerde çalıştırılır; çıktılar model adı gizlenerek puanlanır (model
  hakem + insan örneklemi).
- Kayıt: skill, model, efor, token, maliyet, deneme sayısı, kapı sonucu, puan.

## Yol haritası

Süreler tahmindir; Faz 0 sonunda güncellenir.

| Faz | Süre | Ne yapılır | Çıktı |
|---|---|---|---|
| 0. Teknoloji keşfi | 1 hafta | Çok modelli ajan arayüzleri (OpenCode, Goose, LibreChat, Open WebUI gibi) ve model ağ geçitleri (LiteLLM, OpenRouter gibi) skill desteği, model başına yönlendirme, MCP, maliyet kaydı açısından denenir | `tech-spike` karar notu, seçilen araç |
| 1. Yol A pilotu | 2–3 hafta | Skill'ler bağlanır, yönlendirme kuralları uygulanır, 10–15 temsili skill için değerlendirme seti çalıştırılır | Model-skill maliyet ve kalite tablosu, yönlendirme yapılandırması |
| 2. Yol B mimarisi | 1–2 hafta | Pilot verisiyle mimari, veri modeli, güvenlik ve KVKK tasarımı; istemci kod paylaşımı seçimi | Mimari belge, MVP kapsamı |
| 3. Yol B MVP | 6–10 hafta | Çekirdek bileşenler; önce web, ardından masaüstü sarmalayıcı ve mobil onay/izleme uygulaması; iç kullanım | Çalışan ürün, iç ekip üç platformda kullanıyor |
| 4. Ürünleşme | sonra | Çoklu müşteri, faturalama, pazarlama | Satılabilir ürün |

### Platformlar: web, masaüstü, mobil

Ağır iş (ajan döngüsü, model çağrıları, betik sandbox'ı) sunucuda çalışır; üç istemci de aynı
API'ye bağlanan ince arayüzlerdir. Böylece bir görev telefonda başlayıp masaüstünde
sürdürülebilir ve güvenlik kuralları tek yerde uygulanır.

| İstemci | Rolü | Ek yetenek |
|---|---|---|
| Web | Ana çalışma alanı, kurulum gerektirmez | Yok |
| Masaüstü | Uzun işler, dosya ve klasörlerle çalışma | Yerel dosyalara erişim; isteğe bağlı yerel betik çalıştırma |
| Mobil | Görev başlatma, ilerlemeyi izleme, sonuçları okuma | **Onay kapısı için anlık bildirim:** `NEEDS_APPROVAL` adımı telefona düşer, tek dokunuşla onay veya ret |

Kod paylaşımı Faz 2'de seçilecek. Değerlendirilecek seçenekler:

- **Tek TypeScript tabanı:** web için Next.js, masaüstü için web uygulamasını saran Tauri veya
  Electron, mobil için React Native (Expo); ortak iş mantığı ve API istemcisi paylaşılır.
- **React Native Web ile tek arayüz:** Expo ile web ve mobil aynı bileşenlerden, masaüstü yine
  sarmalayıcıyla.
- **Flutter:** web, masaüstü ve mobil tek kod tabanından; ama Dart kullanır, TypeScript kütüphaneleri paylaşılamaz.

Mobil mağaza yayını (App Store, Google Play) hesap, inceleme ve gizlilik beyanı gerektirir;
takvime ayrıca eklenir.

### Yol B çekirdek bileşenleri

1. **İstemciler (web, masaüstü, mobil):** sohbet, iş klasörü, ajan ilerlemesi, onay ekranı,
   maliyet göstergesi; mobilde bildirimle onay.
2. **Orkestratör:** ajan döngüsü, skill yükleme (önce açıklama, gerekince tam metin),
   `agent-orchestrator` ve `decision-audit` mantığı.
3. **Model ağ geçidi:** sağlayıcı soyutlaması, katman yönlendirme, yedek model, bütçe tavanı.
4. **Skill kayıt defteri:** skill repolarından sürümlü yükleme; katalog ve rotalar buradan.
5. **Betik sandbox'ı:** skill betikleri yalıtılmış konteynerde, ağsız, süre ve bellek sınırlı.
6. **Onay ve denetim kaydı:** her `NEEDS_APPROVAL` adımı, kim onayladı, ne çalıştı.
7. **Bağlayıcılar:** GA4, reklam hesapları, e-posta, görsel üretim (MCP üzerinden).
8. **Hesap ve kullanım:** kimlik doğrulama, ekip/çalışma alanı, kullanım ölçümü.

## Riskler

- **Betik çalıştırma güvenliği:** kullanıcı dosyası ve skill betikleri sandbox dışında
  çalışırsa en büyük açık burada olur. MVP'de bile pazarlık konusu değil.
- **Kişisel veri:** müşteri verisi model sağlayıcısına gider; sağlayıcı sözleşmeleri, veri
  saklama ve KVKK aydınlatması baştan çözülmeli (`legal-compliance`, hukuki görüş değildir).
- **Kalite dalgalanması:** ucuz modele kayan iş kaliteyi sessizce düşürebilir; nesnel kapı ve
  örneklem denetimi bu yüzden zorunlu.
- **Sağlayıcı değişkenliği:** fiyat, model adı ve özellikler sık değişir; yönlendirme tablosu
  yapılandırmada durmalı, kodda değil.
- **Kapsam:** 85 skill'in hepsi MVP'ye girmez; pilotta en çok kullanılan 10–15 skill seçilir.

## Açık sorular

1. İlk müşteri kim: ajanslar mı, KOBİ'ler mi, Setüstü'nün kendi hizmet ekibi mi?
2. Hangi model sağlayıcılarında hesap var veya açılacak?
3. Pilot için aylık model bütçesi ne kadar?
4. Barındırma: bulut mu, kendi sunucu mu? Veri Türkiye'de mi kalmalı?
5. Yol B'yi kim geliştirecek: iç ekip, ajanlar, ikisi birlikte?

## Sıradaki adım

Faz 0: `tech-spike` ile araç ve ağ geçidi karşılaştırması. Açık sorulardan 2 ve 3'ün yanıtı
bu adımı hızlandırır.
