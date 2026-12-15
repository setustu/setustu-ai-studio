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

## Güvenlik

- Yalnız 127.0.0.1'de dinler. Her istek `Authorization: Bearer <anahtar>` ister; Host `127.0.0.1:8317`
  olmalı, Origin başlığı olan istek reddedilir.
- Anahtar `$TMPDIR/setustu-gateway-<uid>/local.key` dosyasındadır (klasör 0700, dosya 0600).
- Aynı anda tek sohbet isteği işlenir; ikincisi 429 alır. Gövde sınırı 200.000 karakter, süre 180 saniye.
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
