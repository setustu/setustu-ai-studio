# Ortak çalışma protokolü

Setüstü AI Studio (Yol B): Setüstü skill'lerini ajanlarla ve birden çok modelle çalıştıran ürün.
Bu proje farklı araçlarla (Claude Code, Codex, vb.) geliştirilebilir. Tek güncel devir kaynağı
`PROJECT_STATE.md`.

1. Başlamadan önce `PROJECT_STATE.md` ve `git status` okunur.
2. Devam eden veya çakışan bir iş varsa kullanıcı bilgilendirilir.
3. Oturum sonunda `PROJECT_STATE.md` güncellenir.
4. Doğrulama çalıştırılmadıysa başarılı varsayılmaz.

## Kurallar

- Mimari kararlar `docs/adr/` altında. Önce `0001-yol-b-mimari.md` okunur.
- Mühendislik kuralları: `../setustu-ai-engineering/constitution/CORE.md`.
- Sır, anahtar ve `.env` değeri hiçbir dosyaya, çıktıya veya commit'e girmez.
- Skill betikleri yalnız sandbox içinde çalışır; sunucu sürecinde doğrudan çalıştırılmaz.
- Model adı, fiyat ve katman tablosu kodda değil, ağ geçidi yapılandırmasında durur.

## Komutlar

```bash
pnpm install
```

```bash
pnpm typecheck
```

```bash
pnpm test
```

## E-posta
- Studio'nun bütün e-postaları tek hesaptan gider: Ayarlar > E-posta. Göndermek için yalnız `sendMail` (`apps/server/src/mail/mailer.ts`) kullanılır; ayrı SMTP ayarı, ortam değişkeni ya da ikinci gönderim yolu eklenmez.
- Tek istisna Set'in posta kutusudur (Ayarlar > Posta kutuları, ADR 0008): `sendReply` yalnız kullanıcının kartta onayladığı yanıtı, o kutunun hesabıyla ve mailin yanıt adresine gönderir. İzlenen kutudan hiçbir şey gönderilmez.
- Gelen kutusu salt okunur açılır (`EXAMINE`, `BODY.PEEK`). Mailin ham metni araçlı bir model çağrısına girmez; sohbete temizlenmiş özet geçer.
- Yeni e-posta: `mail/templates/<ad>.hbs` ve `<ad>.txt.hbs`, `mailer.ts` içinde `Templates` ile `META` satırı. Logolu ortak düzen kendiliğinden eklenir.
