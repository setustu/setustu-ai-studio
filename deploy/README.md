# Studio'yu studio.setustu.com üzerinde çalıştırmak

Arayüz, API ve masaüstü güncellemeleri aynı adresten sunulur:

| Adres | Ne |
|---|---|
| `https://studio.setustu.com/` | Studio arayüzü (giriş gerekir) |
| `/giris` | Giriş sayfası |
| `/indir` | Windows ve Mac uygulamasını indirme sayfası (giriş gerekmez) |
| `/api/*` | API (oturum çerezi gerekir) |
| `/guncelleme/*` | Masaüstü güncelleme dosyaları (giriş gerekmez) |

Masaüstü uygulaması bu adresi açan ince bir kabuktur. Yeni sürüm yayımlandığında Windows uygulaması kendini günceller.

## Sunucudaki düzen

Sunucuda (Ubuntu 24.04) diğer siteler de çalışıyor. 80 ve 443 portlarını `/opt/stacks/core` altındaki Nginx Proxy Manager (NPM) tutuyor. Her uygulama `proxy` Docker ağında bir konteyner olarak duruyor. Studio da bu düzene uyar:

- `/opt/stacks/setustu-studio/compose.yaml`: iki servis. `setustu-studio` uygulamanın kendisidir, `setustu-kum` skill betiklerini çalıştırır. Dışarıya port açılmaz.
- `setustu-kum` (kaynağı `deploy/kum/`): ağı, veri birimi ve sırrı yoktur, kök dosya sistemi salt okunurdur. Studio yalnız işin dosyalarını ve skill klasörünü bir Unix soketinden yollar, değişen dosyaları geri alır. Betikler yetkisiz kullanıcıyla ve süre, bellek, disk sınırıyla sırayla çalışır; her çalıştırmadan sonra alan temizlenir. Kum havuzu durursa Studio çalışmaya devam eder, ajan betiği çalıştıramadığını bildirir.
- Konteynerin içinde iki süreç çalışır. Studio sunucusu (arayüz ve API) `8787` portunu, model geçidi (Claude ve ChatGPT oturumları) konteyner içinde `127.0.0.1:8317` adresini dinler.
- Veriler `setustu-studio_studio-data` adlı Docker biriminde (`/data`) tutulur: kullanıcılar, işler, hafıza ve CLI oturumları.
- Masaüstü paketleri `/opt/stacks/setustu-studio/guncelleme` klasöründe durur ve konteynere salt okunur bağlanır.
- NPM, `studio.setustu.com` adresini `setustu-studio:8787` adresine yönlendirir ve SSL sertifikasını kendisi alır.
- Mesajlaşmanın adresi `mesaj.setustu.com` aynı konteynere, aynı ayarlarla yönlendirilir (`MESSENGER_URL`). O adreste yalnız mesajlaşma ve giriş açılır.

## 1. Sürümü yolla

Bu adım bilgisayarında, repo kökünde çalışır:

```bash
deploy/deploy.sh root@<sunucu> -i ~/.ssh/id_ed25519_setustu
```

Betik sırayla şunları yapar:

1. Arayüzü derler ve sunucuyu paketler.
2. Paketi `/opt/stacks/setustu-studio/app` klasörüne yollar.
3. İmajı sunucuda derler, konteyneri yeniler ve sağlık denetimini bekler.

Betik verilere dokunmaz. Güncellemek için aynı komutu yeniden çalıştırmak yeterli.

## 2. NPM'de yönlendirmeyi ekle (bir kez)

NPM yönetim paneli yalnız sunucunun kendisinden açılır. Bilgisayarından bir tünel aç:

```bash
ssh -i ~/.ssh/id_ed25519_setustu -L 8181:127.0.0.1:81 root@<sunucu>
```

Tünel açıkken tarayıcıda `http://localhost:8181` adresine gir ve **Hosts > Proxy Hosts > Add Proxy Host** ekranında şunları gir:

- Domain Names: `studio.setustu.com`
- Scheme: `http`, Forward Hostname: `setustu-studio`, Forward Port: `8787`
- Websockets Support: açık
- SSL sekmesi: "Request a new SSL Certificate", "Force SSL" ve "HTTP/2 Support" açık

Masaüstü paketleri 120 MB civarında. İndirmeler yavaş bağlantıda yarıda kesilmesin diye **Advanced** sekmesine şunu ekle:

```nginx
proxy_read_timeout 300s;
proxy_buffering off;
```

## 3. Kullanıcı aç

Kayıt sayfası yok. Kullanıcıları sunucuda sen açarsın. Parola en az 10 karakter olmalı ve iki kez sorulur, ekranda görünmez.

```bash
ssh -t -i ~/.ssh/id_ed25519_setustu root@<sunucu> docker exec -it setustu-studio node /app/server/create-user.mjs ad@setustu.com
```

- Kullanıcıları listelemek için e-posta yerine `--liste` yaz.
- Kullanıcı silmek için `--sil ad@setustu.com` yaz.
- Var olan bir kullanıcıyı yeniden eklemek parolasını değiştirir ve o kullanıcının açık oturumlarını kapatır.

## 4. Claude ve ChatGPT girişleri

Model geçidi, konteynerdeki CLI oturumlarını kullanır. Girişleri bir kez yap. Oturumlar veri biriminde kalır ve konteyner yenilense de silinmez.

```bash
ssh -t -i ~/.ssh/id_ed25519_setustu root@<sunucu> docker exec -it -e CLAUDE_CONFIG_DIR=/data/home/.setustu-claude setustu-studio claude auth login
```

```bash
ssh -t -i ~/.ssh/id_ed25519_setustu root@<sunucu> docker exec -it setustu-studio codex login --device-auth
```

Bağlantıyı Studio'da Ayarlar > Sunucu bölümünden sına.

### Yerel modeller (Ollama)

Kullanıcı kendi bilgisayarındaki Ollama modellerini de seçebilir. Sunucuda ek kurulum gerekmez.

- Masaüstü uygulamasında Ayarlar > Yerel modeller bölümü Ollama'yı denetler, model indirir ve siler. Ollama kurulu değilse indirme sayfasını açar.
- Uygulama açıkken yüklü modeller sunucuya bildirilir. Model seçicide "Bu bilgisayarda (yerel)" grubunda `yerel/<ad>` olarak görünür ve yalnız o kullanıcıya listelenir.
- Yerel model seçilen bir işte ajan sunucuda çalışır. Her model isteği köprüyle masaüstü uygulamasına, oradan `127.0.0.1:11434` adresindeki Ollama'ya gider; yanıt parça parça geri akar.
- Uygulama kapanırsa ya da model silinirse iş "masaüstü uygulaması açık değil" hatasıyla durur.

### Komut satırı (setustu)

`deploy.sh` her dağıtımda CLI'ı da derler ve `/cli/setustu.mjs` adresine koyar; ayrı bir yayın adımı yok. Kurulum ve komutlar `apps/cli/README.md` ile `/indir` sayfasında. CLI cihaz koduyla girer: terminal kodu yazar, kullanıcı Studio'da `/cihaz` sayfasında onaylar, CLI 30 günlük bir anahtar alıp `Authorization: Bearer` ile çalışır.

## 5. Masaüstü sürümü yayımla

Yeni sürümde önce `apps/desktop/package.json` içindeki `version` alanını artır. Ardından paketleri üret:

```bash
pnpm --filter @setustu/desktop dist:win
```

```bash
pnpm --filter @setustu/desktop dist:mac
```

Son olarak paketleri sunucuya yolla:

```bash
deploy/publish-release.sh root@<sunucu> -i ~/.ssh/id_ed25519_setustu
```

Betik önce paketleri, en son `latest.yml` ve `latest-mac.yml` dosyalarını yollar. Böylece uygulamalar yarım yüklenmiş bir sürümü görmez. Açık uygulamalar yeni sürümü 4 saatte bir denetler. Ayarlar > Uygulama bölümündeki "Güncellemeleri denetle" düğmesiyle hemen de denetletilebilir.

## 6. Yedekler

Yedekler kendi kendine çalışır; kimsenin günlük bir şey yapması ya da log okuması gerekmez. Bir şey ters giderse Studio, yöneticilere kenar çubuğunda kırmızı bir uyarı gösterir. Ayrıntı Ayarlar > Yedekler bölümündedir.

Her gece 03:40 UTC'de (Türkiye saatiyle 06:40) şunlar olur:

1. Veri biriminin yedeği alınır. Sürüm dosyaları, geçici dosyalar ve Claude/ChatGPT oturumları dışında her şey yedeğe girer, ileride eklenen yeni veri dosyaları da. Oturumlar anahtar taşıdığı için dışarıda bırakıldı; kaybolurlarsa Ayarlar'dan yeniden bağlanır.
2. Alınan yedek hemen canlıya dokunmadan açılıp denetlenir. Denetimden geçmeyen yedek başarısız sayılır.
3. Yedek şifrelenip Google Drive'daki `setustu-studio-yedek` klasörüne yollanır. Drive'daki dosyanın sağlama değeri sunucudakiyle karşılaştırılır.
4. Eskiler temizlenir, ama yalnız o gece her şey başarılıysa. Sunucuda 14 günden eskiler silinir, en yeni 7 yedek her zaman kalır. Drive'da 90 günden eskiler silinir, en az 30 kopya her zaman kalır.

Uygulama şu durumlarda uyarır: son yedek başarısız oldu, son başarılı yedek 26 saatten eski (zamanlayıcı silindiyse ya da sunucu kapalıysa da böyle olur), Drive kopyası kapalı ya da 26 saatten eski. Zamanlayıcı her deploy'da yeniden kurulur. Deploy sonunda son yedeğin durumu da ekrana yazılır.

Şifreyi açan gizli anahtar sunucuda değil, Mac'te `~/.config/setustu-studio/yedek-age.key` dosyasındadır. **Bu dosyanın bir kopyası parola yöneticisinde durmalı.** Anahtar kaybolursa Drive'daki yedekler açılamaz. Sunucuya yalnız açık anahtar konur (`/opt/stacks/setustu-studio/backup.env`).

### Bilgisayardaki kopya

Her gece alınan yedeğin şifreli kopyası uygulamadan da alınabilir. Ayarlar > Yedekler bölümündeki "Son yedeği indir" düğmesi bunu yöneticiye indirir. Masaüstü uygulaması ise açıkken altı saatte bir yeni yedek olup olmadığına bakar ve varsa seçilen klasöre kaydeder. Varsayılan klasör `Belgeler/Setüstü Studio Yedekleri`; aynı bölümdeki "Klasör seç" ile değiştirilir. Klasörde en yeni 30 yedek kalır, klasördeki başka dosyalara dokunulmaz. İnen dosyanın sağlama değeri tutmazsa dosya kaydedilmez. Bilgisayara iki günden uzun süre kayıt yapılmazsa uygulama bunu da uyarı olarak gösterir.

Sunucu bu kopyayı veri biriminde (`yedek/` klasörü) yalnız şifreli olarak tutar. Sunucuda şifreyi çözecek anahtar yoktur. İndirilen bir dosya, Drive'dakiyle aynı anahtarla açılır:

```bash
age -d -i ~/.config/setustu-studio/yedek-age.key -o studio.tar.gz studio-<zaman>.tar.gz.age
```

### Geri yükleme

Drive'daki en yeni yedeği Mac'ten tek komutla denetlemek için:

```bash
deploy/restore-from-drive.sh root@<sunucu> -i ~/.ssh/id_ed25519_setustu
```

Betik yedeği Drive'dan indirir, şifresini Mac'te çözer, sunucuya geçici olarak yollar ve canlıya dokunmadan denetler. Geri yüklemek için aynı komut `GERI_YUKLE=evet` ile çalıştırılır. Belirli bir yedek için `YEDEK=studio-<zaman>` eklenir. Geri yükleme önce o anki verinin yedeğini alır, konteyneri durdurur, verileri değiştirir ve sağlık denetimini bekler. Bu sırada site kısa bir süre kapalı kalır.

Sunucunun kendi klasöründeki (`/opt/backups/setustu-studio/`) bir yedek için sunucuda:

```bash
/opt/stacks/setustu-studio/restore.sh /opt/backups/setustu-studio/studio-<zaman>.tar.gz
```

Sona `--yes` eklenirse geri yükler.

## Bilinen sınırlar

- **Ajanların kod çalıştırma kutusu kapalı.** Bu özellik Docker'a erişim istiyor. Konteynere Docker soketini bağlamak, bu sunucudaki bütün sitelere tam erişim vermek anlamına gelir. Paylaşılan bir sunucuda bu yüzden açılmadı. Ajanlar kod çalıştırmak istediğinde araç hata döner, sohbet ve diğer araçlar çalışır.
- **Mac uygulaması kendini güncelleyemez.** Apple, kendini güncelleyen uygulamalarda Developer ID imzası ister. Şimdiki paket ad-hoc imzalı. Mac kullanıcıları yeni sürümü `/indir` sayfasından kurar.
- **Mac Gatekeeper uyarısı.** Paket Apple'a onaylatılmadığı (notarization) için ilk açılışta "Apple, kötü amaçlı yazılım içermediğini doğrulayamadı" uyarısı çıkar. macOS 15'ten beri sağ tıklayıp Aç demek yetmiyor: uyarı kapatılır, Sistem Ayarları > Gizlilik ve Güvenlik'te Yine de Aç seçilir. Kalıcı çözüm Apple Developer hesabıyla Developer ID imzası ve notarization; bu kendini güncellemeyi de açar.
- **Windows SmartScreen uyarısı.** Kurulum dosyası imzasız olduğu için ilk kurulumda "Windows kişisel bilgisayarınızı korudu" uyarısı çıkar. Ek bilgi, ardından Yine de çalıştır ile geçilir.
- **Ajan tarayıcısı** ayrı bir konteynerde (`setustu-tarayici`) çalışır ve internete yalnız Studio'daki denetimli çıkıştan ulaşır. Masaüstü uygulaması da bu tarayıcıyı gösterir. `playwright-core` güncellenirse `deploy/tarayici/Dockerfile` içindeki sürüm de değişmeli.
