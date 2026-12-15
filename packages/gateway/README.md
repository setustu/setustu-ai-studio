# Setüstü AI Gateway

Claude ve ChatGPT hesaplarını, OpenAI API'yi ve yerel modelleri (Ollama, LM Studio) tek bir OpenAI uyumlu
adresten sunar: `http://127.0.0.1:8317/v1`. Setüstü AI Studio masaüstü uygulaması açılınca başlar,
kapanınca durur. Yönetim: **Setüstü AI Studio > Ayarlar > Setüstü AI Gateway**.

## Gerekenler

- Node.js 22.18 veya üstü (TypeScript dosyalarını doğrudan çalıştırır).
- Claude için `claude` CLI, ChatGPT hesabı için `codex` CLI. İkisi de `~/.local/bin`, `/opt/homebrew/bin`
  veya `/usr/local/bin` altında aranır.
- Yerel modeller için Ollama (127.0.0.1:11434) ya da LM Studio sunucusu (127.0.0.1:1234).

## Modeller

| İstemcide model | Nereye gider |
|---|---|
| `claude-opus`, `claude-sonnet`, `claude-haiku` | `claude` CLI, ayrı profil `~/.setustu-claude` |
| `chatgpt` | `codex` CLI, ChatGPT hesabı |
| `openai/<ad>` | OpenAI API (oturumda girilen anahtarla, ayrı ücretlendirilir) |
| `ollama/<ad>`, `lmstudio/<ad>` | Yerel sunucu |

Model verilmezse `claude-sonnet` kullanılır.

## Araç çağrısı

İstek `tools` (en çok 128 araç), `tool_choice` (`auto` ya da `none`) ve `max_tokens` taşıyabilir; mesajlarda
`tool` rolü ve `assistant.tool_calls` kabul edilir. Yerel modellere ve OpenAI API'ye bu alanlar olduğu gibi gider.
Claude ve ChatGPT CLI'ları araç çağıramadığı için araçlar isteme yazılır ve modelden tek bir JSON nesnesi istenir
(`{"tool_calls":[…]}` ya da `{"content":"…"}`); Gateway bunu OpenAI biçimindeki `tool_calls` yanıtına çevirir.
Model JSON vermezse yanıt düz metin sayılır. CLI'ların kendi araçları kapalı kalır. `max_tokens` CLI modellerinde
yok sayılır.

## Görsel üretimi

`POST /v1/images/generations` (`prompt`, `model`, `background`, `output_format`, `size`). Varsayılan model `chatgpt`:
Codex CLI'ın görsel aracı ChatGPT hesabıyla çalışır, API anahtarı gerekmez. Codex görseli
`~/.codex/generated_images/<oturum>/` altına yazar; Gateway dosyayı okuyup siler ve base64 döndürür.
`openai/<model>` OpenAI Images API'ye gider (anahtar gerekir, ayrı ücretlendirilir).

Kural: arka planlı görsel `jpeg` (PNG çıktısı macOS `sips` ile çevrilir), saydam arka plan `png`; saydam + jpeg
400 döner. Model saydamlık vermezse yanıtta `warning` bulunur. Görsel süresi 300 saniye.

## Güvenlik

- Yalnız 127.0.0.1'de dinler. Her istek `Authorization: Bearer <anahtar>` ister; Host `127.0.0.1:8317`
  olmalı, Origin başlığı olan istek reddedilir.
- Anahtar `$TMPDIR/setustu-gateway-<uid>/local.key` dosyasındadır (klasör 0700, dosya 0600).
- Aynı anda tek sohbet isteği işlenir; ikincisi 429 alır. Gövde sınırı 2.000.000 karakter, süre 180 saniye.
- Mesajlar, anahtarlar ve ham CLI hataları günlüğe yazılmaz.

## Elle çalıştırma ve test

```bash
SETUSTU_GATEWAY_PORT=18317 node packages/gateway/src/main.ts
```

```bash
pnpm --filter @setustu/gateway test
```

Testler gerçek CLI'ları veya ücretli API'yi çağırmaz; sahte süreç ve sahte `fetch` kullanır.

## Giriş

`scripts/claude-login.command` ve `scripts/chatgpt-login.command` Terminal'de giriş açar. Ayarlar'daki
giriş düğmeleri bu dosyaları kullanır.
