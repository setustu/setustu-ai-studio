# ADR 0005: SETPROJECT entegrasyonu

Durum: Kabul edildi (2026-12-20). Uygulama üç dilimde yapılır.

## Bağlam

SETPROJECT (proje.setustu.com) Setüstü'nün proje ve iş yönetim sistemidir: NestJS API, Next.js web (BFF), PostgreSQL. API yalnız iç ağdan erişilebilir; dışarıya açık uçlar web uygulamasındaki route handler'lar üzerinden vekillenir (örnek: `/api/webhooks/github`). İç kullanıcılar için MFA zorunlu olabilir, müşteri kullanıcıları ayrı türdür ve iç içeriği göremez. SETPROJECT'te imzalı giden webhook altyapısı (`OutboundWebhook`, HMAC-SHA256, outbox ve yeniden deneme) zaten var.

Studio'nun SETPROJECT ile dört konuda birlikte çalışması isteniyor: ortak giriş, görevden iş açma, proje eşleme ve durum bildirimi.

## Kararlar

### 1. Ortak giriş: kimlik sağlayıcı SETPROJECT

- OAuth 2.0 yetkilendirme kodu akışı ve PKCE. Studio istemci, SETPROJECT kimlik sağlayıcı.
- Studio giriş sayfasındaki "SETPROJECT ile giriş" düğmesi `proje.setustu.com/oauth/authorize` adresine yönlendirir. Kullanıcı orada (MFA dahil) giriş yapar ve her girişte "Studio'ya devam et" ile onaylar; kalıcı izin kaydı tutulmaz.
- Kod 60 saniye geçerli, tek kullanımlık ve hash'li saklanır. Studio sunucusu kodu istemci sırrıyla `/api/oauth/token` üzerinden değiştirir ve kullanıcı bilgisini alır: `sub`, e-posta, ad, tür, roller.
- Yalnız `INTERNAL` kullanıcılar girer. `CLIENT` hesabı her durumda reddedilir. SETPROJECT'te Owner olan Studio'da yönetici olur, diğerleri normal kullanıcı (2027-01-02'ye kadar Administrator da yönetici oluyordu). Yöneticilik Studio'da kendiliğinden geri alınmaz; son yöneticinin kilitlenmemesi için Ayarlar > Kullanıcılar'dan elle alınır.
- Studio kullanıcıyı `sub` ile bağlar. İlk girişte aynı e-postalı mevcut Studio hesabı varsa ona bağlanır, yoksa hesap açılır. SETPROJECT ile açılan Studio oturumu 12 saat sürer; SETPROJECT'te askıya alınan kişi en geç bu sürede düşer ve yeniden giremez. CLI oturumları (30 gün) bu sınırın dışındadır.
- Studio'nun parolalı girişi yedek olarak kalır. SETPROJECT ile açılan hesabın parolası yoktur; gerekirse yönetici parola atar.
- Studio tarafı: `SETPROJECT_URL`, `SETPROJECT_CLIENT_ID`, `SETPROJECT_CLIENT_SECRET` (sunucudaki `studio.env`); dönüş adresi `<PUBLIC_URL>/api/auth/setproject/callback`. SETPROJECT tarafı: `STUDIO_OAUTH_CLIENT_ID`, `STUDIO_OAUTH_CLIENT_SECRET`, `STUDIO_OAUTH_REDIRECT_URI`.
- CLI'ın cihaz koduyla girişi değişmez: onay sayfası Studio oturumunu kullanır, o oturum da SETPROJECT ile açılmış olabilir.

### 1a. İşi yalnız yönetici başlatır (2027-01-02)

- Araç kullanan iş (`work`) yalnız yöneticiye açıktır. Üye araçsız sohbeti (`chat`), mesajlaşmayı ve toplantıyı kullanır.
- Kural sunucudadır: bütün işler `openJob` ile açılır, her çalıştırma `run` içinde yeniden sınanır (`apps/server/src/app.ts`). Doğrudan iş, sohbetteki iş kartı, toplantı kartı, zamanlanmış görev ve yayın akışları aynı kapıdan geçer.
- Sunucudaki tarayıcı (panelde elle kullanım ve sayfa çekme) da yalnız yöneticiye açıktır. Üyede Tarayıcı sekmesi görünmez.
- Üye eski işini okur, siler ya da sohbete çevirerek sürdürür; iş modunda sürdüremez.
- Yöneticiliği alınan kişinin zamanlanmış görevleri ilk vadesinde duraklar. Sosyal medya görevleri de duraklar; başka bir yönetici hesabı yeniden açınca görevin sahibi olur. Haber ve blog akışı sürer, işleri sahipsiz açılır ve yöneticiye görünür.
- O anda çalışan iş kendiliğinden durmaz. Sahibi onu durdurabilir ve onay isteğini reddedebilir; onaylayamaz, yetki düzeyini artıramaz.

### 2. Proje eşleme

- Studio projesine isteğe bağlı `setproject` alanı eklenir: SETPROJECT proje kimliği ve kodu (ör. `ESN-WMS`).
- Studio proje ayarlarında, kullanıcının SETPROJECT'te erişebildiği projeler listelenir ve biri seçilir.
- Eşlenmemiş bir projeden görev gelirse Studio aynı adla bir proje açar ve onu eşler.

### 3. Görevden iş açma

- SETPROJECT'te iş kaleminde "Studio'da çalıştır" eylemi olur (iş kalemini düzenleme yetkisi olan iç kullanıcılar). Kullanıcı isteğe bağlı bir yönerge ve katman seçer.
- SETPROJECT bir `StudioRun` kaydı açar ve isteği outbox üzerinden imzalı olarak Studio'ya gönderir (`work_item.studio_requested`). Böylece mevcut yeniden deneme ve imza düzeni kullanılır.
- Studio imzayı doğrular, isteyen kişinin bağlı Studio hesabını bulur, eşlenmiş projede işi açar. Bağlı hesap yoksa iş açılmaz ve SETPROJECT'te "Önce Studio'ya SETPROJECT ile giriş yap" uyarısı görünür.
- Müşterinin portaldan açtığı görevler de gönderilebilir. Gönderirken "Bu görevi müşteri açtı, kişisel veri içerebilir; içerik yapay zeka modellerine gönderilecek" uyarısı onaylanır.

### 4. Durum bildirimi

- Studio işin durum değişikliklerini (başladı, onay bekliyor, bitti, başarısız, durduruldu) imzalı olarak SETPROJECT'e bildirir.
- SETPROJECT `StudioRun` durumunu günceller, iş kalemine iç görünürlüklü (müşteriye kapalı) yorum yazar ve isteyen kişiye mevcut bildirim modülüyle bildirim gönderir. Yorumda özet, değişen dosyalar ve Studio bağlantısı olur.
- İş kaleminin durumu otomatik değişmez; bunu insan yapar.

### Güvenlik

- İki yönde ayrı imza sırları; OAuth istemci sırrı ayrı. Sırlar Studio'da sunucu ayarlarında, SETPROJECT'te şifreli alanda durur; hiçbir log'a, commit'e ya da yanıta yazılmaz.
- İmzalı isteklerde zaman damgası ve teslim kimliği olur; 5 dakikadan eski ya da daha önce görülmüş teslimat reddedilir.
- Studio'dan SETPROJECT'e dönen içerik her zaman `INTERNAL` görünürlükle yazılır.
- Yetki kontrolü iki tarafta da sunucudadır: SETPROJECT, isteyenin iş kalemine erişimini; Studio, bağlı hesabın projeye erişimini denetler.

## Dilimler

1. Ortak giriş (iki taraf). Önkoşul: diğer iki dilim kullanıcı bağını kullanır.
2. Proje eşleme ve görevden iş açma.
3. Durum bildirimi.

Her dilim kendi testleri ve ayrı yayın onayıyla gelir. SETPROJECT tarafında her dilim önce o deponun `docs/architecture` belgelerine işlenir; yayın SETPROJECT runbook'una göre (önce şifreli yedek) yapılır.

## Sonuçlar

- Studio'ya giriş SETPROJECT'in kullanılabilirliğine bağlanır; parolalı giriş bu riski karşılar.
- SETPROJECT'e yeni bir dış uç ailesi (`/oauth/*`, `/api/integrations/studio/*`) eklenir; bu uçlar web üzerinden API'ye vekillenir ve route envanteri testine girer.
- Müşteri verisi model sağlayıcılarına gidebilir; bu bilinçli bir seçimdir ve gönderim anında uyarıyla onaylanır.

## Geri dönüş

Studio'da `SETPROJECT_*` ayarları boşaltılınca düğme ve uçlar kapanır, parolalı giriş sürer. SETPROJECT'te `StudioRun` ve OAuth tabloları kullanılmaz hale gelir; veri silinmez.
