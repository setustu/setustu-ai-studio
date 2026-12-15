# ADR 0004 — Bilge (TÜBİTAK BİLGEM) çeviri modeli ve geri bildirim

> 2026-12-15 · Durum: kabul edildi (kullanıcı seçimi: çeviri modeli + yanıt değerlendirme)

## Bağlam

Kullanıcı TÜBİTAK BİLGEM'in Bilge model ailesini Studio'da kullanmak ve gelişimine katkıda bulunmak istiyor.
11 Aralık 2026 itibarıyla indirilebilen modeller şunlar:

- Bilge-9B-base: taban model. Talimat izlemez, yalnız metni sürdürür.
- Bilge-gemma3-27b-translate: İngilizce↔Türkçe çeviri modeli.
- Bilge-embedding-1B: anlamsal arama için.

Talimat (sohbet) modeli Bilge-27B-it henüz yayımlanmadı. Resmi bir barındırılan API yok; modeller kullanıcının
kendi makinesinde çalışır. Resmi geri bildirim yolu Hugging Face model sayfalarındaki tartışma bölümü.

## Karar

- Çeviri modeli Ollama'da `bilge-translate` adıyla çalışır, Studio ona Gateway üzerinden ulaşır
  (`ollama/bilge-translate:latest`). Ek sağlayıcı kodu gerekmez.
- Bu makinede bellek 24 GB olduğu için topluluk GGUF dönüşümü kullanılır:
  `OrkhonAI/Orkhon-Bilge-gemma3-27b-translate-GGUF`, Q4_K_M, 16.6 GB, SHA256 ile doğrulanır.
  Dönüşüm resmi değildir; README'ye göre ağırlıklar değiştirilmeden çevrilmiştir.
- Dosyalar Dev diskinde durur: GGUF `/Volumes/Dev/AI-Models/gguf/bilge`, Ollama modeli `OLLAMA_MODELS`
  (`/Volumes/Dev/ollama/models`). Ekleme: `scripts/bilge-ollama.sh <gguf>`.
- Studio'da "Bilge çeviri" sayfası (`/bilge`):
  - Metin paragraflara, uzun paragraflar cümlelere bölünür (en çok 600 karakter). Her parça model kartındaki
    istem kalıbıyla çevrilir.
  - Çıktı "Doğru" ya da "Hatalı" diye işaretlenir; hatalıysa düzeltme ve not eklenir.
  - Değerlendirmeler yalnız bu makinede tutulur (`.data/bilge-feedback.jsonl`, 0600).
  - Rapor kişisel veriyi maskeler, kullanıcı isteyince Markdown olarak indirilir. Gönderimi kullanıcı yapar;
    Studio hiçbir yere bir şey göndermez.

## Sonuçlar ve koşullar

- Lisans: Bilge Community License ve çeviri modeli için Gemma kullanım koşulları. Herkese açık bir üründe
  "Bilge ile geliştirilmiştir" ibaresi ve https://bilge.gov.tr/license bağlantısı zorunlu; sayfa bunu gösterir.
  Ticari kullanım için BİLGEM'den yazılı izin istenmeli.
- Kullanım koşulları, çıktıları sistematik toplayıp rakip model eğitmeyi yasaklıyor. Değerlendirme kaydı bu
  amaçla kullanılmaz; yalnız BİLGEM'e geri bildirim içindir.
- İlk istek modeli belleğe yüklediği için uzun sürer. Gateway'in 180 saniyelik sınırı parça başına geçerli.
- Bilge-9B-base (taban model, Qwen3 mimarisi) Studio'da kullanılmıyor; daha önce indirilen arşivi silindi.
  Gerekirse Hugging Face'ten yeniden indirilip GGUF'a dönüştürülür.

## Geri dönüş

`/bilge` sayfası ve `/api/bilge*` uçları bağımsızdır. Kaldırmak için menü girdisi ve uçlar silinir;
`ollama rm bilge-translate` modeli siler.
