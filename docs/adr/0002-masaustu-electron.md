# ADR 0002: Masaüstü kabuğu Electron, tarayıcı paneli gömülü görünüm

> 2026-12-15 · Durum: kabul edildi (kullanıcı onayı: "Tamam, Electron ile başla") · Faz 3

## Bağlam

ADR 0001 masaüstü için Tauri'yi seçmiş, Electron'u geri dönüş seçeneği olarak bırakmıştı.

Tarayıcı paneli şimdiye kadar sunucudaki Chromium'un ekran karelerini panele akıtıyordu. Kullanıcı bunu
yavaş ve bulanık buldu: kareler sıkıştırılıyor, her tıklama ve tuş sunucuya gidip geri dönüyor, ekran
paylaşımı gibi hissettiriyor. Akış yaklaşımının sınırı bu; daha fazla ayar onu yerel bir tarayıcıya
dönüştürmüyor.

Gerçek, yerel bir tarayıcı için sayfanın uygulama penceresinin içinde, makinenin kendi tarayıcı motoruyla
çizilmesi gerekiyor. Ajan araçları da aynı sayfayı sürebilmeli.

## Seçenekler

| | Electron | Tauri | CEF (doğrudan) |
|---|---|---|---|
| Gömülü sayfa | WebContentsView, Chromium | Sistem webview'i (macOS'ta WebKit) | Chromium |
| Ajanın sayfayı sürmesi | Chromium hata ayıklama kapısı, Playwright `connectOverCDP` | WebKit'te CDP yok; ayrı köprü gerekir | CDP var, ama C++ ile yerleşim |
| Web uygulamasıyla aynı motor | Evet | Hayır (WebKit ile Chromium farkları) | Evet |
| Paket boyutu | Büyük (~100 MB+) | Küçük | Büyük |

## Karar

- Masaüstü kabuğu **Electron** (`apps/desktop`, Electron 45.7.0). Studio arayüzü pencerede açılır.
- Tarayıcı paneli masaüstünde sunucu akışı yerine pencereye gömülü bir **WebContentsView** kullanır. Panel
  sahnenin konumunu her karede ölçüp ana sürece bildirir, görünüm oraya yerleşir. Fare, klavye, kaydırma ve
  imleç doğrudan görünüme gider.
- Görünümler ayrı bir oturum bölmesinde (`persist:setustu-web`) açılır. Yerel ve özel ağ adresleri, dosya
  ve uygulama şemaları engellenir; izin istekleri reddedilir, indirmeler kapalıdır.
- Ajan araçları (`browser_*`) masaüstü bağlıyken aynı görünümü sürer. Ana süreç 127.0.0.1'de rastgele bir
  hata ayıklama kapısı açar, kapıyı ve görünümlerin CDP hedef kimliklerini sunucuya kaydeder. Sunucu
  Playwright `connectOverCDP` ile bağlanır. Masaüstü bağlı değilse ajan eskisi gibi sunucu Chromium'unu
  kullanır; web sürümü değişmedi.

## Sonuçlar

- Kullanıcının gördüğü sayfa ile ajanın sürdüğü sayfa aynı ve yerel hızda çalışıyor.
- Paket büyür. Bu bir geliştirme kurulumu; imzalı dağıtım paketi henüz yok.
- **Bilinen risk:** hata ayıklama kapısı yalnız 127.0.0.1'de dinler ama bu makinedeki her süreç ona
  bağlanıp gömülü görünümü (ve Studio penceresini) sürebilir. Dağıtım öncesi kapıyı kaldırıp ajan
  trafiğini ana süreç üzerinden (webContents.debugger) taşımak ya da bir erişim belirteci eklemek gerekir.
- Ana sürecin sunucuya kaydı (`/api/desktop/*`) yalnız yerel ve Origin başlığı taşımayan isteklerden kabul
  edilir; bir web sayfası bu uçlara istek atamaz.
- Arayüzün açılır menüleri gömülü görünümün altında kalacağı için menü veya pencere açıkken görünüm gizlenir.

## Geri dönüş

`apps/desktop` silinir; web sürümü ve sunucu akışı olduğu gibi çalışır. Tauri'ye dönüş ajan köprüsünün
yeniden yazılmasını gerektirir.
