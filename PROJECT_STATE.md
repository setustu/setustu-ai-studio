# Proje Durumu

## Aktif işler

- Faz 2 (mimari ve iskelet), Claude Code, dal `feat/faz2`. Commit edildi (bu dosyayı içeren commit).

## Son oturum: 2026-12-15

- Yapılanlar:
  - Faz 0: OpenCode ve LiteLLM araştırması (`.setustu/research/2026-12-15-faz0-host-gateway/`),
    pilot kurulumu (`pilot/`): LiteLLM v1.108.31 ve Postgres Docker'da, OpenCode v2.5.1
    yalıtılmış klasörde, Setüstü AI Gateway önünde metin-yalnız relay. Ajan senaryoları
    ölçülemedi (API anahtarı yok; Claude Code oturumu süresi dolmuş). Kullanıcı pilotu
    bırakıp Yol B'ye geçme kararı verdi.
  - Faz 2: mimari kararı `docs/adr/0001-yol-b-mimari.md`. pnpm monorepo iskeleti:
    `packages/shared` (zod sözleşmesi, API istemcisi), `packages/skills` (SKILL.md kayıt
    defteri), `packages/agent` (ajan döngüsü, araçlar, onay kapısı, Docker sandbox, LiteLLM
    istemcisi), `apps/server` (Hono, bellek içi iş deposu, SSE, onay uç noktası),
    `apps/web` (Next.js: görev, katman, canlı ilerleme, onay, maliyet).
- Değişen dosyalar: yukarıdaki klasörlerin tamamı yeni; depo bu oturumda `git init` edildi.
- Doğrulamalar:
  - `pnpm typecheck`: 5 paket geçti.
  - `pnpm test`: 18 test, 18 geçti (sahte model ve sahte sandbox ile).
  - `pnpm --filter @setustu/web build`: geçti.
  - Gerçek model ile uçtan uca iş: ÇALIŞTIRILMADI (araç çağrısı yapabilen model erişimi yok).
  - Docker sandbox gerçek konteynerle: ÇALIŞTIRILMADI (yalnız argüman testi).
- Açık riskler:
  - Kimlik doğrulama yok; sunucu yalnız 127.0.0.1'de dinliyor. Dışarı açılmadan önce şart.
  - İş deposu bellek içi; sunucu yeniden başlayınca işler kaybolur.
  - `SANDBOX_IMAGE` varsayılanı (`python:3.12-alpine`) özetle sabitlenmedi.
  - Abonelik relay'i araç çağrısını desteklemiyor; ürün trafiği için API anahtarı gerekli.
- Sıradaki adım:
  1. Kullanıcıdan Anthropic API hesabı ve anahtarı (kendi girer); LiteLLM'e eklenir.
  2. Sandbox imajını özetle sabitleyip S1 görevini (`ecommerce-listing`) sunucu üzerinden
     uçtan uca çalıştırmak; maliyet ve `listing_check.py` sonucunu kaydetmek.
  3. Postgres şeması ve kalıcı iş deposu; ardından kimlik doğrulama kararı (ADR 0001, açık karar 2).
