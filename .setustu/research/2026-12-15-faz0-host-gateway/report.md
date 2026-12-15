# ADR taslağı: Yol A pilotu için ajan arayüzü ve model ağ geçidi (2026-12-15)

> Spike: masa başı aşama 1 oturum / harcanan: 1 oturum. Uygulamalı aşama yapılmadı.
> Bulgular: `hosts.md`, `gateways.md`. Soru ve ölçütler: `question.md`.

## Bağlam

Yol A pilotu için Setüstü skill'lerini (`SKILL.md` klasörleri), ajan tanımlarını ve MCP
bağlayıcılarını birden fazla model sağlayıcısıyla çalıştıracak bir ajan arayüzü ve maliyet,
yönlendirme ve bütçe işini üstlenecek bir model ağ geçidi seçilecek. Pilot verisi Yol B'nin
(kendi ürünümüz, web, masaüstü, mobil) model yönlendiricisine girdi olacak.

## Seçenekler: ajan arayüzü

| Zorunlu ölçüt | OpenCode | Goose | LibreChat | Open WebUI |
|---|---|---|---|---|
| 1. Skill klasörlerini yükler | Evet, mevcut klasörlerden [H3] | Evet, mevcut klasörlerden [H7] | Yükleme ile [H11] | İçe aktarma ile [H15] |
| 2. Çok sağlayıcı + ajan başına model | Evet, frontmatter [H4] | Kısmen, ortam değişkeni/tarif [H8] | Evet [H12] | NOT_FOUND |
| 3. MCP | Evet | Evet | Evet | Kısmen (stdio için proxy) |
| 4. Python betiği çalıştırır | Evet (kabuk), sandbox yok | Evet (kabuk), sandbox yok | Ayrı sandbox servisiyle | Kısmen |
| 5. Maliyet kaydı | Evet, model başına | Tahmini | Veritabanında | Varsayılan kapalı |
| 6. Lisans ürüne uygun | MIT | Apache-2.0 | MIT | Hayır: marka maddesi, CLA |
| 7. Web/mobil | Web uygulaması var; mobil NOT_FOUND | Yok | Web | Web |
| 9. Son 3 ayda sürüm | Evet | Evet | Ön sürümler | Evet |

## Seçenekler: model ağ geçidi

| Ölçüt | LiteLLM (kendi sunucumuz) | OpenRouter (SaaS) | Portkey | Ağ geçidi yok |
|---|---|---|---|---|
| Lisans / barındırma | MIT, ücretli `enterprise/` [C1] | Kapalı, SaaS | MIT, Palo Alto'ya geçti, depo durgun [C12] | - |
| Yedek model, öncelik sırası | Açık kaynakta var [C4] | Var [C8] | Var | Elle yazılır |
| İstek başına maliyet, anahtar bütçesi | Var, Postgres gerekir [C5] | Var [C9] | Bütçe ücretli | Elle yazılır |
| Anthropic önbellek iletimi | Var; beta başlığı NOT_FOUND [C6] | Var | Var | Tam |
| Ek ücret | Yok (açık kaynak) | Kartla yüklemede %5,5 [C10] | NOT_FOUND | Yok |
| Veri yolu | Bizim sunucumuz | ABD; AB yalnız kurumsal planlarda [C11] | - | Doğrudan sağlayıcı |
| Yol B'de yeniden kullanım | Evet | Hayır | Riskli | Evet |
| Risk | 2026-03 tedarik zinciri saldırısı [C7]; sürüm sabitlenmeli | Üçüncü taraf işleyici | Sahiplik değişikliği | Yönlendirme ve bütçe kodu |

## Karar (öneri, uygulamalı denemeyle doğrulanacak)

- **Ajan arayüzü: OpenCode.** Mevcut `.claude/skills` ve `.agents/skills` klasörlerini olduğu
  gibi okuyor, ajan ve alt ajan başına model frontmatter'da seçilebiliyor, model başına maliyet
  raporu ve web arayüzü var, lisansı MIT. Yedek aday: Goose.
- **Ağ geçidi: LiteLLM, kendi sunucumuzda.** Açık kaynak sürümde yedek model, öncelik sırası,
  istek başına maliyet ve anahtar bütçesi bir arada; Yol B'de Türkiye'de barındırılarak yeniden
  kullanılabilir. Pilotta kurulum zor gelirse geçici yedek: OpenRouter.
- **Elenenler:** Open WebUI (lisans), Portkey (sahiplik ve durgun depo).

## Sonuçlar

- Katman yönlendirmesi iki yerde kurulur: OpenCode'da ajan başına model (skill sınıfına göre),
  LiteLLM'de model grupları ve yedek sırası.
- Setüstü ajan tanımları (`setustu-ai-agents`) OpenCode ajan biçimine çevrilmeli; frontmatter
  alanları farklı. Bu bir dönüştürücü betik işi.
- OpenCode ve Goose'ta işletim sistemi sandbox'ı yok: pilot bir konteyner veya sanal makinede,
  gerçek müşteri verisi olmadan çalışır.
- LiteLLM için sürüm sabitleme, imaj özeti doğrulaması ve `turn_off_message_logging` zorunlu.

## Geri dönüş

Ağ geçidi istemcilere OpenAI ve Anthropic uyumlu uç noktalar sunduğu için arayüz değişse de
yönlendirme kuralları korunur. OpenCode uymazsa Goose aynı skill klasörlerini okuyor; geçiş
maliyeti ajan tanımlarının yeniden çevrilmesiyle sınırlı.

## Uygulamalı aşamada ölçülecekler (NOT_TESTED)

1. OpenCode'un `SKILL.md` klasörlerini gerçekten yükleyip skill betiğini çalıştırması (S1).
2. Ajan başına modelin LiteLLM üzerinden doğru modele gitmesi; Anthropic önbelleğinin
   `cache_read_input_tokens` ile görünmesi.
3. `anthropic-beta` başlığının LiteLLM'den geçip geçmediği.
4. S1 görevinde E ve D katmanının token, maliyet ve kapı sonucu (3 tekrar, ortanca).
5. OpenCode web arayüzünün telefondan kullanılabilirliği.

## Ölçüm kaydı

### 2026-12-15: kurulum ve abonelik yolu

Pilot dosyaları `setustu-ai-studio/pilot/` altında. Sır değerleri `.env` ve `.env.opencode`
dosyalarında; bu notta yer almaz.

| Adım | Sonuç | Durum |
|---|---|---|
| OpenCode v2.5.1 (`opencode-darwin-arm64.zip`) | SHA256, GitHub API özeti ve `SHA256SUMS` ile eşleşti; `pilot/bin/` altına kuruldu, genel kurulum (1.17.18) değişmedi | TESTED |
| LiteLLM `ghcr.io/berriai/litellm:v1.108.31` (LTS) | Manifest özetiyle sabitlendi (`sha256:db9120fe…c205`); `127.0.0.1:4400`, `/health/liveliness` 200 | TESTED |
| LiteLLM imaj imzası (cosign) | cosign kurulu değil | NOT_TESTED |
| Postgres 17 (ayrı konteyner, port açılmadı) | healthy | TESTED |
| Pilot sanal anahtarı | 10 $ / 30 gün tavan, 4 eşzamanlı istek | TESTED |
| OpenCode çalışma alanı 85 skill'i görüyor | `.agents/skills` bağlantısı, 85 girdi | TESTED (yalnız dosya düzeyi; yükleme NOT_TESTED) |
| Anthropic API anahtarı | Kullanıcıda yok | BLOCKED |

**Abonelik yolu (Setüstü AI Gateway).** Kullanıcının `Setustu-AI-Gateway.app` uygulaması
`127.0.0.1:8317` adresinde `claude -p` komutunu OpenAI uyumlu uç nokta olarak sunuyor. Kullanıcı
kararıyla gateway'e dokunulmadı; önüne `pilot/relay/gw-relay.mjs` aracı yazıldı
(`127.0.0.1:8318`). Yol: OpenCode veya istemci → LiteLLM → relay → gateway → `claude -p`.

| Deneme | Sonuç | Durum |
|---|---|---|
| Gateway'e doğrudan metin isteği (`claude-sonnet`) | 200, "OK" | TESTED |
| Gateway'e `tools` ve `temperature` içeren istek | 400, yalnız `model`, `messages`, `stream` kabul ediliyor | TESTED |
| LiteLLM → relay → gateway, `abonelik-haiku`, `temperature` ve `max_tokens` ile | 200, beklenen yanıt; relay alanları attı | TESTED |
| Aynı yolda `tools` içeren istek | 400, relay'in açık hata mesajı LiteLLM'den geçti | TESTED |
| Token sayısı | Relay karakter/4 tahmini döndürüyor (`estimated: true`), gerçek sayım değil | TESTED (tahmin) |
| LiteLLM harcama kaydında abonelik istekleri | `/spend/logs` sorgusu boş döndü; neden incelenmedi | NOT_TESTED |

**Sonuç.** Abonelik yolu yalnız metin işleri için çalışıyor (değerlendirme puanlaması, araç
gerektirmeyen skill adımları). Araç çağrısı gerektiren ajan döngüsü (S1–S3) bu yoldan
çalışamaz; bunun için API anahtarı ya da OpenCode'un kendi Claude Code entegrasyonu gerekir
(ikincisi NOT_TESTED). Abonelikle elde edilen sonuçlar ürün trafiğine taşınmaz: Yol B, API
anahtarı ve ticari koşullarla çalışmalı. Aboneliğin bu biçimde kullanımının sağlayıcı
koşullarına uyumu doğrulanmadı.
