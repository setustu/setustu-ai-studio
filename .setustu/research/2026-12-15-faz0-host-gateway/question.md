# Faz 0 sorusu

> 2026-12-15 · Bağlam: `setustu-ai-studio/KARAR-NOTU.md`

## Soru

Yol A pilotu için hangi çok modelli ajan arayüzü (host) ve hangi model ağ geçidi, Setüstü
skill'lerini ajanlarla birlikte, model başına maliyet ve kaliteyi ölçerek çalıştırmamızı sağlar?

## Karar

Bir host + bir ağ geçidi (veya "ağ geçidi yok, doğrudan sağlayıcı"). Pilot (Faz 1) bu ikiliyle
yapılır.

## Zaman kutusu

- Masa başı araştırma (lisans, bakım, özellik): 1 oturum.
- Uygulamalı deneme (kurulum, 3 senaryo): 2–3 gün, kurulum için kullanıcı onayıyla.

## Kabul kriterleri

Zorunlu:
1. Agent Skills biçimindeki `SKILL.md` klasörlerini yükleyebilmek (doğrudan veya eklentiyle).
2. Birden fazla model sağlayıcısı (en az Anthropic + bir başkası) ve görev/ajan başına model seçimi.
3. MCP desteği (GA4, reklam, görsel üretim bağlayıcıları için).
4. Skill betiklerini (Python) çalıştırabilmek; tercihen yalıtılmış ortamda.
5. Token ve maliyet kaydı (host veya ağ geçidinde).
6. Lisans ticari kullanıma ve ileride kendi ürünümüze (Yol B) parça almaya uygun.

İstenen:
7. Web veya mobilden erişim (Yol B'nin platform hedefini önceden denemek için).
8. Araç çağrısı için onay adımı (`NEEDS_APPROVAL` karşılığı).
9. Aktif bakım (son 3 ayda sürüm).

## Ölçüm (uygulamalı aşama)

Üç senaryo, her biri en az 3 tekrar, aynı makine:
- S1: "Trendyol için seramik kupa ürün listelemesi hazırla" → `ecommerce-listing` yüklendi mi,
  `listing_check.py` çalıştı mı.
- S2: "Kafe için logo tasarla" → doğru skill, çok adımlı akış.
- S3: Aynı S1 görevi E ve D katmanı modellerinde → token, maliyet, kapı sonucu.
