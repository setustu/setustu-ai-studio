# Proje Durumu

## Aktif işler

- Faz 3 (MVP), Claude Code, dal `feat/faz3`. Kalıcılık, konuşma ve UX brief commit edildi (bu dosyayı içeren commit); arayüz ve uçtan uca deneme sürüyor.

## Faz 3, canlı arayüz ve iş dağılımı görünümü (2026-12-15) · feat/faz3 üzerinde commit edildi, push yok

- Yapılanlar:
  - Sunucu: `GET /api/jobs?limit=N` (en yeni işler; `JobStore.list`, `Persistence.listJobs`),
    istemcide `jobs()`. Testler: app 1, persistence 1 yeni.
  - Web `/` artık canlı stüdyo (`components/studio/`): `studio-app.tsx` (SSE, iş seçimi `?job=`,
    gönder/yön ver/sürdür, durdur `Esc`, onay), `job-view.ts` (olay → görünüm, saf; 5 test),
    `feed.tsx`, `composer.tsx` (skill seçimi departmanlara göre, katman), `output-panel.tsx`
    (dosya/sürüm, JSON alanları, indir), `sidebar.tsx` (son işler, onay sayısı), `status.tsx`.
  - Kullanıcı isteği: insanı dışarıda bırakmadan ajan–departman ilişkisini ve iş dağılımını
    görselleştirmek. `distribution.tsx`: "Kim ne yaptı" oranı, "İlişkiler" (Siz → ajan: görev,
    yönlendirme, onay; ajan → departman: skill, denetim; ajan → Siz: onay isteği), zaman sıralı
    şeritler. Departman = skill grubu; atama yalnız olaydaki skill adından. Yeni token: `--dept-1..5`.
  - Eski deneme sayfası ve `app/legacy.css` kaldırıldı; `/prototip` örnek veriyle duruyor.
- Doğrulamalar: typecheck 5 paket; `pnpm test` hepsi geçti; `scripts/test-db.sh` 14/14;
  web build geçti. Uçtan uca: sahte OpenAI uyumlu model (scratchpad, gerçek model değil) +
  gerçek sunucu (bellek içi, 8788) + web (3301): iş başlatma, plan, iki departman skill'i,
  sürümlü dosya, onay, bitiş, sürdürme ve `Esc` ile durdurma tarayıcıda denendi.
  Bulunup düzeltilen: sunucunun `error` olayı EventSource'un bağlantı hatasıyla çakışıyordu;
  kenar çubuğu iskeletinde rastgele genişlik hydration uyarısı veriyordu.
- Açık riskler: `run_script` uçtan uca denenmedi (Python sandbox imajı yok); gerçek modelle
  deneme yok; 8787 portunu başka bir süreç tutuyor (bu oturum başlatmadı, dokunulmadı);
  mobil görünüm canlı sayfada yeniden denenmedi.
- Sıradaki adım: gerçek modelle uçtan uca deneme; mobilde canlı sayfa kontrolü.

## Faz 3, arayüz prototipi: Tailwind + shadcn/ui (2026-12-15) · aynı commit

- Yapılanlar:
  - Brief §3: ilk turda üç görsel yön yazıldı ve düz CSS ile prototiplendi; kullanıcı yeterince
    profesyonel bulmadı, Tailwind CSS ve shadcn/ui istedi. İkinci tur kararı brief'te.
  - `apps/web`: Tailwind 4 (`@tailwindcss/turbopack`, `next.config.ts` turbopack kuralı),
    shadcn/ui (new-york, `components.json`, 19 bileşen `components/ui/`), `lib/utils.ts`,
    `hooks/use-mobile.ts`, Geist yazı tipi, açık/koyu tema token'ları `app/globals.css`.
  - shadcn CLI `@/lib/utils` takma adını çözemeyip npm'den ilgisiz `cn` paketini kurmuştu;
    paket kaldırıldı, içe aktarmalar `@/lib/utils`'e çevrildi.
  - Prototip `/prototip` (`app/prototip/page.tsx`, `parts.tsx`, `scenario.ts`): kenar çubuğu,
    plan kartı, gruplanmış araç adımları, onay kartı, yazma alanı (`/`, `@`, katman, Durdur),
    sürümlü çıktı paneli (önizleme/JSON), mobilde çekmece. Veriler uydurma, ekranda işaretli.
  - Eski deneme sayfası stilleri `app/legacy.css` altında `.legacy` ile sınırlandı.
- Doğrulamalar: typecheck 5 paket; `pnpm test` hepsi geçti (sunucuda 4 DB testi atlandı);
  web build geçti. Tarayıcıda 1440 px açık/koyu, 1024 px ve 375 px mobil denendi; mobilde
  yatay taşma ve çekmece başlığı düzeltildi; adsız düğme/alan taraması 0 sonuç.
- Açık riskler: prototip sunucuya bağlı değil; ekran okuyucuyla elle deneme yapılmadı;
  `/` menüsü klavyeyle ok tuşlarıyla gezilemiyor (shadcn `Command` ile yapılmalı).
- Sıradaki adım: kullanıcı görsel onayı; sonra prototipi gerçek API'ye bağlayıp `app/page.tsx`
  yerine koymak.

## Faz 3, arka uç: konuşma, durdurma, plan, dosyalar (2026-12-15)

- Yapılanlar (brief §2 Kısıtlar'daki arka uç işi):
  - İş artık konuşma: `POST /api/jobs/:id/messages` iş çalışıyorsa mesajı bir sonraki adımda
    ajana verir (`steered`), bitmişse aynı geçmişle yeniden çalıştırır (`continued`). Geçmiş
    `jobs.history` (jsonb) kolonunda; sunucu yeniden başlasa da sürdürülür.
  - `POST /api/jobs/:id/stop`: model isteğini AbortSignal ile keser, bekleyen onayları reddeder;
    iş `cancelled` olur.
  - `update_plan` aracı ve `plan` olayı (plan şeridi için).
  - Sürümlü dosyalar (`packages/agent/src/files.ts`): her yazım `.studio/versions/` altında
    saklanır; `GET /api/jobs/:id/files` ve `GET /api/jobs/:id/files/<yol>?v=N`. Yanıt
    `content-security-policy: sandbox` ve `nosniff` ile gider; `.studio` ve dışarı çıkan yollar reddedilir.
  - Yeni olaylar: `user_message`, `plan`, `file`. İstemciye `send`, `stop`, `files`, `fileUrl` eklendi.
  - Web sayfası: mesaj kutusu (yön ver / devam et), Durdur, plan listesi, dosya bağlantıları.
    Tasarım değil; brief'teki arayüz ayrıca yapılacak.
- Doğrulamalar: `pnpm typecheck` 5 paket geçti; `pnpm test` 32 test, 28 geçti, 4 Postgres testi
  atlandı; `scripts/test-db.sh` sunucu 12/12 geçti; `pnpm --filter @setustu/web build` geçti.
  Web arayüzü tarayıcıda denenmedi; gerçek modelle uçtan uca hâlâ ÇALIŞTIRILMADI.
- Açık riskler: geçmiş her çalıştırma sonunda yazılır; çalıştırma ortasında sunucu çökerse o
  çalıştırmanın mesajları kaybolur (olaylar kalır). Uzun konuşmada geçmiş sınırsız büyür
  (sıkıştırma yok). Kimlik doğrulama yok.
- Sıradaki adım: UX görsel yön ve iş görünümü prototipi; model erişimi gelince uçtan uca deneme.

## Faz 3 başlangıcı: 2026-12-15

- Yapılanlar:
  - Postgres kalıcılığı: `apps/server/src/persistence.ts` (şema: `jobs`, `job_events`,
    `approvals`; `migrate`, `failInterrupted`). `JobStore` her değişikliği iş başına sıralı
    kuyrukla yazar; bitmiş iş bellekten düşer, kayıttan okunur. `DATABASE_URL` yoksa bellek içi.
  - `scripts/test-db.sh`: geçici Postgres konteyneri açar, sunucu testlerini çalıştırır, siler.
  - UX keşfi: `docs/design/DESIGN_BRIEF.md` (görevler, referans desenler, bilgi mimarisi,
    iş görünümü anatomisi, kararlar, kısıtlar, açık sorular).
- Doğrulamalar:
  - `pnpm typecheck`: 5 paket geçti.
  - `pnpm test`: 21 test; 18 geçti, 3 Postgres testi veritabanı olmadığı için atlandı.
  - `scripts/test-db.sh` (postgres:17-alpine): sunucu testleri 7/7 geçti; geride konteyner kalmadı.
  - Gerçek modelle uçtan uca iş ve gerçek sandbox: hâlâ ÇALIŞTIRILMADI. Yerel model yok
    (Ollama boş), sandbox için Python imajı yok, API anahtarı yok.
- Açık riskler: onaylayan kişi kaydı yok (kimlik doğrulama yok); sunucu yeniden başlarken bekleyen
  onaylar kaybolur (iş başarısız işaretlenir).
- Sıradaki adım:
  1. UX: görsel yön alternatifleri ve iş görünümü prototipi (brief §3).
  2. Arka uç: işi konuşma dizisine çevirmek (mesaj ekleme, durdurma), plan aracı, çıktı
     dosyaları uç noktası (brief §2 Kısıtlar).
  3. Uçtan uca deneme için model erişimi ve sandbox imajı.

## Faz 2: 2026-12-15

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
