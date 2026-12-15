# ADR 0001: Setüstü AI Studio (Yol B) mimarisi

> 2026-12-15 · Durum: önerildi · Faz 2

## Bağlam

Setüstü'nün 85 skill'ini ajanlarla birlikte, birden çok modelle ve iş başına en düşük
maliyetle çalıştıran kendi ürünümüzü kuruyoruz. Ürün web, masaüstü (macOS, Windows) ve mobilde
(iOS, Android) çalışmalı. Hedefler ve yönlendirme kuralları `KARAR-NOTU.md` içinde.

Faz 0'dan gelenler:

- LiteLLM (v1.108.31 LTS, imaj özeti sabit) ve Postgres yerelde çalışıyor; katman takma
  adları (`tier-e`, `tier-d`, `tier-g`), yedek sırası ve sanal anahtar bütçesi denendi.
- Kullanıcının Claude aboneliğini sunan Setüstü AI Gateway yalnız metin istekleri için
  çalışıyor; araç çağrısı yok. Ürün trafiği aboneliğin üstünde çalışamaz.
- OpenCode ve Claude Code ile ajan senaryoları ölçülemedi (API anahtarı yok, Claude Code
  oturumu süresi dolmuş). Katman maliyeti ürünün kendi kayıtlarıyla ölçülecek.

## Kararlar

### 1. İstemciler: tek TypeScript tabanı

| İstemci | Teknoloji | MVP'deki yeri |
|---|---|---|
| Web | Next.js (App Router) | İlk dilim; ana çalışma alanı |
| Masaüstü | Tauri, web uygulamasını sarar | Web dilimi oturduktan sonra |
| Mobil | Expo (React Native) | Onay bildirimi, iş başlatma ve izleme |

Ortak kod `packages/shared` içinde: API şemaları (zod), tipler ve API istemcisi. Arayüz
bileşenleri web ve mobil arasında paylaşılmaz; paylaşılan şey sözleşme ve iş mantığıdır.

Reddedilen: Flutter (Dart; TypeScript kütüphaneleri, LiteLLM ve MCP araçları paylaşılamaz),
React Native Web ile tek arayüz (web tarafında yoğun çalışma ekranları için kısıtlayıcı).
Electron yerine Tauri: daha küçük paket; Electron geri dönüş seçeneği olarak kalır.

### 2. Sunucu: ağır iş tek yerde

`apps/server`, Node.js üzerinde TypeScript ve Hono. İstemcilere REST ve iş ilerlemesi için
SSE (sunucudan gönderilen olaylar) sunar. Ajan döngüsü, model çağrıları, skill yükleme ve
betik çalıştırma yalnız burada olur.

### 3. Ajan döngüsü: kendi ince döngümüz

Döngü `packages/agent` içinde, LiteLLM'in OpenAI uyumlu `chat/completions` uç noktası
üzerinden araç çağrısıyla çalışır. Böylece model seçimi tamamen yapılandırmada kalır ve onay
kapısı bizim kodumuzda olur.

Ajanın araçları:

| Araç | Ne yapar | Onay |
|---|---|---|
| `load_skill` | Skill'in tam `SKILL.md` metnini bağlama ekler (önce yalnız ad ve açıklama verilir) | Yok |
| `read_file`, `write_file` | Yalnız işin klasöründe okur ve yazar | Yok |
| `run_script` | Skill betiğini sandbox'ta çalıştırır, çıktıyı döndürür | Yok (sandbox içinde) |
| `request_approval` | Para harcayan, gönderen, yayınlayan adımı durdurur | Her zaman `NEEDS_APPROVAL` |

Seçenek olarak değerlendirilen Claude Agent SDK hazır araçlar ve skill desteği getirir, ama
Claude'a özgü bir çalışma düzeni ve oturum başına ayrı süreç demektir. Çok modelli hedefle
çeliştiği için MVP'de kullanılmaz; kendi döngümüz yetersiz kalırsa geri dönüş seçeneğidir.

### 4. Model ağ geçidi: LiteLLM

Faz 0'daki kurulum ürünün ağ geçidi olur. Katman tablosu, yedek sırası ve bütçe tavanları
LiteLLM yapılandırmasında durur, kodda durmaz. Her iş için LiteLLM'in döndürdüğü maliyet
(`x-litellm-response-cost`) işe yazılır; "başarılı görev başına maliyet" bu kayıttan çıkar.

### 5. Skill kayıt defteri

`packages/skills`, skill repolarındaki `SKILL.md` dosyalarının ön bilgisini (ad, açıklama)
okur ve katalog üretir. Görev → skill seçimi önce `catalog/ROUTES.md` kurallarıyla yapılır
(model çağrısı yok); belirsizse E katmanına sorulur. Skill'ler sürüm etiketiyle yüklenir.

### 6. Betik sandbox'ı

Her `run_script` çağrısı ayrı bir Docker konteynerinde çalışır: ağ kapalı, CPU, bellek ve süre
sınırlı, işin klasörü yazılabilir, skill klasörü salt okunur bağlanır. Sonraki adımda gVisor
veya Firecracker değerlendirilir. Sandbox dışında betik çalıştırmak MVP'de bile yasaktır.

### 7. Veri

Postgres, LiteLLM'in veritabanından ayrı bir veritabanı. MVP tabloları: kullanıcı, çalışma
alanı, iş, mesaj, adım, onay, denetim kaydı, kullanım. İş dosyaları başta yerel diskte,
barındırma seçilince nesne deposunda tutulur.

### 8. Kimlik ve bildirim

Kimlik doğrulama yöntemi açık karar (aşağıda). Mobil onay bildirimi Expo push servisiyle
gönderilir; onay her zaman sunucuda kaydedilir, bildirim yalnız haber verir.

## Depo düzeni

```
setustu-ai-studio/
  apps/
    server/      Hono API, SSE, ajan çalıştırıcısı
    web/         Next.js
    desktop/     Tauri (sonra)
    mobile/      Expo (sonra)
  packages/
    shared/      zod şemaları, tipler, API istemcisi
    agent/       ajan döngüsü ve araçlar
    skills/      skill kayıt defteri
  infra/         LiteLLM ve Postgres (Faz 0 pilotu 2026-12-15'te silindi; compose ve LiteLLM
                 yapılandırması 2b81652 commit'inden alınabilir)
  docs/adr/
```

Paket yöneticisi pnpm (çalışma alanları).

## İlk dilim (Faz 3'ün başı)

Web'de uçtan uca tek akış: giriş, sohbet, sunucuda ajanın bir skill yükleyip betiğini sandbox'ta
çalıştırması, onay kapısı, iş başına maliyet gösterimi. Deneme görevi Faz 0'daki S1
(`ecommerce-listing` ve `listing_check.py`).

## Sonuçlar

- Model ve sağlayıcı değişikliği kod değişikliği gerektirmez.
- Ajan döngüsünü kendimiz yazdığımız için araç çağrısı hataları, bağlam yönetimi ve önbellek
  bizim sorumluluğumuzda.
- Docker, sunucu ortamında zorunlu bağımlılık olur.
- Mobil mağaza yayını hesap, inceleme ve gizlilik beyanı gerektirir; takvime ayrıca eklenir.

## Geri dönüş

- Ajan döngüsü yetersiz kalırsa Claude Agent SDK ile değiştirilir; araç ve onay sözleşmesi
  aynı kalır.
- Tauri sorun çıkarırsa Electron.
- LiteLLM sorun çıkarırsa geçici olarak doğrudan sağlayıcı SDK'ları; yönlendirme tablosu
  sunucu yapılandırmasına taşınır.

## Açık kararlar (sahibi: kullanıcı)

1. **Model erişimi:** Anthropic API hesabı ve anahtarı. Ajan döngüsü bu olmadan yalnız metin
   işleriyle sınanabilir.
2. **Kimlik doğrulama:** e-posta bağlantısı, passkey veya kurumsal giriş.
3. **Barındırma ve veri yeri:** bulut mu, kendi sunucu mu; veri Türkiye'de mi kalmalı (KVKK).
4. **İlk kullanıcılar:** Setüstü iç ekibi mi, ajans mı, KOBİ mi.
