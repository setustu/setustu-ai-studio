# ADR 0003 — Setüstü AI Gateway, Studio'nun bir parçası

> 2026-12-15 · Durum: kabul edildi (kullanıcı seçimi: "Studio'nun içinde")

## Bağlam

Setüstü AI Gateway ayrı bir uygulamaydı: SwiftUI kabuğu ve bir Node servisi (`~/Desktop/yeni-setustu/ai-gateway`).
Kullanıcı Gateway'in Studio ile birlikte başlamasını ve Ayarlar'dan yönetilmesini istedi. Yeniden yazım
belgesi (`Setustu-AI-Gateway-Claude-Code.md`) ayrı bir SwiftUI uygulaması öneriyordu.

## Seçenekler

1. Belgedeki gibi ayrı SwiftUI uygulaması, Studio'dan bağımsız.
2. Node servisini monorepo paketi yapmak; masaüstü uygulaması başlatsın, durdursun, Ayarlar yönetsin.

## Karar

Seçenek 2. Belgenin HTTP sözleşmesi, güvenlik kuralları ve sağlayıcı yönlendirmesi `packages/gateway`
içinde uygulanır. SwiftUI kabuğunun görevlerini (durum, adres/anahtar kopyalama, Claude | ChatGPT | Local
sekmeleri, bağlantı testi, başlat/durdur, giriş düğmeleri) Studio'nun Ayarlar sayfası üstlenir.

- `apps/desktop/src/gateway-manager.ts`: süreci başlatır, hazır satırını okur, `GATEWAY_ERROR` nedenini
  gösterir, durdurmayı bekler. Uygulama kapanınca Gateway de kapanır.
- Gateway anahtarı arayüze gönderilmez; yalnız maskeli hali gider, kopyalama ana süreçte yapılır.
- OpenAI API anahtarı yalnız oturum belleğindedir; servis dururken değişir.
- Otomatik başlatma tercihi `userData/gateway.json` içindedir (yalnız açık/kapalı).

## Sonuçlar

- Tek uygulama, tek başlangıç. Studio'nun kendi model bağlantısı da aynı adresi (127.0.0.1:8317) kullanır.
- 8317 kapısını eski ayrı Gateway uygulaması tutuyorsa Studio'nun Gateway'i "kapı kullanımda" hatası verir;
  çalışan süreç otomatik sonlandırılmaz.
- Gateway yalnız metin yanıtı verir (araç çağrısı yok). Ajanın araç gerektiren iş kipi bu yolla çalışmaz.
- Abonelik hesapları (Claude, ChatGPT) kişisel kullanım içindir; Gateway'i başkalarına açmak hesap
  koşullarını ihlal edebilir. Servis yalnız 127.0.0.1'de dinler.

## Geri dönüş

`createGatewayManager()` çağrısı kaldırılırsa Studio Gateway'i başlatmaz; eski ayrı uygulama 8317'de
aynı sözleşmeyle çalışmaya devam eder.
