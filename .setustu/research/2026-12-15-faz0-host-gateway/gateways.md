# Model ağ geçitleri: masa başı bulgular

> 2026-12-15 · Kaynak: araştırma alt ajanının raporu (web, birincil kaynaklar). Bağlantılar
> kaynak sütununda. Yerel olarak doğrulanmadı; uygulamalı denemede kontrol edilecek.

## LiteLLM Proxy (kendi sunucumuzda)

- Lisans: MIT; `enterprise/` klasörü ayrı lisans. SSO (5 kullanıcı üstü), denetim kaydı, RBAC,
  etiket bütçesi ve harcama raporları ücretli. [C1] https://raw.githubusercontent.com/BerriAI/litellm/main/LICENSE ,
  https://docs.litellm.ai/docs/enterprise
- Son sürüm v1.113.5, 2026-12-15; çok hızlı sürüm temposu. [C2] https://api.github.com/repos/BerriAI/litellm/releases
- OpenAI biçimi ve Anthropic `v1/messages` biçimi (tüm sağlayıcılar için). [C3] https://docs.litellm.ai/docs/anthropic_unified
- Yedek model, yeniden deneme, yük dengeleme, `order` önceliği açık kaynakta. [C4] https://docs.litellm.ai/docs/proxy/reliability
- İstek başına USD maliyet, sanal anahtar başına bütçe ve limit; Postgres gerekir. [C5] https://docs.litellm.ai/docs/proxy/cost_tracking
- `cache_control` Anthropic'e iletiliyor. `anthropic-beta` başlığı iletimi: NOT_FOUND. [C6]
  https://docs.litellm.ai/docs/completion/prompt_caching
- Risk: 2026-03-24 PyPI tedarik zinciri saldırısı (1.82.7, 1.82.8). [C7]
  https://docs.litellm.ai/blog/security-update-march-2026 . Ekim 2026 iddiası yalnız ikincil
  kaynakta, resmî olarak doğrulanmadı.

## OpenRouter (SaaS)

- Kendi sunucuda çalışmaz. OpenAI uyumlu ve Anthropic Messages API. [C8] https://openrouter.ai/docs/guides/routing/model-fallbacks
- Yanıtta maliyet, anahtar başına USD limit. [C9] https://openrouter.ai/docs/guides/administration/usage-accounting
- Çıkarım (inference) ücretinde kâr payı yok; kartla kredi yüklemede %5,5 (en az 0,80 $). [C10] https://openrouter.ai/docs/faq
- İstemler varsayılan olarak kaydedilmiyor; AB bölgesi yalnız Business/Enterprise; Türkiye
  bölgesi yok. [C11] https://openrouter.ai/docs/guides/privacy/logging

## Portkey Gateway

- MIT, ama Palo Alto Networks 2026-05-29'da satın aldı; açık kaynak depo Ocak 2026'dan beri
  sürüm çıkarmadı; bütçe özellikleri ücretli. [C12] https://github.com/Portkey-AI/gateway

## Ağ geçidi yok

- Ücret yok, önbellek ve beta özellikleri tam; yönlendirme, bütçe ve kayıt elle yazılır. [C13]
  https://platform.claude.com/docs/en/build-with-claude/prompt-caching

## Alt ajanın önerisi

Pilot ve ürün için LiteLLM (kendi sunucumuzda, sürüm sabitlenmiş, imaj özeti doğrulanmış,
`turn_off_message_logging` açık), ince bir iç adaptörün arkasında. Hızlı başlangıç gerekirse
pilotta OpenRouter. Portkey'den kaçınılmalı.
