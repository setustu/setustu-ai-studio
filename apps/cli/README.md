# setustu (komut satırı)

Setüstü AI Studio'yu terminalden kullanmak için. Ajan, skill'ler ve modeller sunucuda çalışır. `setustu` iş açar, yanıtı akıtır ve onay isteklerini sorar. İstenirse bu bilgisayarın klasörlerini ve Ollama modellerini de sunucuya bağlar.

Node.js 22 ya da üstü gerekir.

## Kurulum

macOS ve Linux:

```bash
mkdir -p ~/.local/bin && curl -fsSL https://studio.esensogutma.com/cli/setustu.mjs -o ~/.local/bin/setustu && chmod +x ~/.local/bin/setustu
```

Windows'ta dosyayı indirip `node setustu.mjs <komut>` ile çalıştır. İndirme bağlantısı `/indir` sayfasında.

## Giriş

```bash
setustu giris
```

Terminal bir adres ve `ABCD-EFGH` biçiminde bir kod yazar, tarayıcıyı da açmayı dener. Studio'da girişliyken sayfadaki kodu ve cihaz adını kontrol edip Onayla'ya bas. Parola terminale yazılmaz. Anahtar 30 gün geçerlidir ve ayar dosyasında yalnız senin okuyabileceğin izinle durur (`~/.config/setustu/cli.json`, Windows'ta `%APPDATA%\setustu`).

`setustu cikis` anahtarı sunucuda geçersiz kılar ve dosyadan siler.

## İş açmak

```bash
setustu "README dosyasını gözden geçir ve eksikleri listele"
```

Yanıt stdout'a, ilerleme notları (araç çağrıları, yazılan dosyalar, komutlar) stderr'e gider. Bu yüzden `setustu "..." > rapor.md` yalnız yanıtı dosyaya yazar. Görev stdin'den de okunabilir: `cat notlar.txt | setustu -`.

Sık kullanılan seçenekler:

| Seçenek | Ne yapar |
| --- | --- |
| `--burada` | Geçerli klasörde çalışır. Klasör komut süresince sunucuya bağlanır, ajan dosyaları okuyup yazabilir ve komut çalıştırabilir (komutlar onaydan geçer). |
| `--alan <ad>` | Masaüstü uygulamasından ya da `setustu bagla` ile bağlı bir klasörde çalışır. |
| `--sohbet` | Araç kullanmadan sohbet yanıtı. |
| `--katman e\|d\|g` | Ekonomik, dengeli (varsayılan) ya da güçlü model katmanı. |
| `--model <ad>` | Belirli bir model. Liste: `setustu modeller`. Yerel Ollama modelleri `yerel/<ad>` olarak görünür. |
| `--arka` | Beklemeden iş kimliğini yazar ve çıkar. |
| `--json` | Olayları satır satır JSON olarak yazar (betikler için). |

Onay gereken bir adımda terminal `[e/H]` diye sorar. Terminal etkileşimli değilse onay kimliğini yazar; `setustu onayla <kimlik>` ya da Studio'dan onaylanır.

Ctrl+C işi durdurmaz, yalnız terminali ayırır. İş sunucuda sürer: `setustu izle <iş>` ile dönülür, `setustu durdur <iş>` ile durdurulur.

## Diğer komutlar

```text
setustu isler [--ara <metin>]     Son işler
setustu izle <iş>                 Çalışan ya da biten işi izle
setustu yaz <iş> "<mesaj>"        Çalışan işe yön ver ya da bitmiş işi sürdür
setustu modeller                  Seçilebilir modeller
setustu alanlar                   Bağlı klasörler
setustu yardim                    Tüm komutlar
```

## Klasörleri ve Ollama'yı bağlamak

Masaüstü uygulaması kurulamayan bir makinede (Linux sunucu, SSH oturumu) aynı köprüyü `setustu` çalıştırır:

```bash
setustu bagla ~/projeler/site ~/projeler/api
```

Komut açık kaldıkça bu klasörler Studio'da çalışma alanı olarak seçilebilir. Bu makinede Ollama çalışıyorsa yüklü modeller de model seçicide görünür. Ollama'yı paylaşmamak için `--ollama-yok` ekle. Kapatmak için Ctrl+C. Klasör listesi ayar klasöründe kalır; `setustu alanlar --kaldir <ad>` ile çıkarılır.

## Ortam değişkenleri

- `SETUSTU_API`: sunucu adresi (varsayılan studio.esensogutma.com).
- `SETUSTU_TOKEN`: anahtar; CI gibi ortamlar için.
- `SETUSTU_HOME`: ayar klasörü.
- `NO_COLOR`: renksiz çıktı.

Çıkış kodları: 0 bitti, 1 başarısız ya da hata, 2 giriş gerekli, 130 durduruldu ya da terminal ayrıldı.

## Geliştirme

```bash
node src/main.ts yardim
```

```bash
npm test
```

```bash
node scripts/build.mjs
```

Paket tek dosyadır (`dist/setustu.mjs`). Sunucu dağıtımında `apps/desktop/scripts/bundle.mjs` aynı dosyayı `/cli/setustu.mjs` adresine koyar.
