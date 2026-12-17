# Studio'yu studio.esensogutma.com üzerinde çalıştırmak

Arayüz, API ve masaüstü güncellemeleri aynı adresten sunulur:

| Adres | Ne |
|---|---|
| `https://studio.esensogutma.com/` | Studio arayüzü (giriş gerekir) |
| `/giris` | Giriş sayfası |
| `/indir` | Windows ve Mac uygulamasını indirme sayfası (giriş gerekmez) |
| `/api/*` | API (oturum çerezi gerekir) |
| `/guncelleme/*` | Masaüstü güncelleme dosyaları (giriş gerekmez) |

Masaüstü uygulaması bu adresi açan ince bir kabuktur. Yeni sürüm yayımlandığında Windows uygulaması kendini günceller.

## Sunucudaki düzen

Sunucuda (Ubuntu 24.04) diğer siteler de çalışıyor. 80 ve 443 portlarını `/opt/stacks/core` altındaki Nginx Proxy Manager (NPM) tutuyor. Her uygulama `proxy` Docker ağında bir konteyner olarak duruyor. Studio da bu düzene uyar:

- `/opt/stacks/setustu-studio/compose.yaml`: tek servis, `setustu-studio` konteyneri. Dışarıya port açılmaz.
- Konteynerin içinde iki süreç çalışır. Studio sunucusu (arayüz ve API) `8787` portunu, model geçidi (Claude ve ChatGPT oturumları) konteyner içinde `127.0.0.1:8317` adresini dinler.
- Veriler `setustu-studio_studio-data` adlı Docker biriminde (`/data`) tutulur: kullanıcılar, işler, hafıza ve CLI oturumları.
- Masaüstü paketleri `/opt/stacks/setustu-studio/guncelleme` klasöründe durur ve konteynere salt okunur bağlanır.
- NPM, `studio.esensogutma.com` adresini `setustu-studio:8787` adresine yönlendirir ve SSL sertifikasını kendisi alır.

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

- Domain Names: `studio.esensogutma.com`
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
ssh -t -i ~/.ssh/id_ed25519_setustu root@<sunucu> docker exec -it setustu-studio node /app/server/create-user.mjs ad@esensogutma.com
```

- Kullanıcıları listelemek için e-posta yerine `--liste` yaz.
- Kullanıcı silmek için `--sil ad@esensogutma.com` yaz.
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

`deploy.sh` yedek betiklerini her sürümde `/opt/stacks/setustu-studio/` klasörüne yollar. Sunucuda her gece 03:40 UTC'de (Türkiye saatiyle 06:40) şu satır çalışır:

```text
40 3 * * * /opt/stacks/setustu-studio/backup.sh >> /var/log/setustu-studio-backup.log 2>&1 # setustu-studio-backup
```

Yedeğe giren dosyalar: kullanıcılar (`auth.json`), iş kayıtları (`state/`), iş dosyaları (`jobs/`), hafıza, ayarlar ve arama dizini. Arama dizini çalışırken alınan tutarlı bir kopyadır. Masaüstü sürüm dosyaları, geçici dosyalar ve Claude/ChatGPT oturumları yedeğe girmez. Oturumlar anahtar taşıdığı için dışarıda bırakıldı; kaybolurlarsa Ayarlar'dan yeniden bağlanır.

Arşivler `/opt/backups/setustu-studio/` klasöründe durur ve yalnız root okuyabilir. Her arşivin yanında bir `.sha256` dosyası vardır. 14 günden eski arşivler silinir.

Bir arşivi canlı veriye dokunmadan denetlemek için:

```bash
/opt/stacks/setustu-studio/restore.sh /opt/backups/setustu-studio/studio-<zaman>.tar.gz
```

Bu komut sağlama toplamını, bütün JSON kayıtlarını ve arama dizininin bütünlüğünü denetler. Geri yüklemek için sona `--yes` eklenir. Betik önce o anki verinin yedeğini alır, konteyneri durdurur, yedeklenen dosyaları arşivdekilerle değiştirir ve sağlık denetimini bekler. Bu sırada site kısa bir süre kapalı kalır.

Her yedek ayrıca şifrelenip Google Drive'daki `setustu-studio-yedek` klasörüne kopyalanır. Ayar `/opt/stacks/setustu-studio/backup.env` dosyasındadır: `BACKUP_RCLONE_REMOTE=gdrive:setustu-studio-yedek` ve `BACKUP_AGE_RECIPIENT` (age açık anahtarı). Arşiv sunucudan ancak şifrelenerek çıkar; anahtar tanımlı değilse uzak kopya atlanır. Drive'daki kopyalar silinmez, gerekirse elle temizlenir.

Şifreyi açan gizli anahtar sunucuda değil, Mac'te `~/.config/setustu-studio/yedek-age.key` dosyasındadır. Bu dosyanın bir kopyası parola yöneticisinde durmalı. Anahtar kaybolursa Drive'daki yedekler açılamaz. Drive'daki bir yedeği açmak için:

```bash
age -d -i ~/.config/setustu-studio/yedek-age.key -o studio.tar.gz studio-<zaman>.tar.gz.age
```

Açılan arşiv sunucuya kopyalanıp `restore.sh` ile denetlenir ve geri yüklenir.

## Bilinen sınırlar

- **Ajanların kod çalıştırma kutusu kapalı.** Bu özellik Docker'a erişim istiyor. Konteynere Docker soketini bağlamak, bu sunucudaki bütün sitelere tam erişim vermek anlamına gelir. Paylaşılan bir sunucuda bu yüzden açılmadı. Ajanlar kod çalıştırmak istediğinde araç hata döner, sohbet ve diğer araçlar çalışır.
- **Mac uygulaması kendini güncelleyemez.** Apple, kendini güncelleyen uygulamalarda Developer ID imzası ister. Şimdiki paket ad-hoc imzalı. Mac kullanıcıları yeni sürümü `/indir` sayfasından kurar.
- **Mac Gatekeeper uyarısı.** Paket Apple'a onaylatılmadığı (notarization) için ilk açılışta "Apple, kötü amaçlı yazılım içermediğini doğrulayamadı" uyarısı çıkar. macOS 15'ten beri sağ tıklayıp Aç demek yetmiyor: uyarı kapatılır, Sistem Ayarları > Gizlilik ve Güvenlik'te Yine de Aç seçilir. Kalıcı çözüm Apple Developer hesabıyla Developer ID imzası ve notarization; bu kendini güncellemeyi de açar.
- **Windows SmartScreen uyarısı.** Kurulum dosyası imzasız olduğu için ilk kurulumda "Windows kişisel bilgisayarınızı korudu" uyarısı çıkar. Ek bilgi, ardından Yine de çalıştır ile geçilir.
- **Ajan tarayıcı paneli** masaüstündeki yerel tarayıcıya bağlanıyordu. Uzak sunucuda bu panel çalışmaz.
