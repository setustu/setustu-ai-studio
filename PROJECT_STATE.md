# Proje Durumu

## Project | Studio geçiş sekmesi (2027-01-02) · yerelde commit edildi, PR açılmadı
- Kullanıcı isteği: başlıkta iki uygulama arasında geçiş. Şimdilik basit bağlantı.
- `/api/auth/me` girişli kişiye `setprojectUrl` verir (mevcut `SETPROJECT_URL`; yeni ayar yok). Ayrı mesajlaşma adresinde ve SETPROJECT bağlı değilken sekme çıkmaz.
- Dosyalar: `apps/server/src/auth.ts` ve testi; web'de `app-switch.tsx` (yeni), `use-can-work.ts` (`useMe`), `page-shell`, `studio-app`, `settings-app`, `sidebar`, `lib/api.ts`. Geniş ekranda üst çubukta, dar ekranda yan menüde.
- Masaüstü uygulamasında "Project" tarayıcıda açılır (dış adres kuralı zaten böyle).
- Doğrulamalar: tsc temiz; sunucu 269 (5 Postgres testi atlandı), web 29 geçti. Dışa aktarım derlendi, uydurma hesapla 1280, 1024 ve 375 genişlikte bakıldı.
- Denenmedi: canlı ortam, masaüstü uygulaması.
- Sıradaki adım: kullanıcı onayıyla PR, birleştirme ve yayın.

## İşi yalnız yönetici başlatır (2027-01-02) · PR'da, yayımlanmadı
- Kullanıcı isteği: dosya, tarayıcı ve terminal kullanan işleri yalnız yöneticiler açsın. Karar ve kurallar: `docs/adr/0005-setproject-entegrasyonu.md` §1a.
- Sunucu: bütün işler `openJob` ile açılır, her çalıştırma `run` içinde yeniden sınanır. Üye sohbet açar, eski işini sohbete çevirerek sürdürür, eski zamanlanmış görevini duraklatır ya da siler. Ekip sohbetinde üyeye iş kartı çıkmaz. Yöneticiliği alınan kişi bekleyen onayı veremez, yetki düzeyini artıramaz. Sunucudaki tarayıcı üyeye kapalı (kullanıcı kararı).
- Dosyalar: `apps/server/src/{app,owner,schedules}.ts`, `messenger/{engine,persona}.ts`, yeni `work-gate.test.ts`; web'de `use-can-work.ts` (yeni), `studio-app`, `sidebar`, `catalog-app`, `projects-app`, `schedules-app`, `messenger/chat.tsx`, `lib/api.ts`; `packages/shared/src/client.ts` (iş açma ve mesaj gönderme sunucunun hata metnini gösterir).
- Doğrulamalar: tsc temiz; sunucu 269 (5 Postgres testi atlandı), web 29, shared 4, agent 55, gateway 31, desktop 33, cli 5, skills 5 geçti. Web yayın derlemesi alındı. Üye ve yönetici ekranları yerelde uydurma hesaplar ve sahte modelle denendi.
- Denenmedi: canlı ortam, Postgres, masaüstü uygulaması, telefon genişliği.
- Yayından önce: yönetici olmayanların süren işi ve açık zamanlanmış görevi var mı bakılır. Yöneticiliği alınacak hesaplar Ayarlar > Kullanıcılar'dan elle indirilir; o anda çalışan işleri kendiliğinden durmaz.
- Sıradaki adım: PR incelenir; birleştirme ve yayın kullanıcı onayıyla.

## Blog akışı: pazartesi de makale (2026-12-28) · canlıda
- Kullanıcı isteği: haftada 5 makale, pazartesi de çıksın.
- Yazı günlerinde pazartesi seçilebilir. Konular yine pazartesi sabahı belirlenir; o günün makalesi konu listesi gittikten en erken bir saat sonra başlar (liste geç giderse makale de gecikir). Elle yenilenen plan da pazartesiyi kapsar. 5 ve üstü günde konular dört alanın hepsini kapsar.
- Dosyalar: `packages/shared/src/blog.ts`, `apps/server/src/blog/{store,runner,flow,checks}.ts` ve testi, `apps/web/components/studio/blog-app.tsx`.
- Doğrulama: tsc temiz (yedi paket); sunucu 260 (5 Postgres testi atlandı), web 29, shared 4 geçti.
- Yayın: 28 Aralık 21.50 dolayında, kullanıcı onayıyla; süren iş yoktu, yedek 18.47 UTC, geri dönüş imajı `setustu-studio:onceki-pazartesi`.
- İlk deneme Studio'yu kısa süre kapattı: depo tek başına klonlanmıştı, yanında skill depoları olmadığı için paket skill'siz çıktı ve sunucu açılmadı. Eski imaja dönüldü, skill'ler canlı imajdan alınıp yeniden yüklendi (dosya listesi eskisiyle aynı, 91 skill ve 37 uzman). `bundle.mjs` artık skill grubu bulamazsa durur.
- Pazartesi canlıda işaretlendi (gün listesi 1-5), sitedeki haftalık sınır 5. 28 Aralık makalesi yedek konudan elle başlatıldı ve yayımlandı: https://setustu.com/tr/blog/erp-e-ticaret-entegrasyonu (EN `erp-ecommerce-integration`); iki dilde okundu, iddialar kaynaklarla ayrıca karşılaştırılmadı.
- Sıradaki adım: 4 Ocak Pazartesi 09.00 konu listesi ve 10.00 makalesi ilk kez aynı gün çalışacak; kontrol edilir.

## Set'in posta kutuları (2026-12-27) · canlıda, commit edildi
- Kullanıcı isteği: Set `set@setustu.com` adresine gelen mailleri onayla yanıtlasın, `hello@setustu.com` kutusundaki önemli mailleri haber versin. Karar ve kurallar: `docs/adr/0008-posta-kutulari.md`.
- Yeni: `apps/server/src/inbox/` (süzgeç, IMAP, kayıt, akış, uçlar ve testleri), `apps/web/components/messenger/mail-card.tsx`, `apps/web/components/studio/inbox-panel.tsx`. Değişen: `mail/mailer.ts` (`sendReply`), `messenger/{engine,store}.ts`, `app.ts`, `main.ts`, `packages/shared/src/{messenger,client}.ts`, `chat.tsx`, `state.ts`, `settings-app.tsx`, `mail-panel.tsx`, `AGENTS.md`. Yeni paketler: `imapflow`, `mailparser`.
- Doğrulamalar: tsc (shared, server, web, cli, desktop) temiz; sunucu 259 geçti (5 Postgres testi atlandı), web 29, shared 4. Dışa aktarım derlendi, sunucu paketi derlenip açıldı ve kutu bağladı.
- Yerelde uydurma maillerle, sahte IMAP ve yerel SMTP yakalayıcısıyla denendi: kutu ekleme, yanlış şifre, yanıt kartı, düzeltme, gönderme, haber kartı, taslak, özet; 390 ve 1235 genişlikte. İzlenen kutuya yalnız okuma komutları gitti.
- Gerçek modelle uydurma mailler: 15 çağrı, yaklaşık 25 bin giriş tokenı. Yönlendirme maili karta düşmedi. İlk taslaklarda "ekibe ilettik" ve addan cinsiyet tahmini görüldü; talimat düzeltilince üç mailde yinelenmedi.
- Denenmedi: gerçek Hostinger kutusu, canlı ortam, gerçek telefon, bildirim, Postgres.
- Bilinen riskler: `pnpm audit`, `mailparser` üzerinden gelen `domutils` için 6 bulgu gösterir; açıklı HTML çevirisi kullanılmıyor. Süzgeç her gizli maili yakalayamayabilir.
- Yayın: 27 Aralık 18.00, kullanıcı onayıyla (`d64505f`). Sağlık denetimi geçti, sayfalar 200, oturumsuz API 401, sunucu Hostinger'ın IMAP ve SMTP adreslerine ulaşıyor. Geri dönüş imajı `setustu-studio:onceki-posta`, yedek 14.59 UTC. GitHub'a gönderildi.
- Yayın iki işi yarıda kesti: onay bekleyen "setustu.com Türkçe metin inceleme raporu" ve yayın sırasında başlayan 18.00 haber turu. Kayıtları duruyor, işe mesaj yazınca sürer. Yayından önce `needs_approval` da süren iş sayılmalı, saat başındaki zamanlanmış işler beklenmeli.
- Sıradaki adım: kullanıcı `set@` kutusunu açar, iki kutunun şifresini Ayarlar > Posta kutuları'nda kendisi yazar. Sitenin gizlilik metnine mailin yapay zekâ servisine gittiği eklenmeli.

## proje.setustu.com bağlantısı: ekip liderleri şirket verisini okur (2026-12-27) · canlıda, commit edildi
- Kullanıcı isteği: ekip liderleri müşteri sayısı gibi bilgileri SETPROJECT'ten bilsin. Karar ve kurallar: `docs/adr/0007-uygulamalar-arasi-bilgi.md`.
- Studio: `apps/server/src/setproject-data.ts` (yeni; anahtar, MCP istemcisi) ve testi, `auth.ts` (`?baglan=1`, `/api/setproject`), `app.ts`, `messenger/engine.ts`, `packages/shared/src/{schemas,client}.ts`, `apps/web/components/studio/setproject-field.tsx` (Studio Ayarlar > Hafıza ve Mesajlar > Ayarlar).
- SETPROJECT tarafı ayrı depoda: `setustu-project`, dal `claude/studio-mcp`, `.claude/worktrees/studio-mcp`.
- Doğrulamalar: tsc (shared, server, web, cli, desktop) temiz; sunucu 238 geçti (5 Postgres testi atlandı), web 29, shared 4; dışa aktarım derlendi.
- İki uygulama yerelde yan yana, uydurma verilerle denendi: bağlama, MFA, izin, dönüş, telefon genişliğinde ayar ve soru, bağlantıyı kaldırma (SETPROJECT'teki anahtar da silindi).
- Gerçek modelle üç soru (5 çağrı, yaklaşık 41 bin giriş tokenı): müşteri sayısı ve proje durumları doğru geldi. Görev açma ve telefon isteğini yapamayacağını söyledi.
- Denenmedi: canlı ortam, gerçek hesap, gerçek veri, toplantıda gerçek modelle okuma (sahte modelle test edildi).
- Yayın: 27 Aralık, kullanıcı onayıyla; SETPROJECT `503046a`, Studio `6f9e567`. Geri dönüş imajı `setustu-studio:onceki-setproject-veri`.
- Sıradaki adım: kullanıcı Studio > Ayarlar > Hafıza'da bir kez "Bağla"ya basar.

## Ajan mesajlaşma, 4. aşama: toplantılar, hafıza kartı, şirket bilgileri (2026-12-27) · canlıda, commit edildi
- Toplantı: konu ve 2-5 ekip lideri. Açılışta herkes sırayla konuşur; sonra adı anılan, ad yoksa konuya en yakın kişi yanıtlar. "Herkes söz alsın" ve "Bitir" düğmeleri var. Bitince SetGenie özeti ve iş kartlarını yazar; iş yalnız "Başlat" ile açılır.
- Hafıza kartı (`propose_memory`): rapordaki bilgi, kullanıcı kartta "Kaydet"e basınca hafızaya yazılır. Neden: Lovela kullanıcıdan cümleyi elle yazmasını istemişti. Etiketle kayıt yine yalnız kullanıcının kendi sözünden yapılır.
- Şirket bilgileri: Mesajlar > Ayarlar ve Studio Ayarlar > Hafıza'daki metin, bütün sohbet ve işlerde sistem metnine girer (`company.json`, hafıza dosyasının yanında).
- Yeni dosyalar: `apps/server/src/{company,messenger/meeting}.ts` ve testleri, `apps/web/components/messenger/new-meeting.tsx`, `apps/web/components/studio/company-field.tsx`, `docs/adr/0007-uygulamalar-arasi-bilgi.md`.
- Doğrulamalar: tsc (shared, server, web, cli, desktop) temiz; sunucu 234 geçti (5 Postgres testi atlandı), web 29, shared 4; dışa aktarım derlendi. Chrome'da 360 ve 1440 genişlikte toplantı açma, konuşma, bitirme, iş başlatma, silme, hafıza kartı ve şirket bilgisi çalıştı.
- Gerçek modelle: üç kişilik toplantı, iki mesaj, özet ve hafıza denemesi 9 çağrı, yaklaşık 44 bin giriş tokenı. Şirket bilgisi girilince "Kaç müşterimiz var?" doğru yanıtlandı.
- Denenmedi: gerçek telefon, toplantıdan gelen bildirim, Postgres.
- Yayın: 27 Aralık, kullanıcı onayıyla; süren iş yoktu, sağlık denetimi geçti. Geri dönüş imajı `setustu-studio:onceki-toplanti`.
- GitHub'a gönderildi (`27bd961`).

## Ajan mesajlaşma, 3. aşama ve yeni giriş ekranı (2026-12-27) · canlıda, commit edildi
- Departman sohbeti: Sohbetler ekranında Kişiler / Departmanlar seçimi. 8 departmanın ortak sohbetini ekip lideri yanıtlar. Oradan açılan iş, departmanın uzman ajanlarını alt adım olarak çalıştırır; raporları sohbete ve Studio'daki iş akışına düşer.
- Dosyalar: `apps/server/src/specialists.ts` (yeni), `apps/server/src/{app,jobs,main,persistence}.ts`, `apps/server/src/messenger/`, `packages/shared/src/{chiefs,messenger,schemas}.ts`, `packages/skills/src/index.ts`, `packages/agent/src/loop.ts` (araç kendi model kullanımını bildirebilir), `apps/web/components/messenger/`, `apps/web/components/studio/{job-view.ts,feed.tsx}`, `apps/cli/src/stream.ts`, `apps/desktop/scripts/bundle.mjs` (uzman tanımları pakete girer).
- Kayıt: işe `department` alanı eklendi (dosyada isteğe bağlı, Postgres'te yeni boş kolon). Postgres testleri çalıştırılmadı.
- Giriş ekranı kullanıcının iki görseliyle: `giris-dikey.webp` (telefon, dik tablet), `giris-yatay.webp` (geniş ekran). `cin.webp` kaldırıldı.
- Ekrandaki "şef" sözü "ekip lideri" oldu (kullanıcı isteği); Studio kataloğundaki adlar da değişti.
- Gerçek modelle: üç uydurma sloganlık iş iki uzmanla 75 saniye sürdü, yaklaşık 249 bin giriş tokenı harcadı. Lider, çalışmamış uzmanın ağzından söz uydurmadı.
- Yayın: 27 Aralık, kullanıcı onayıyla; süren iş yoktu. Sağlık denetimi geçti, sunucu 91 skill ve 37 uzman yükledi. Yeni giriş ekranı ve görselleri 200, oturumsuz API 401, `noindex` duruyor. Canlıda gerçek hesapla departman sohbeti denenmedi. Geri dönüş imajı `setustu-studio:onceki-departman`.
- Canlıda, commit edildi (27 Aralık, kullanıcı kararı; geri dönüş imajı `setustu-studio:onceki-setgenie`): "Cin" kişisinin görünen adı her yerde SetGenie. Kimliği (`cin`) ve dosya adları değişmedi, eski sohbetler korunur. Sunucu 222, shared 4, web 28 test ve tip denetimi geçti (5 Postgres testi atlandı).
- Sıradaki adım: GitHub'a gönderme onayı, sonra 4. aşama (toplantılar).

## Ajan mesajlaşma, 2. aşama (2026-12-27) · canlıda, commit edildi
- Kapsam: telefona kurulum (Android, iPhone), bildirim, şeflerin kendiliğinden yazması, açık cihazlar ve uzaktan çıkarma, isteğe bağlı ayrı adres, arama motorlarına kapalılık.
- Dosyalar: `apps/server/src/messenger/{webpush,notify,engine,routes,store,persona}.ts`, `apps/server/src/{app,auth,main,static,watch}.ts`, `packages/shared/src/{messenger,client}.ts`, `apps/web/components/messenger/{push.ts,settings.tsx,messenger-app.tsx,use-messenger.ts}`, `apps/web/public/sw.js`, `apps/web/app/mesajlar.webmanifest/`, `apps/web/public/brand/mesajlar/`.
- Kendiliğinden gelenler: zamanlanmış görevin onayı ve raporu (ilgili şef), duran yayın, yedek ve hesap bağlantısı (Hope, yalnız yöneticiye), istenen hatırlatma (o şef), günlük özet (Cin, varsayılan kapalı).
- Kurallar: kilit ekranında içerik varsayılan kapalı; sessiz saat 23.00-08.00; günde 10 bildirim, fazlası tek bildirimde. Onay sınıra girmez, yazılan mesajın yanıtı sessiz saatte de çalar.
- Uygulama simgesi kullanıcının görseli (telefonla konuşan cin), nane yeşili zeminle. Android durum çubuğundaki küçük simge Setüstü logosunun silueti.
- Ayrı adres: `MESSENGER_URL` verilirse o adres yalnız mesajlaşmayı açar. Kullanıcı `mesaj.setustu.com` adresini seçti; `deploy/compose.yaml` içine yazıldı. DNS kaydını kullanıcı açtı; Nginx Proxy Manager'da #26 numaralı kayıt ve Let's Encrypt sertifikası (27 Mart 2027'ye kadar) eklendi.
- Doğrulama: sekiz pakette tsc temiz; server 216 (5 Postgres testi atlandı), agent 55, gateway 31, desktop 33, web 24, cli 5, shared 4 geçti; statik derleme başarılı. Son arayüz düzeltmelerinden sonra web tsc, web testleri ve derleme yinelendi.
- Ayrı bir Chrome'da, uydurma hesap ve uydurma yanıtlarla denendi: kurulum düğmesi, hatırlatma, çevrimdışı açılış, sohbetin telefonda saklanmaması, bildirime dokununca sohbetin açılması, cihaz çıkarma, açık ve koyu tema. Google'ın servisi gerçek bildirimi Chrome'a teslim etti, çözme hatası yok; ekransız Chrome'da bu bildirimin görünmesi görülmedi.
- Kullanıcı Android telefonunda denedi: deneme bildirimi geldi (27 Aralık).
- Denenmedi: iPhone, Apple'ın servisi, gerçek modelle hatırlatma kurma.
- Bilinen sınır: SETPROJECT ile açılan oturum 12 saat sürer, sonra bildirim kesilir. E-posta ve parola ile 30 gün.
- Yayın: 27 Aralık 12.17, kullanıcı onayıyla; süren iş yoktu. `mesaj.setustu.com` ve `studio.setustu.com` sayfaları 200, oturumsuz API 401, yabancı köken 403, http'den https'ye 301, `noindex` başlığı ve yeni simgeler canlıda. Sunucudaki komşu beş site 200. Geri dönüş imajı `setustu-studio:onceki-bildirim`.
- NPM, yeni sertifika istenirken "Force SSL" ve "HTTP/2" seçimlerini kaydetmedi; kayıt sonradan düzenlenerek açıldı. Yeni adres eklerken denetlenmeli.
- Kendi giriş ekranı (27 Aralık, kullanıcı isteği; 12.45'te onayla yayımlandı, geri dönüş imajı `setustu-studio:onceki-giris`): `/mesajlar/giris`. Ayrı adreste `/giris` buraya yönlenir, Studio'nun `/giris` ekranı aynı kaldı. Ortak form `components/studio/login-fields.tsx`, ekran `components/messenger/login.tsx`, yol kuralları `lib/login-path.ts`. Web ve server tsc temiz, web 27, server 216 test geçti (5 atlandı), derleme başarılı. Chrome'da uydurma hesapla hatalı parola, giriş, çıkış ve oturumsuz açılış denendi.
- Sıradaki adım: 3. aşama (departman sohbetleri), kullanıcı onayıyla.

## Ajan mesajlaşma uygulaması (2026-12-27) · 1. aşama canlıda, commit edildi
- Kullanıcı isteği: telefona kurulan uygulamada ajanlarla tek tek, departmanla ve toplantıda yazışmak; ajanlar da ona yazabilsin. Android ve iPhone birlikte. Plan: `.setustu/work/ajan-mesajlasma/plan.md`, karar: `docs/adr/0006-mesajlasma-uygulamasi.md`.
- Çalışan: `/mesajlar` ekranı (Sohbetler, İşler, Ayarlar), 12 şefle ayrı ve kalıcı sohbet, Cin'in yönlendirmesi, iş önerisi kartı, onay ve raporun sohbete gelmesi, yarım kalan yanıtta yeniden deneme.
- Dosyalar: `packages/shared/src/{chiefs,messenger,client}.ts`, `apps/server/src/messenger/`, `apps/server/src/{app,jobs,main,memory}.ts`, `apps/web/components/messenger/`, `apps/web/app/mesajlar/`, `departments.ts`, `sidebar.tsx`, `globals.css`; Hope, Turin ve Cin portreleri.
- Bulunan eski hata: `memory.ts` içindeki örnek satır ("Kullanıcının adı Koray") modele gerçek bilgi gibi geçiyordu; yer tutucuyla değiştirildi.
- Doğrulama: sekiz pakette tsc temiz; testler server 195 (5 Postgres testi atlandı), agent 55, web 24, shared 4. Web derlemesi başarılı; masaüstü için statik derleme son küçük arayüz düzeltmesinden önce başarılıydı. Ekran 360, 390, 768 ve 1440 genişlikte görüldü, koyu tema dahil.
- Gerçek modelle: 11 şefe aynı beş soru soruldu, hiçbiri bilmediği sayıyı uydurmadı. Son talimatla yalnız Hope, Turin ve Simo yeniden denendi. Cin 11 farklı isteğin 11'ini doğru yere yönlendirdi. Bir iş ekrandan başlatıldı, raporu ve dosyası sohbete geldi. Gerçek modelle onay isteği denenmedi (testlerde var).
- Eski bir çakışma da düzeltildi: iş biter bitmez silinince sunucu ara sıra 500 dönüyordu (`ENOTEMPTY`). Silme artık yeniden deniyor; yük altında 60 denemede hata çıkmadı.
- Bilinen eksikler: sohbette dosya eki yok; sohbetin model kullanımı Kullanım sayfasında görünmez; Hope alanı dışındaki işi bazen kendi üstleniyor. Gerçek telefonda denenmedi.
- Yayın: 27 Aralık 11.42, kullanıcı onayıyla; süren iş yoktu. Sayfalar 200, oturumsuz mesajlaşma uçları 401, yeni portreler yereldekiyle aynı. Giriş yapılmış canlı ekran ve canlıda gerçek yanıt görülmedi. Sohbetler `/data/messenger` içinde, gece yedeğine girer. Geri dönüş imajı `setustu-studio:onceki-mesajlar`.
- Commit `f9eb575`, GitHub'a gönderildi (`2c6a44f`).
- Sıradaki adım: 2. aşama (yukarıda).

## Tahttaki cin ve cinli logo (2026-12-27) · canlıda, commit edildi
- Kullanıcı kararı: giriş ekranında tahtta oturan cin, uygulama simgesi ve logoda "A" önünde duran cin.
- Giriş ekranı: `apps/web/public/brand/tahttaki-cin.webp`, `login-form.tsx`. Işık telleri kenarda kesilmesin diye görselin yanları yumuşatıldı.
- Logo ve simge: `apps/web/public/brand/icon-128.png`, `apps/web/app/icon.png`, `apps/desktop/assets/icon.png`. Robotlu eski sürümler Git geçmişinde. `lamba-cini.webp` artık kullanılmıyor, silinmedi.
- Doğrulama: web tsc temiz; giriş 1440 ve 375 açık, 1280x720 koyu temada yerelde görüldü. Commit öncesi: dört uygulamada tsc temiz; testler geçti (server 179, 5 atlandı; desktop 32, 1 atlandı; web 16, cli 5).
- Yayın: 27 Aralık sabahı, kullanıcının isteğiyle; süren iş yoktu, canlıyla fark yalnız `web/` içindeydi. Sayfalar 200, oturumsuz API 401, canlıdaki görseller yereldekiyle aynı. Geri dönüş imajı `setustu-studio:onceki-tahttaki-cin`.
- Masaüstü 0.2.5 (yalnız yeni simge): beş paket üretildi, 33 testten 32'si geçti (1 atlandı), Mac imzaları ve özetler doğru, arm64 uygulaması açılıp canlı giriş ekranını gösterdi. Windows ve Intel Mac'te açılmadı. 27 Aralık'ta yayımlandı; sunucudaki 12 dosyanın özeti yerelle aynı, `latest.yml` 0.2.5.
- Mac paketlemesi klasör yolundaki "&" yüzünden durur; `electron-builder --mac -c.directories.output=<"&" içermeyen klasör>` ile üretilip `release/` içine kopyalandı. `pnpm dist:*` de `ERR_PNPM_IGNORED_BUILDS` ile duruyor, komutlar doğrudan çalıştırıldı.
- Giriş ekranındaki "Claude ve ChatGPT'yi..." yazısının yerine Arthur C. Clarke'ın sözü kondu (kullanıcı isteği). tsc temiz, 1440 ve 1280 genişlikte görüldü. 27 Aralık 08.00 civarı kullanıcı onayıyla canlıya alındı; süren iş yoktu, sayfalar 200, oturumsuz API 401, söz canlı sayfada. Geri dönüş imajı `setustu-studio:onceki-clarke`.
- Açık: e-postalardaki Setüstü amblemi değişmedi.
- Commit'ler GitHub'a gönderildi (`2f761a3`).
- Departman şefleri eklendi (kullanıcı onayladı, 27 Aralık): `components/studio/departments.ts` (departman adları ve şefler), `chief.tsx` (baş harf ya da portre, tanıtım kartı). Katalogda, başlangıç ekranında, skill seçicide ve İş dağılımı özetinde görünür. Rol metinleri ve görsel istemleri `../.setustu/design-briefs/2026-12-27-departman-sefleri/`.
- Şefler yalnız arayüzde: ajanın talimatı ve davranışı değişmedi. Portreler (kullanıcının görselleri) `public/brand/sefler/`, 320 px baş ve omuz kırpması; tam boy özgünler `../.setustu/design-briefs/2026-12-27-departman-sefleri/portreler/` (Hope ve Turin de orada, arayüzde görselleri yok). Portresi olmayan şefte baş harf görünür.
- Doğrulama: tsc temiz, web testleri geçti (20), yayın derlemesi başarılı. Sahte API ve gerçek skill listesiyle katalog (1280 ve 375), başlangıç ekranı (koyu tema) görüldü. Skill seçici de görüldü. İş dağılımı ekranda görülmedi.
- Yayın: 27 Aralık 09.08, kullanıcı onayıyla; süren iş bitene kadar beklendi. Sayfalar 200, oturumsuz API 401, dokuz portre canlıda yereldekiyle aynı. Giriş yapılmış canlı ekran görülmedi. Geri dönüş imajı `setustu-studio:onceki-sefler`.
- Commit edildi ve GitHub'a gönderildi (`0805d12`). Sıradaki adım: setustu.com'daki karakterlerin yeni görev ve portrelerle güncellenmesi (kullanıcı onayı gerekir). Masaüstü uygulaması ekranı canlı siteden açtığı için şefler orada da görünür, yeni paket gerekmez.

## Maskot: lamba cini (2026-12-26) · canlıda, commit edildi
- Kullanıcı kararı: maskot kendi çizimi (lambadan çıkan modern cin). Dosya değiştirilmeden kullanıldı: `apps/web/public/brand/lamba-cini.webp`.
- Giriş ekranında robotun yerine geçti; salınma hareketi kaldırıldı. Uygulama simgesi robotlu logo olarak kaldı. `maskot.webp` artık kullanılmıyor, silinmedi.
- Doğrulama: web tsc temiz; giriş ekranı 1440 açık, 1280x720 koyu ve 375 genişlikte tarayıcıda görüldü, taşma yok.
- Bırakılan taslaklar ve istemler: `../.setustu/design-briefs/2026-12-26-studio-maskotu/`.
- Yayın: 26 Aralık öğleden sonra, kullanıcı onayıyla; çalışan iş yoktu. Canlıdaki görsel yereldekiyle aynı, sayfalar 200, oturumsuz API 401. Geri dönüş imajı `setustu-studio:onceki-maskot`.
- Sonra: kullanıcının verdiği kaidesiz çizim aynı dosya adına kondu, alt maske kaldırıldı; tsc temiz, açık/koyu ve 375 genişlikte görüldü. Kullanıcı onayıyla, 15.00 haber turu bittikten sonra canlıya alındı; canlıdaki görsel yereldekiyle aynı. Geri dönüş imajı `setustu-studio:onceki-kaide`.
- Sıradaki adım: adres taşımayla birlikte commit.

## Adres taşıma: studio.setustu.com (2026-12-26) · CANLIDA, eski adres kapatıldı, commit edildi
- Kullanıcı kararı: Studio `studio.setustu.com` adresinde; `studio.esensogutma.com` ve Esen Soğutma izleri tamamen kalkacak. Sunucu değişmedi.
- Yapıldı: Cloudflare `studio` kaydı (kullanıcı), Nginx Proxy Manager'da yeni adres ve Let's Encrypt sertifikası, Studio deploy, SETPROJECT sunucusunda `STUDIO_OAUTH_REDIRECT_URI` (yalnız api ve worker yenilendi, ayar dosyasının yedeği yanında).
- Denetlendi: sayfalar 200, oturumsuz API 401, yabancı köken 403, http'den https'ye 301, ortak giriş yeni adrese dönüyor, SETPROJECT sağlıklı. Gerçek hesapla giriş denenmedi.
- Koddan eski adres, örnek metinler ve geçici eski adres desteği kaldırıldı. `social.test.ts` müşteri adı süzgecini sınadığı için adı içerir. Doğrulama: tsc temiz (altı paket); server 179 (5 Postgres testi atlandı), desktop 33, web 16, cli 5 geçti.
- 26 Aralık öğleden sonra, kullanıcı onayıyla: temizlenmiş Studio deploy edildi (çalışan iş yoktu), masaüstü 0.2.4 yayımlandı (sunucudaki üç paketin boyutu yereldekiyle aynı), eski adresin NPM kaydı (#24) ve sertifikası silindi, sunucudaki `compose.yaml.onceki-adres` kaldırıldı.
- Denetlendi: eski adres https'de bağlantı kurmuyor, http'de Studio açılmıyor; NPM'de adı kalmadı; `studio.setustu.com`, SETPROJECT ve sunucudaki diğer sekiz site 200.
- 0.2.3 ve öncesi artık çalışmaz; 0.2.4 `/indir` sayfasından elle kurulur. Kurulu uygulamada denenmedi.
- SETPROJECT yorumlarındaki olası eski Studio bağlantıları denetlenmedi; varsa açılmaz.
- Geri dönüş imajı `setustu-studio:onceki-tasima`.
- Sıradaki adım: kullanıcı `esensogutma.com` Cloudflare DNS'indeki `studio` kaydını siler ve 0.2.4'ü kurar; sonra commit.

## Dürüst ve gerçekçi yanıt kuralı (2026-12-26) · canlıda, commit edildi
- Yayın: 26 Aralık 09.30 civarı, kullanıcı onayıyla; çalışan iş yoktu. Sunucu paketi canlıyla aynı, sayfalar 200, oturumsuz API 401. Yayından önceki farkta yalnız bu kural ve `honest-answers` skill'i vardı. Geri dönüş imajı `setustu-studio:onceki-durust`.
- Kullanıcı isteği: modeller doğru bulduğunu söylesin, olumsuz yanı yumuşak anlatsın, fikri geliştirsin, gerçek dışı hayali desteklemesin; kendiliğinden çalışsın.
- `packages/agent/src/honesty.ts` (`HONESTY`): `prompt.ts` içinde her sohbetin ve her işin sistem metnine girer, model fark etmez. Uzun hâli `setustu-ai-agents/skills/honest-answers`.
- Haber, blog ve sosyal akışların kendi talimatları var; onlara eklenmedi. Kural yayımlanmadan önce açılmış konuşmalar eski sistem metniyle sürer.
- Doğrulama: tsc temiz (altı paket); testler geçti (server 179, 5 Postgres testi atlandı; agent 55, 2 yeni; web 16, cli 5, shared 4, desktop 33). Son örnek cümlesinden sonra agent tsc ve testleri yeniden geçti.
- Gerçek sohbet talimatı küçük bir modelle (haiku, komut satırından) denendi: ilk hâlde kırgınlığı görmüyordu, örnek cümle eklenince dört yanıtın dördünde gördü ve hükmü başta verdi; bilgi sorusunda değerlendirme eklemedi. Studio arayüzünden, ChatGPT ve yerel modelle denenmedi.
- Sıradaki adım: canlıda yeni bir sohbette gerçek deneme.

## Sorun bildirimi: gözcü (2026-12-25, gece) · canlıda, commit edildi
- Yayın: 21.55, kullanıcı onayıyla. Paket özeti canlıyla aynı, sayfalar 200, `/api/settings/mail` 401; `gozcu.json` oluştu, iki model hesabı bağlı görüldü, süren sorun yok. Geri dönüş imajı `setustu-studio:onceki-gozcu`. Bildirim adresi canlıda girilmedi; gerçek ileti denenmedi.
- Kullanıcı isteği: Studio'yu geliştirmeye devam. İlk dilim: kendi kendine çalışan işler durunca yöneticiye e-posta.
- `apps/server/src/watch.ts`: on dakikada bir bakar. Bildirilenler: duran haber/blog akışı (`pausedReason`), 36 saat haber çıkmaması, zamanlanmış görevin durması/başarısız olması/onay beklemesi, yedek sorunu, kopan Claude ya da ChatGPT hesabı (yalnız daha önce bağlı görülmüşse).
- Sorun iki bakışta da görülürse bir kez bildirilir; düzelip bozulursa yeniden. İleti gidemezse sonraki bakışta yeniden denenir, neden Ayarlar'da görünür. Kayıt: ayar dosyasının yanında `gozcu.json`.
- Adres: Ayarlar > E-posta > "Sorun bildirimleri" (`alertTo`, `PUT /api/settings/mail/alerts`, yalnız yönetici). Boşsa hiçbir şey gönderilmez. Yönetici olmayan kullanıcıların görevleri iletiye girmez.
- Doğrulama: tsc temiz (shared, server, web, cli, desktop); server 179 test geçti (6 yeni, 5 Postgres testi atlandı), web 16, shared 4. Gerçek sunucu kodu yerelde sahte SMTP ile çalıştırıldı: adres tarayıcıdan kaydedildi, tek ileti gitti, telefon genişliğinde taşma yok.
- Sınır: sunucunun tamamı kapanırsa haber veremez. Instagram paylaşımı bu bilgisayardaki Claude görevinde olduğu için izlenmez.
- Sıradaki adım: kullanıcı bildirim adresini girer. Ardından önerilen sıra: canlıda gerçek iş denemesi (hafıza, tarayıcı onayı, mağaza kapısı, büyütme); sunucu kapanınca dışarıdan uyarı; mağaza yayın dilimi.

## Blogda Türkiye'den kaynak tercihi (2026-12-25, akşam) · canlıda (20.55 civarı), commit edildi, GitHub'a gönderildi
- Kullanıcı isteği: blog yazıları önce Türkiye'den birincil kaynağa dayansın. Canlıdaki "Blog dili" metninin sonuna "Kaynak" bölümü eklendi, kaydı sayfa yenilenerek kontrol edildi.
- "Blog dili" yalnız yazara gider; kaynağı araştırmacı seçer. Bu yüzden `apps/server/src/blog/prompts.ts` `researchSystem` içine aynı tercih eklendi. Canlıda ve commit edildi (`reason` kuralı ve 0.2.3 sürüm numarasıyla birlikte).
- Yayın bu depodan yapıldı; öncesinde canlıyla fark çıkarıldı, yalnız bu iki değişiklik vardı. Geri dönüş: imaj `setustu-studio:onceki-kaynak`.
- Doğrulama: server tsc temiz, 173 test geçti (5 Postgres testi atlandı). Yeni talimatla gerçek araştırma denenmedi. Kontrol sırasında `mevzuat.gov.tr` bu bilgisayardan açılmadı (ad çözülemedi), sunucudan denenmedi.
- 25 Aralık 20.40'ta yedek konudan ikinci makale yayımlandı (`/tr/blog/hazir-yazilim-mi-ozel-yazilim-mi`).
- Sıradaki adım: 28 Aralık 09.00 konu turunu, 29 Aralık 10.00 makalesinin kaynaklarını kontrol et.

## Güvenlik düzeltmeleri, mağaza kapısı ve Upscayl sunucu tarafı canlıda (2026-12-25, 17.45 civarı)
- Canlının kaynağı artık bu depoda: `feat/blog` (`892d205`) `feat/faz3` dalına birleştirildi (`21fb0c9`, 25 Aralık akşamı). Commit edilmiş ağaç canlıya yüklenen kopyayla birebir aynı. GitHub'a gönderildi.
- Studio yalnız bu depodan yayımlanır. Geçici `studio-blog` kopyasından deploy etmek güvenlik düzeltmelerini geri alır.
- Birleşimden sonra bu klasörde (bekleyen `reason` değişikliğiyle): tsc temiz (altı paket); testler geçti (server 173, 5 Postgres testi atlandı; agent 53, desktop 33, web 16, cli 5, shared 4). CLI testi `--test-force-exit` ister.
- Birleştirmeden önceki commit edilmemiş dosyaların yedeği: `refs/yedek/2026-12-25-birlestirme-oncesi` (yalnız yerel).
- Yayımlanan: `c83e101` ile `892d205` geçici bir kopyada birleştirildi (kodda çakışma yok, yalnız bu dosyada vardı). Blog ve haber kodu yayından önceki canlı sürümle aynı.
- `reason` zorunluluğu bu yayında yoktu, aynı akşamki kaynak tercihi yayınıyla canlıya çıktı.
- Doğrulama: birleşik kopyada tsc temiz (altı paket); testler geçti (server 173, 5 Postgres testi atlandı; agent 53, desktop 32, 1 atlandı; web 16, cli 5, shared 4). Yayından önce sunucuyla dosya farkı çıkarıldı.
- Denenmedi: canlıda gerçek bir işte hafıza, tarayıcı onayı, mağaza kapısı ve görsel büyütme.
- Geri dönüş: imaj `setustu-studio:onceki-guvenlik`.

## Upscayl ile görsel büyütme (2026-12-25) · masaüstü 0.2.3 ve sunucu tarafı canlıda
- Yeni araç `upscale_image` (`apps/server/src/upscale-tool.ts`): ajan görseli 2, 3 ya da 4 kat büyütür, yeni dosyaya yazar. İşi kullanıcının bilgisayarındaki Upscayl yapar (`apps/desktop/src/upscayl.ts`); Upscayl pakete katılmaz, kurulu uygulamanın motoru ayrı süreç olarak çalışır. Türler: `fotograf`, `cizim`, `hizli`. Kullanıcı kararı: yalnız ihtiyaç olunca kullanılır, her görselde değil; araç `reason` (neden gerekli) yazılmadan çalışmaz. Upscayl'ın ultrasharp ve remacri modelleri lisans kuşkusu yüzünden açılmadı.
- İş klasöründeki görsel `/api/desktop/work/:id/file` ile uygulamaya iner, sonuç aynı yoldan döner (girdi en çok 30 MB, çıktı 100 MB). Yalnız çağrının gönderildiği cihaz ve kullanıcı erişir. Yerel çalışma alanındaki görsel bilgisayardan çıkmaz, var olan dosyanın üzerine yazılmaz.
- Uygulama Upscayl'ın kurulu olduğunu kayıtta `upscale: true` ile bildirir. Eski uygulama (0.2.2 ve öncesi) bildirmez: **araç için 0.2.3 ve güncel sunucu gerekir**, ajan nedenini söyler.
- Doğrulama: tsc temiz (shared, server, desktop, cli, web); testler geçti (server 155, 5 Postgres testi atlandı; desktop 33, agent 53, web 16, cli 5, shared 4). Gerçek Upscayl 2.15.0 ile yerel sunucu ve köprü üzerinden üç görsel büyütüldü (4 kat 7 saniye), saydamlık korundu. Electron'un ağ katmanı 40 MB indirip yükledi.
- Masaüstü 0.2.3 (25 Aralık): mac arm64/x64 dmg+zip, Windows x64 exe. Sunucudaki dosyaların özetleri yerelle aynı; paketlenmiş arm64 uygulaması açıldı.
- Denenmedi: paketlenmiş uygulamada büyütme ve canlı sunucu, Windows ve Linux kurulum yolları, arka plandaki sunucu ayarının 100 MB'lık yüklemeyi geçirmesi.

## Mağaza gönderim kapısı ve iki güvenlik düzeltmesi (2026-12-25) · canlıda, GitHub'a gönderildi
- **Mağaza:** yerel çalışma alanındaki işlere `run_script` geldi (`apps/server/src/workspace-scripts.ts`). Betik `.setustu/betikler/` altına kopyalanır, kullanıcı onayıyla `python3 -I` ile çalışır; yeni masaüstü sürümü gerekmez. Mağazaya yükleyen komuttan (fastlane, altool, eas submit, gradle publish) önce sunucu `store-compliance` taramasını kendisi çalıştırır: test kanalı için engel olmaması, üretim için elle kontrollerin de tamam olması gerekir. Skill `setustu-ai-engineering` 1.9.0'da.
- Kapının görmediği: kendi betiğinin (`./yayinla.sh`) içinden, Xcode'dan ya da mağaza panelinden yapılan yükleme. Elle kontrol kaydını ajan da yazabilir; onay metni bunu kullanıcıya söyler.
- **Hafıza:** okunan sayfa artık hafızaya kayıt ekletemez, sildiremez. Kayıt, iş bitince yalnız kullanıcının kendi mesajlarından ayrı bir çağrıyla çıkarılır; alıntı mesajda birebir yoksa düşer (`memory-check.ts`).
- **Tarayıcı:** tıklama onayını modelin beyanı değil, sayfadaki gerçek öğeyi okuyan sunucu verir (`browser-gate.ts`). Gönder, sil, satın al her seferinde; tanınmayan düğme site başına bir kez sorulur. Onay beklerken öğe değişirse işlem yapılmaz.
- Bilinen eksikler: eski konuşmaları hatırlama hâlâ ajanın eski yanıtlarını da getirir; hafıza çağrısının tokenı iş kullanımına yazılmaz; adresi olan bağlantılar, onay kutuları ve yazı yazma sorulmaz.
- Doğrulama: tsc temiz (shared, agent, server, web); testler geçti (server 150, 5 Postgres testi atlandı; agent 53, web 16, shared 4). Kapı, gerçek bir Flutter uygulamasının kopyasında masaüstünün dosya ve komut kodlarıyla uçtan uca denendi: hata ayıklama imzası bulundu, taklit yükleme komutu durdu.
- Denenmedi: canlı uygulamada kullanım, Windows'ta betik, gerçek mağaza yüklemesi.
- Dikkat: çalışma ağacında başka oturumun bitmemiş blog ve haber değişiklikleri var (`src/blog/`, `src/news/`, `packages/shared`). Birlikte commit etme; `deploy.sh` çalışma ağacını paketler, onları da canlıya taşır.
- Sıradaki adım: deploy kararı. Ardından yayın dilimi: derleme, imza ve test kanalına yükleme gerçek bir uygulamayla.

## Blog akışı ve Studio'nun e-postası (2026-12-24) · canlıda, akış açık
- Kullanıcı kararı: setustu.com'da haftada 4 makale, Türkçe ve İngilizce, SEO odaklı; yayını onay ajanı verir. Pazartesi konu listesi e-postayla gider, kullanıcı isterse Studio'da konuyu siler ya da değiştirir. Liste gönderilemezse o hafta yazı çıkmaz.
- Blog: `apps/server/src/blog/`, ekran `/blog-akisi` (yalnız yönetici), veri `BLOG_FILE` (canlıda `/data/blog.json`). Site anahtarı haber akışıyla ortak. Kapaksız makaleyi site 422 ile çevirir.
- E-posta: `apps/server/src/mail/mailer.ts` (nodemailer). Şablonlar `mail/templates/*.hbs` (Handlebars): `layout.hbs` logolu ortak düzen, `dugme.hbs` düğme, `blog-konulari` ve `deneme` (HTML + düz metin). Logo iletiye gömülü gider. `bundle.mjs` klasörü `main.mjs`nin yanına kopyalar. Yeni e-posta: iki şablon dosyası + `mailer.ts` içinde `Templates` ve `META` satırı.
- Ayarlar > E-posta (yalnız yönetici): SMTP hesabı `SETTINGS_FILE` içinde (mod 600). Şifre istemciye dönmez; sunucu ya da kullanıcı adı değişince yeniden istenir. 465 dışında STARTTLS zorunlu. Uçlar `/api/settings/mail` ve `/api/settings/mail/test`.
- Yayın, SMTP hesabı ve alıcı adresi girilmeden açılamaz.
- Doğrulama: tsc temiz (shared, server, web); server 157 test geçti (5 Postgres testi atlandı), web 16, shared 4. Paketlenmiş Studio yerelde uydurma verilerle açıldı: ayar kaydı, deneme e-postası (yerel sahte SMTP) ve telefon görünümü denendi. `BlogSite` yerel siteye iki dilde makale yayımladı.
- Canlı deneme (24 Aralık): SMTP hesabını kullanıcı girdi, deneme e-postasını posta sunucusu kabul etti. Gerçek modellerle konu listesi hazırlandı; bir makale Türkçe ve İngilizce taslak olarak yazıldı (siteye gönderilmedi). Metin okundu, birkaç iddia asıl kaynakla karşılaştırıldı, sitenin yayın kurallarından geçti, kapak uygun.
- Denemeden sonra düzeltildi, aynı gece canlıya yüklendi: kaynak listesine yalnız metinde dayanılan kaynaklar girer (`usedSources`), kurum adı kendi dilinde yazılır, denetçi setustu.com bağlantılarını "açılmadı" diye bulgu saymaz.
- 24 Aralık 23.05: "Siteye gönder", "Otomatik çalışsın" ve site panelindeki Otomatik blog açıldı. Konu e-postasını posta sunucusu kabul etti. İlk makale iki dilde yayımlandı (`/tr/blog/isletmede-yapay-zeka-ilk-is-secimi`, `/en/blog/how-to-use-ai-in-business-first-task`); sayfa, menü, hreflang, paylaşım görseli ve site haritası kontrol edildi.
- Siteye gitmemiş taslak artık "daha önce yazılmış" sayılmaz (`pastOf`). Kenar çubuğunda yalnız Son işler listesi kayar.
- Denenmedi: pazartesi konu turunun kendiliğinden başlaması, iletinin Outlook ve koyu temadaki görünümü.
- Sıradaki adım: 28 Aralık Pazartesi 09.00 konu turunu ve e-postayı, 29 Aralık 10.00 makalesini kontrol et. Geri dönüş: imaj `setustu-studio:onceki-blog`.

## Haberde kapak zorunlu (2026-12-24)
- Neden: 24 Aralık'ta iki haber görselsiz yayımlandı. Görsel ajanı çizim aracını hiç çağırmadan adımı bıraktı, akış da "görselsiz sürüyor" diyerek yayımladı.
- `apps/server/src/news/cover.ts`: ajan yalnız sahneyi tarif eder; çizdirmeyi, denetletmeyi ve en çok 5 denemeyi kod yapar. HTTP 429'da 3 ve 10 dakika beklenir. Çizim servisi çalışmıyorsa tur durur, konu elenmiş sayılmaz. Kapak denetimden geçmezse haber yayımlanmaz.
- Yeni "Yayın onayı" adımı bitmiş haberi görselleriyle birlikte görür: YAYINLA, KAPAK (en çok 2 kez yeniden çizdirir) ya da REDDET.
- Tur başında sitenin bildirdiği kapaksız haberlerin (`missingCovers`) kapağı tamamlanır (`POST /api/haber/kapak`).
- Adım hatası artık modelin kendi hatasını da yazar.
- Doğrulama: tsc temiz (shared, server, web); server 143 test geçti (5 Postgres testi atlandı), shared 4.

## @setustucom günde bir gönderi (2026-12-25) · canlıda
- Kullanıcı kararıyla hesap ayarı 3'ten 1'e indi (Sosyal medya sayfasından); üç zamanlanmış görev tek göreve düştü, her gün 09.00. Paylaşım görevi `setustu-instagram-paylas` günde bir kez, 09.20. Aşağıdaki günde 3 kayıtları eskidir. Kod değişmedi.

## Sosyal medya hesapları ekranı (2026-12-24, 19.20) · canlıda
- Yeni sayfa `/sosyal-medya` (yalnız yönetici): hesap ekleme, düzenleme, kaldırma, aç/kapat, tek taslak hazırlatma. Hesap başına marka (Setüstü ya da tanıtım metniyle başka marka), dil (tr/en), günde 1-5 gönderi, saat aralığı, yönlendirme ve yöntem: `otomatik` (platform bağlantısı ister, şimdi yalnız Instagram kodu var), `chrome`, `elle`. Yeni hesap kapalı başlar. YouTube ve TikTok kaydedilir ama açılamaz (video üretimi yok).
- Veri `SOCIAL_FILE`: `accounts`, `links` (hesap kimliğine göre), `items` (`accountId`). `SocialStore.adopt` eski üç görevi @setustucom hesabına bağlar. Uçlar `/api/social/accounts`, `/:id`, `/:id/run`. Açık hesabın görevi `accountId` taşır, `syncSchedule` kurar; bu görev Zamanlanmış görevler sayfasından düzenlenemez, silinemez.
- Metin kuralları platforma göre `checks.ts` `TEXT_RULES` (X en çok 280 karakter). Başka markada Setüstü amblemi, renkleri ve haber türü kullanılmaz. Aynı saate gelen hesaplar sırayla hazırlanır.
- Taslak dosyası: yalnız Instagram @setustucom `gonderi.md`, diğerleri `taslak-<platform>-<hesap>.md` (`flow.ts` `draftFile`). `setustu-instagram-paylas` görevi `gonderi.md` aradığı için başka hesabın taslağını görmez. Görevin metnine "Hesap:" denetimi eklemek otomatik modda engellendi, metin eski haliyle duruyor.
- Başka bir hesabı Chrome'dan paylaşmak için o hesaba ayrı bir Claude görevi kurulmalı; ekran bunu kendisi kurmaz.
- Doğrulama: tsc temiz (shared, server, web); testler geçti (server 140, 5 Postgres testi atlandı; shared 4, web 17). Ekran yerelde geçici veriyle masaüstü ve telefon genişliğinde denendi. Canlıda @setustucom taşındı, üç görevin sırası 25 Aralık 09.00, 13.00, 17.00. Canlıda iki deneme hesabı (Setüstü LinkedIn Türkçe, uydurma fırın X İngilizce) gerçek modellerle birer taslak üretti, sırayla çalıştılar; metin ve görseller gözle okundu, hesaplar sonra kaldırıldı.
- Denenmedi: otomatik yayın (Meta engeli sürüyor), Instagram dışındaki platformlarda paylaşım, @setustucom görevinin yeni kodla zamanında çalışması (ilk kez 25 Aralık 09.00).
- Geri dönüş: imaj `setustu-studio:onceki-hesaplar`; veri `/data/social.json.onceki-hesaplar` ve `/data/schedules.json.onceki-hesaplar`.
- Sıradaki adım: 25 Aralık 09.00 taslağını ve 09.20 paylaşımını kontrol et. Sonra istenirse LinkedIn bağlantısı.

## Sosyal medya akışı (2026-12-24) · canlıda (2026-12-24, 17.30 civarı), Instagram bağlı değil
- Kullanıcı kararı: @setustucom için günde 3 gönderi, Studio yapar; gönderi başına kullanıcı onayı yok, kararı kalite kontrol ve onay ajanları verir. Zamanı mevcut Zamanlanmış görevler verir. Setüstü birden çok platform yönetebilir (Instagram, Facebook, X, YouTube, TikTok, LinkedIn; LinkedIn 24 Aralık'ta listeye eklendi, canlıya yüklenmedi); yapı buna göre kuruldu, şimdi yalnız Instagram bağlanabiliyor.
- `ScheduleInput.flow: 'social'` olan görev genel ajan yerine `apps/server/src/social/flow.ts` akışını açar (yalnız yönetici). Her çalışma bir gönderi: sırayla bilgi, tanıtım (sitenin `llms-full.txt` dökümü), haber (haber akışının yayımladıkları). 10.00'da başlayıp 5 saatte bir = 10.00, 15.00, 20.00. Günde en çok 3.
- Adımlar: konu, yazım, bağımsız kalite kontrol (en çok 3 yazım; bilgi hatası düşürür, yalnız dil önerisi düşürmez), ChatGPT görseli + gerçek amblem, görsel denetimi, onay ajanı, yayın. Kod kapıları (`checks.ts`): para sözcüğü, müşteri adı, adres, emoji, uzun tire, kaynakta olmayan sayı, tekrar, görselde başlık dışında yazı.
- Yeni platform: `SocialClient` uygulayan sınıf + `platforms.ts` PLATFORMS + ekranda `HELP` metni. Metin ve ölçü Instagram'a göre; X (kısa metin), YouTube ve TikTok (video) için üretim adımı da gerekir.
- Bağlantılar `SOCIAL_FILE` (canlıda `/data/social.json`, mod 600). Anahtar istemciye dönmez, haftada bir yenilenir. Yayın sırasında görsel `/sosyal-gorsel/<rastgele>.jpg` adresinde girişsiz durur, sonra kalkar. Yayın kapalıysa ya da hesap bağlı değilse gönderi taslak kalır.
- ChatGPT görsel sınırı (HTTP 429) dolunca 3 ve 10 dakika beklenip yeniden denenir. Sosyal medya görevi 3 yerine 9 üst üste başarısız çalışmada durur.
- `app.ts`: haber akışının iş açma kısmı ortak `flowJob` işlevine alındı, haber akışı da onu kullanır.
- Doğrulama: tsc temiz (shared, agent, server, web); server 135 test geçti (5 Postgres testi atlandı), web 16, shared 4. Ekran geçici veriyle masaüstünde görüldü. Gerçek modellerle, yayımlamadan: üç türün (bilgi, tanıtım, haber) her birinden bir gönderi baştan sona üretildi (yaklaşık 2,5 dakika), görsel ve metinler gözle okundu.
- Denenmedi: gerçek Instagram anahtarı ve gerçek yayın; `/sosyal-gorsel/` üzerinden gerçek bir görselin dışarıdan açılması (yol vekilden geçip uygulamaya ulaşıyor, olmayan dosyada 404 veriyor); uygulama Meta'da yayımlanmadan gönderilerin herkese görünüp görünmediği; akışın canlı konteynerde baştan sona çalışması.
- Meta (24 Aralık) · ENGELLİ: Instagram bağlantısı Meta tarafındaki hesap kısıtlaması yüzünden kurulamıyor. Hesap ayrıntıları yalnız bu bilgisayardaki `PROJECT_STATE.local.md` dosyasında (depo herkese açık).
- Uygulama panelinde iki kurulum var: Unified login (portföy zorunlu; anahtar SUAT, graph.facebook.com) ve Facebook login (eski yol; Facebook sayfası ister, denenmedi). `instagram.ts` ise Instagram Login için yazıldı (graph.instagram.com, 60 günlük anahtar); bu yol panelde görünmüyor. Kısıtlama kalkarsa kod Unified login'e uyarlanmalı.
- Geçici düzen (24 Aralık, kullanıcı onayladı): canlı Studio'da üç ayrı görev 09.00, 13.00 ve 17.00'de taslak hazırlar (kullanıcı kuralı: gönderiler 09.00-18.00 arasında; tek görev "4 saatte bir" olsaydı 21.00'de de çalışırdı. Koddaki örnek hâlâ 10.00 ve 5 saatte bir); Claude taslağı kullanıcının Chrome'undan paylaşır. Paylaşımı saatinde kendiliğinden yapacak Claude masaüstü görevi (`setustu-instagram-paylas`, 09.20, 13.20, 17.20) kullanıcı onayıyla kuruldu; kendi başına ilk çalışması henüz görülmedi. Kayıt: `setustu-web/docs/instagram/yayin-kaydi.md`. İlk gönderi 18.35'te yayımlandı.
- Sıradaki adım: görevin 25 Aralık 09.20 çalışmasını kontrol et (`yayin-kaydi.md` ve profil); kullanıcı kısıtlamanın incelenmesini istemeli. Geri dönüş: sunucuda `setustu-studio:onceki-20261224` imajı.

## Haber akışı, setustu.com için (2026-12-24) · canlıda
- Yeni sayfa `/haber-akisi` (yalnız yönetici) ve `apps/server/src/news/`: 29 kaynağı tarar, konuyu araştırır, bilgi notundan haber yazar, ayrı ajana denetletir, görselleri ChatGPT'ye çizdirir, istenirse siteye gönderir. Plan ve site tarafı: `../setustu-haberler/plan.md`, `../setustu-haberler/site`.
- Yazan ajan kaynak metnini ve adresini görmez. Yayın kararını kod verir: açılmamış kaynak, kaynakta olmayan sayı ya da alıntı, `news_check.py`, kopya, tekrar, tarih, hassas konu ve denetçi kapıları. Grafikte yazılar, değerler ve çubuk boyları da denetlenir; geçemeyen görsel habere girmez.
- Günlük hedef 8, en az 4 (kullanıcı kararı). Eksik kalan sonraki tura eklenir; 4'ün altında kalma riski varsa son iki turda zaman aralığı ve aday sayısı artar, kapılar değişmez. Üst üste iki başarısız tur akışı durdurur.
- Ayarlar `NEWS_FILE` (canlıda `/data/news.json`, mod 600, gecelik yedeğe girer). Site anahtarı istemciye dönmez; site adresi değişince silinir. Otomatik çalışma ve siteye gönderme varsayılan olarak kapalı.
- Yan düzeltme: `isPrivateAddress` 192.0.0.0/16'nın tamamını kapatıyordu; WordPress sunucuları (192.0.64.0/18) da açılmıyordu. Artık yalnız ayrılmış iki aralık kapalı.
- Doğrulama: tsc temiz (agent, shared, server, web), web derlendi, testler geçti (agent 53, shared 4, server 120). Gerçek modellerle yerelde: son tur araştırmadan yayına kadar kendi başına yürüdü ve haberi yerel test sitesine gönderdi (yaklaşık 9 dakika, 5 yazım). İkinci haber önceki turda hazırlandı, grafiğiyle birlikte elle gönderildi; aynı haberin ikinci gönderimi reddedildi. Örnekler: `../setustu-haberler/ornekler/`.
- Denemenin değiştirdikleri: yazım güçlü modele alındı; atıf paragraf boyunca taşınıyor; denetçinin dil önerisi tek başına haberi düşürmüyor, bilgi hatası düşürüyor; grafik çubukları kodla ölçülüyor.
- Canlı (24 Aralık): site ve Studio yayında. Haber akışı ekranı açılıyor. Otomatik çalışma 24 Aralık 14.49'da açıldı; siteye gönderme de açık (kullanıcı kararı: "Açık kalsın"), denetimden geçen haber onaysız yayımlanır. İlk tur 15.00'te zamanında başladı, 11 dakikada 4 haber yayımladı, 1 adayı (6 günlük) eledi. Dört haberin sayıları kaynaklarla karşılaştırıldı, uyuşmazlık bulunmadı. METR haberi kapaksız çıktı: görsel ajanı kapağı denemeden teslim etmişti. Düzeltme `flow.ts` makeArt (kapak yoksa ve üçten az denendiyse teslim geri çevrilir) + test, server 121 test ve tsc geçti; canlıda (`0bf8101`), gerçek turda henüz görülmedi. METR kapağı çizdirildi (`setustu-haberler/ornekler/metr-kapak.jpg`), siteye panelden eklenecek. Konteynerden 29 kaynağın 28'i 200; The Guardian 403 (sunucu adresine kapalı olabilir), öbürlerini etkilemez.
- Denenmedi: grafiğin son kodla baştan sona üretimi, günde 4-8 habere ulaşılıp ulaşılmadığı. Denetim sıkı: ilk turda beş konu elendi, haber çıkmadı.
- Sıradaki adım: yayımlanan ilk haberler kaynaklarıyla karşılaştırılacak, günlük sayı (4-8) izlenecek.

## Gece yedeği hatası (2026-12-23) · canlıda (deploy + push)
- Belirti: 23 Aralık 03:40 yedeği "Arşivde auth.json yok" ile durdu. Dosya yerindeydi, denetim yanlıştı: `deploy/backup.sh` içindeki `tar -t | grep -q`, arşiv büyüyünce (9 → 103 girdi) SIGPIPE + pipefail yüzünden hep hata veriyordu.
- Düzeltme: `tar -tzf arşiv ./auth.json`.
- Doğrulama: sunucuda bugünkü veriden geçici arşivle eski denetim 30/30 hata, yeni denetim 0/30; dosya gerçekten yokken yeni denetim de hata veriyor. Geri yükleme tatbikatı geçti (10 iş, 195 olay). Deploy sonrası `backup.sh` canlıda baştan sona çalıştı: 104 girdi, 3,5 MB, tatbikat geçti, Drive kopyası md5 ile doğrulandı.
- Son sağlam yedek 23 Aralık 07:54 UTC; 10 işin tamamı içinde.
- Sıradaki adım: yok.

## Ajan tarayıcısı canlıda (2026-12-22) · canlıda (deploy + push)
- Yeni `setustu-tarayici` konteyneri (`deploy/tarayici/`): başsız Chromium; veri birimi ve sır yok, iç ağda. İnternete tek çıkış Studio'daki denetimli vekil (`apps/server/src/egress-proxy.ts`): yerel ve özel adresler kapalı, denetlenen IP'ye bağlanır (WebSocket dahil). Ortam: `BROWSER_WS`, `BROWSER_EGRESS_HOST`.
- `playwright-core` pakete gömülmüyor, klasörüyle kopyalanıyor (`__dirname` hatası). Sürümü değişirse `deploy/tarayici/Dockerfile` da değişmeli; test denetler.
- Masaüstü uygulaması uzak sunucuya bağlıyken panel sunucunun tarayıcısını gösteriyor (`browser-panel.tsx`; yeni masaüstü sürümü gerekmez).
- Ölçü değişince görüntü sıkışıyordu: düzeltildi. Ekran akışı yalnız izleyen varken açık; değişmeyen kareler atlanır (keskin kare ile akış birbirini tetikliyordu). Yerel ölçümde ana sayfayı izlerken işlemci %129 → %28, izleyen yokken %139 → %6, boş panelde 0.
- Doğrulama: tsc temiz (agent, server, web); agent 52, server 104 test geçti (5 Postgres testi atlandı). Yerel konteynerde iç adresler, WebSocket ve doğrudan çıkış kapalı; tarayıcı yeniden başlayınca bağlantı geri geldi. Canlıda web'den ve Mac uygulamasından (0.2.1) gerçek işler: gezinme, tıklama, arama kutusuna yazma çalıştı.
- Sınırlar: Chromium kendi iç sandbox'ı olmadan çalışır, yalıtım konteynerdedir. Bütün oturumlar tek Chromium sürecini paylaşır (ayrı bağlamlar). Ağır animasyonlu sayfa izlenirken canlıda bir çekirdekten fazlasını kullanabilir (sınır 2). Windows uygulamasında denenmedi. Açık duran uygulama eski arayüzle çalışmayı sürdürebilir; sayfa değiştirmek ya da yeniden açmak yeniler.
- Sıradaki adım: yok.

## Zamanlanmış görevler (2026-12-22) · canlıda (deploy + push)
- Yeni sayfa `/zamanlanmis`: haftanın günleri (istenirse gün içinde N saatte bir), ayda bir ya da bir kez. Blog, haber ve sosyal medya örnekleri var. Her çalışma sahibinin adına normal bir iş açar (`apps/server/src/schedules.ts`, `/api/schedules`); kayıt `SCHEDULES_FILE` (canlıda `/data/schedules.json`, gecelik yedeğe girer).
- Kurallar: tam yetki seçilemez, onay kapısı aynıdır. Önceki iş sürüyor ya da onay bekliyorsa yenisi açılmaz. Son 3 iş başarısızsa görev durur. Sunucu kapalıyken kaçan çalışma 12 saat içinde bir kez telafi edilir. Ajan önceki çalışmaların başlıklarını görür.
- Doğrulama: tsc temiz (server, web), server testleri geçti (5 Postgres testi atlandı), arayüz derlendi. Yerelde gerçek modelle (Claude Sonnet) 18:55'e kurulan görev kendiliğinden başladı ve blog.md yazdı; ikinci çalışma farklı bir başlık seçti.
- Canlı denetim: 19:03'e kurulan tek seferlik haber görevi saatinde başladı, TCMB duyurusundan taslak yazdı, haber denetimi 0 hata verdi ve görev kapandı.
- Denenmedi: sosyal medya örneği, uzun süreli (günlerce) çalışma.
- Açık: çalışma bitince bildirim gitmez. Siteye kendiliğinden yayın yok; içerik taslak olarak kalır. Site bağlantısı (ör. WordPress taslağı) ayrı iş.

## Skill betikleri canlıda çalışıyor: kum havuzu (2026-12-22) · canlıda (deploy + push)
- Yeni `setustu-kum` konteyneri (`deploy/kum/`, `deploy/compose.yaml`): ağ, veri birimi ve sır yok; kök salt okunur. Studio `packages/agent/src/socket-sandbox.ts` ile Unix soketinden yalnız işin ve skill'in dosyalarını yollar, değişenleri sürümleyerek geri alır. `SANDBOX_SOCKET` yoksa eski Docker yolu kullanılır (yerel ve masaüstü değişmedi).
- Sınırlar: 60 sn, 768 MB, 1 CPU, istek başına 32 MB dosya; işler sırayla çalışır. İmajda yalnız Python stdlib ve temel kabuk araçları var.
- Doğrulama: tsc temiz, agent 52, server 92 geçti (5 Postgres testi atlandı). Yerelde gerçek ayarlarla 13 yalıtım ve sınır denemesi geçti (ağ, kök yazma, soket, ortam, kalıntı, süre, fork bombası, disk, bağlantı, eşzamanlılık, bellek); 45 Python betiği `--help` ile açıldı. Canlıda `news_check.py` 0 hata, 0 uyarı verdi.
- Denenmedi: 45 betiğin gerçek girdiyle tam çalışması (yalnız `news_check.py` denendi); 32 MB üstü iş klasörü canlıda.
- Açık: `run_script` yalnız Python çalıştırır, 10 kabuk betiği kapsam dışı. Ağ, ffmpeg veya Blender isteyen betikler kum havuzunda iş görmez.

## Doğal yazım her içerikte otomatik (2026-12-22) · canlıda (deploy + push)
- `packages/agent/src/prose.ts`: `WRITING` kuralı iş ve sohbet sistem metnine her zaman girer. `withProseCheck`, `write_file` sonrasında metni denetler (md, txt, srt, vtt, html, csv, tsv, json; yalnız okura görünen metin) ve bulguları ya da "temiz" sonucunu ajana döndürür; dosya başına en çok iki tur. `withImageTextCheck`, görsele basılacak tırnak içi yazıyı üretimden önce denetler ve en çok bir kez geri çevirir.
- Kalıplar `human-writing/scripts/patterns.tsv` dosyasından okunur, kopyalanmaz (166 desenin hepsi okunuyor). Skill yoksa denetim çalışmaz, kural yine geçerlidir. Yerel çalışma alanındaki `write_file` de sarılıdır.
- Doğrulama: tsc temiz; testler agent 49, server 92 geçti (5 Postgres testi `TEST_DATABASE_URL` olmadığı için atlandı). Gerçek modelle (Claude Sonnet, yerel): kalıp dolu cümle yakalandı ve ajan düzeltti; iki post metni "temiz" sonucuyla bitti; sohbet yanıtı elle okundu.
- Denenmedi: görsel yazısı denetimi gerçek üretimle, ChatGPT ve diğer modeller.
- Açık: sohbet yanıtı ve iş raporu yalnız kuralla yönlenir, betikle denetlenmez. Eski işler sürdürülürse ilk günkü sistem metnini kullanır, dosya denetimi onlarda da çalışır.
- Canlı denetim: sağlık denetimi geçti, 89 skill (`news-editor` dahil). Uydurma bülten habere çevrildi: tanıtım ifadeleri çıkarıldı, bilgiler atıflı yazıldı, doğal yazım denetimi temiz çıktı.
- Açık: canlıda skill betikleri çalışmıyor (`run_script` 127, sunucuda kum havuzu yok); `news_check.py` bu yüzden `NOT_TESTED` raporlandı.
- Sıradaki adım: push için kullanıcı onayı, sonra sunucuda betik kum havuzu.

## Sohbete sızan araç işaretlemesi düzeltildi (2026-12-22) · canlıda (deploy + push)
- Neden: Claude, araç protokolündeki JSON yerine bazen kendi `<invoke>` biçimini yazıyor, ardından `</tool_calls>`, "Not valid; correcting" gibi notlar ve aynı çağrının (bazen boş) ikizini ekliyordu. Artık metin sohbete sızıyor, boş ikiz gerçekten çalıştırılıyordu.
- `gateway.ts`: konuşmanın sonuna `TOOL_REMINDER` (yalnız Claude, yalnız araçlı istek). `parseToolReply`: sondaki JSON düzeltmesi geçerli sayılır; çağrıdan sonraki metin atılır; yinelenen ve boş ikiz çağrı elenir; çağrıyla gelen tek sözcük (`_end`, `_placeholder`) atılır; çağrısız yanıtta yalnız uçlardaki etiket silinir. `jsonContentStream` ilk boşluğa kadar bekletir.
- Doğrulama: tsc temiz (agent, gateway, server); testler gateway 31, agent 41, server 91 geçti. Gerçek Claude Sonnet ile kayıtlı iş adımları yeniden oynatıldı: JSON olmayan yanıt önce 12'de 6, hatırlatmayla 24'te 0. Yerelde uçtan uca bir iş artıksız bitti.
- Denenmedi: Haiku ve Opus ile oran ölçümü. Eski işlerin geçmişindeki artıklar olduğu gibi kalır.
- Canlı denetim: sağlık denetimi geçti; sayfa okuma, dosya yazma ve geri okuma içeren bir iş canlıda artıksız bitti.
- Sıradaki adım: Haiku ve Opus ile biçim oranını ölçmek.

## Ajan ürettiği görseli görüyor (2026-12-22) · canlıda (deploy + push)
- `Tool.run` artık metin ya da `{ text, images }` döndürebilir. `generate_image` sonucu küçük bir JPEG kopyayla (`imagePreview`, en çok 1200x1500; saydam zemin gri) modele gösterilir. Görsel, bitişik araç yanıtlarından sonra ayrı bir mesajla gider; aynı dosyanın yalnız son sürümü gönderilir, istek başına en çok 4 görsel.
- Aynı dosya bir çalıştırmada en çok 3 kez üretilir; hak bitince ajan kalan kusuru raporlar. Görsel okuyamayan model isteği reddederse (400/404/413/415/422/500) görsel çıkarılıp bir kez daha denenir ve ajana kontrol ettiğini söylememesi yazılır.
- Doğrulama: agent, gateway, server tsc temiz; testler agent 41, gateway 29, server 91 geçti. Gerçek modelle (Claude Sonnet, Mac'te ayrı kapı): "Mutlu Yilar 2072" yazılı kusurlu görselde ajan düzelten istemle yeniden üretti; istenmeyen cümle ve logoyu da raporladı. Tek cümlelik gerçek post isteği yaklaşık 3,5 dakikada bitti (1080x1350 JPG, gerçek logo); ajanın gördüğünü yazdığı rapor görselle karşılaştırıldı, tutuyor. Bu, `.jpg` üretimini Studio'dan uçtan uca (Mac'te) ilk kez doğruladı.
- Aynı işte işaretleme sızıntısı yine görüldü (`</tool_calls>`, `_end`).
- Denenmedi: ChatGPT, OpenRouter ve yerel modellerle görsel kontrolü; görsel reddi yalnız sahte modelle test edildi.
- Canlı denetim: sağlık denetimi geçti; canlı Studio 1080x1080 JPG görseli gerçek logoyla üretti, ajanın görsel kontrol raporu görselle uyuştu. Canlıda kusurlu görselin yeniden üretilmesi görülmedi (kusur çıkmadı).
- Sıradaki adım: sohbete sızan araç işaretlemesini düzeltmek (`parseXmlCalls`).

## Bitmiş sosyal medya postu (2026-12-22) · canlıda (deploy + push)
- Belirti: Studio post yerine zeminsiz süsleme/metin üretiyordu; `.png` her zaman saydam isteniyordu, logo eklenemiyordu.
- `generate_image`: zemin varsayılan dolu, saydamlık yalnız `transparent: true` + `.png`. Yeni `post_size` (1080x1350, 1080x1080), `logo` (adres ya da iş dosyası), `logo_position`. Logo üretimden önce indirilir (`downloadFile`, özel ağ kapalı); son adım bozulursa görsel ham haliyle uyarıyla kaydedilir.
- `apps/server/src/finish-image.ts`: ImageMagick `convert` + `rsvg-convert` ile kırpma ve logo bindirme. Dockerfile'a `librsvg2-bin` eklendi. Bu araçların olmadığı ortamda (Mac/Windows'ta yerel sunucu) logo adımı uyarı verir.
- `open_url` sayfadaki olası logo dosyalarını ajana listeler. Sistem istemi: post istenince bitmiş görsel de üretilir; araç açıklaması kısa brief ister.
- Doğrulama: agent, gateway, server tsc temiz; testler agent 38, gateway 29, server 90 geçti. Uçtan uca: yeni kod Mac'te ayrı kapı ve veriyle açıldı, görsel araçları `node:24-bookworm-slim` konteynerinden çalıştırıldı; tek cümlelik istekle ajan logoyu siteden buldu, 1080x1350 postu ve altyazıyı üretti, yazılar gözle doğrulandı.
- Canlı denetim: sağlık denetimi geçti, konteynerde `convert` ve `rsvg-convert` var. Canlı Studio aynı türden tek cümlelik istekle yaklaşık 2 dakikada dolu zeminli, gerçek logolu 1080x1350 PNG postu ve altyazıyı üretti; yazılar gözle doğrulandı, o işte sohbete işaretleme sızmadı.
- Açık: araç işaretlemesi sohbete sızıyor (`</invoke>`, `</tool_calls>`, `_placeholder`); ajanın görseli görmesi üstteki maddede eklendi.
- Sıradaki adım: işaretleme sızıntısı.

## Sunucuda arka planlı görsel (JPEG) düzeltmesi (2026-12-22) · canlıda (deploy + push)
- Belirti: canlıda `.jpg` görsel isteği "Görsel JPEG'e çevrilemedi" (502) ile bitiyordu. ChatGPT görseli üretiyor, çevirme adımı Linux'ta olmayan `sips` komutunu çağırdığı için görsel atılıyordu. Saydam PNG çalışıyordu.
- Düzeltme: `packages/gateway/src/command.ts` `toJpegCommand` komutu platforma göre seçer (macOS `sips`, Windows PowerShell, Linux ImageMagick `convert`); `deploy/Dockerfile`'a `imagemagick` eklendi.
- Doğrulama: gateway tsc temiz, 29 test geçti (1 yeni). `node:24-bookworm-slim` içinde `convert` ile PNG → JPEG denendi, geçerli JPEG çıktı. Canlı konteynerde aynı dönüştürme komutu geçerli JPEG verdi; Studio'dan uçtan uca `.jpg` üretimi denenmedi (canlı deneme PNG üretti).
- Aynı denemede görülen açık kusurlar: araç çağrısından kalan işaretleme sohbete sızabiliyor (`callsplaceholder </invoke>`, `parseXmlCalls` yalnız düzgün biçimi temizliyor); sunucuda betik/komut çalışma ortamı kurulu değil (`run_command` 127); iş durdurulurken gönderilen mesaj sessizce kaybolabiliyor.
- Sonradan doğrulandı: canlı Studio `.jpg` görseli uçtan uca üretti.

## SETPROJECT ile giriş — dilim 1 (2026-12-20) · canlıda (deploy + push)
- Yayın: SETPROJECT PR #134 birleşti (`7b4c3ed`), `release:deploy` yedekle yayınlandı; `compose.prod.yml` üç `STUDIO_OAUTH_*` değişkenini geçiriyor. İstemci sırrı sunucuda üretildi, `/etc/projectos/.env` (yedek `.env.bak-20261220T142519Z`) ve yeni `/opt/stacks/setustu-studio/studio.env` (600) dosyalarına yazıldı, basılmadı. Studio deploy edildi. Canlı yoklama: `/api/auth/me` `setproject: true`, başlatma SETPROJECT izin ekranına 302 ve durum çerezi, çerezsiz dönüş `/giris?hata=setproject`. Gerçek bir hesapla tam giriş canlıda henüz denenmedi.
- Studio sunucusu `auth.ts`: `AuthStore.ssoLogin` (önce `setprojectSub`, ilk girişte aynı e-postalı hesaba bağlar, yoksa parolasız hesap; SETPROJECT yöneticisi Studio yöneticisi olur, geri alınmaz; oturum 12 saat, etiket "SETPROJECT"). Uçlar `GET /api/auth/setproject/start?next=` (durum + PKCE doğrulayıcı bellekte, durum çerezi `studio_sp`) ve `/callback` (çerez = durum, kod değişimi `<SETPROJECT_URL>/api/oauth/token`, hata → `/giris?hata=setproject`). `/api/auth/me` yanıtında `setproject: true`. `main.ts`: `SETPROJECT_URL`, `SETPROJECT_CLIENT_ID`, `SETPROJECT_CLIENT_SECRET` üçü varsa açılır.
- Web: giriş ekranında "SETPROJECT ile giriş yap" düğmesi (yalnız açıkken) ve hata mesajı. ADR 0005 uygulamaya göre güncellendi.
- SETPROJECT tarafı ayrı depoda: dal `claude/studio-sso`, commit `78f0fd9` (gönderilmedi). Ayrıntı o deponun `PROJECT_STATE.md`'sinde.
- Doğrulama: server tsc temiz, testler 87 geçti (2 yeni: durum çerezi, PKCE, hesap bağlama, yönetici, red); web tsc temiz, 16 test. Yerel uçtan uca (SETPROJECT API + web + ayrı veri klasörlü Studio sunucusu, sahte demo kullanıcı): giriş → izin → Studio oturumu ve `next` dönüşü çalıştı.
- Açık risk: boş bir Studio'da ilk SETPROJECT kullanıcısı (mevcut kural gereği) örtük yönetici olur; canlıda kullanıcılar zaten var.
- Sıradaki adım: kullanıcı onayıyla SETPROJECT push + PR ve yayın (yedek → `release:deploy`, `compose.prod.yml`'e üç env), istemci sırrı sunucuda üretilip SETPROJECT env'ine ve Studio `studio.env`'ine yazılır (basılmadan); sonra Studio deploy.

## OpenRouter sağlayıcısı (2026-12-20) · canlıda (deploy + push)
- Sunucu `settings.ts`: `openrouterKey` (yalnız sunucuda; istemciye `hasOpenrouterKey`), `openrouterModels`. `settingsModel` adı `openrouter/` ile başlayan modeli (iş modeli ya da katman) ağ geçidine değil `https://openrouter.ai/api/v1`'e gönderir; isteğe `provider.data_collection: deny` eklenir. `openrouterCatalog`: herkese açık katalog, ücretsizler önce, ucuzdan pahalıya; fiyat istemciye gitmez; metin dışı ve `:batch` modeller elenir. Uç: `GET /api/settings/openrouter/models` (yönetici, 10 dk önbellek). `/api/models` seçili modelleri anahtar varken ekler.
- `packages/agent` `gatewayClient`'a `extra` gövde alanı. Web: Ayarlar > OpenRouter (`openrouter-panel.tsx`), katman seçicisinde ve iş başlatırken ayrı "OpenRouter" grubu.
- Doğrulama: tsc temiz (shared, agent, server, web, desktop, cli); testler server 85, agent 35, shared 4, web 16, cli 5. Önizlemede gerçek OpenRouter kataloğu yüklendi, arama ve seçim çalıştı. Gerçek anahtarla model çağrısı denenmedi (anahtar yok).
- Sıradaki adım: deploy; yönetici anahtarı Ayarlar > OpenRouter'a girip bir model seçer ve kısa bir işle dener.

## SETPROJECT entegrasyonu (2026-12-20) · tasarım kabul
- Karar: `docs/adr/0005-setproject-entegrasyonu.md`. SETPROJECT kimlik sağlayıcı (OAuth kod + PKCE, yalnız iç kullanıcılar; Owner/Admin Studio yöneticisi), Studio parolası yedek kalır; görevden iş açma outbox webhook ile; geri yazım yalnız iç yorum + bildirim; müşteri açtığı görevler uyarıyla gönderilebilir.
- Sıradaki adım: dilim 1 (ortak giriş). SETPROJECT deposunda (`setustu-project`, dal `codex/projectos-launch-readiness`, takip edilmeyen `.claude/` ve ikon seti var) yeni dal açılacak; önce o deponun `docs/architecture` belgelerine işlenecek.

## CLI (setustu) ve cihaz koduyla giriş (2026-12-20) · canlıda (deploy + push)
- Sunucu `auth.ts`: `tokenOf` (çerez ya da `Authorization: Bearer`), `AuthStore.issue` (etiketli oturum), `DeviceLogins` (bellekte, 10 dk, tek kullanımlık, adres başına 5 bekleyen kod) ve `/api/auth/device`, `/device/token` (açık), `/device/:code` GET/POST (girişli, deneme sınırı). `app.ts`: SSE bekleme zamanlayıcıları artık temizleniyor (her olayda 25 sn'lik zamanlayıcı birikiyordu).
- Web: `/cihaz` onay sayfası (`device-approve.tsx`), `/indir` sayfasına CLI kurulum bölümü.
- `apps/cli`: `config.ts` (ayar dosyası 0600, SETUSTU_API/TOKEN/HOME), `stream.ts` (SSE okuyucu, yanıt stdout, notlar stderr, --json), `commands.ts` (giris, cikis, kim, iş açma, izle, yaz, durdur, onayla/reddet, isler, modeller, bagla, alanlar; `--burada` köprüyü komut süresince açar), `main.ts`. Köprü masaüstünün `work-bridge.ts`, `workspaces.ts`, `ollama.ts` dosyalarını kullanır. `scripts/build.mjs` tek dosya (esbuild masaüstü paketinden); `bundle.mjs` bunu `web/cli/setustu.mjs` olarak sunucu paketine koyar.
- Doğrulama: 8 paket tsc temiz; testler server 82, web 16, desktop 28, cli 5, gateway 28, agent 35 geçti. CLI testleri gerçek sunucu uygulamasını bellekte çalıştırıyor (giriş, onay sorusu, --burada ile dosya yazma, --arka/izle). Bellekte köprü akışı kapanmadığı için CLI testleri `--test-force-exit` ile çalışıyor; köprünün kapandıktan sonra istek atmadığı ayrıca doğrulandı. Paket (828 KB) yerelde çalıştırıldı; `/cihaz` ve `/indir` önizlemede görüldü. Canlı sunucuya karşı denenmedi (deploy yok).
- Bilinen sınır: giriş kapalı yerel sunucuda cihaz uçları yok; orada `SETUSTU_TOKEN` gerekir. Hesabım'da CLI oturumlarını listeleme/iptal yok (yalnız `setustu cikis`).
- Canlı denetim: /cli/setustu.mjs indiriliyor ve derlenen paketle aynı; /api/auth/device kod üretiyor; /cihaz 200; kod bilgisi girişsiz 401. Kodun tarayıcıda onaylanması ve canlıda iş açma kullanıcı girişi gerektirdiği için denenmedi.
- Sıradaki adım: kullanıcı `setustu giris` ile onaylayıp `setustu "selam" --sohbet` ve `--burada` ile denesin.

## Yerel modeller: Ollama + köprü (2026-12-20) · canlıda (deploy + push), masaüstü 0.2.2
- Sunucu: `workspaces.ts` cihaz kaydına `models` (Ollama adları); `localModels(owner)` yalnız açık cihazların modellerini `yerel/<ad>` olarak verir; `callModel`/`chunk`/`localModelFetch` isteği köprüyle cihaza yollar, yanıtı parça parça akıtır (10 dk sessizlik zaman aşımı, iptal). `app.ts`: `yerel/` modelli işler `gatewayClient(fetchImpl=localModelFetch)` ile çalışır; `POST /api/desktop/work/:id/chunk` (cihaz+sahip denetimi, 2 MB sınır); `/api/models` kullanıcının yerel modellerini önbellek dışında ekler.
- Masaüstü: `ollama.ts` (durum, liste, bulut modellerini ayıklama, ilerlemeli indirme, iptal, silme, `/v1/chat/completions` aktarımı; yalnız yüklü model). `work-bridge.ts` `op:'model'` ve `announce()` içinde `models`; liste değişince yeniden bildirim. `main.mts`/`preload.cts`: `models:*` IPC.
- Web: Ayarlar > Yerel modeller (`local-models.tsx`; masaüstü dışında açıklama), model seçicide "Bu bilgisayarda (yerel)" grubu; model listesi 1 dk önbellek.
- Doğrulama: 7 paket tsc temiz; testler server 80, web 16, desktop 28, gateway 28, agent 35 geçti. Ayarlar paneli yerel önizlemede sahte köprüyle görüldü. Gerçek Ollama 0.40.21 ile denendi: `ollama.ts` modeli listeledi ve yanıt aldı; köprü zinciri (gatewayClient → localModelFetch → LocalWorkspaces → Ollama) süreç içinde 2,8 sn'de 7 parçayla yanıt verdi. Paketlenmiş 0.2.2 uygulamasında ve canlı sunucu üzerinden denenmedi.
- Sıradaki adım: kullanıcı 0.2.2'yi kurup Ayarlar > Yerel modeller'i ve yerel modelle bir işi denesin. Küçük modeller araç çağrısında zayıf kalabilir.

## Arayüz: Mac güncellemesi, resim önizlemesi, seçiciler (2026-12-17) · canlıda (deploy + push)
- Mac'te "Yeniden başlat" çalışmıyordu (imzasız paket, Squirrel kurmayı reddediyor). `app-update.tsx`: Mac'te düğme yerine "İndirme sayfasını aç" (sistem tarayıcısında /indir) ve kurulum talimatı. Arayüz sunucudan geldiği için eski kurulu uygulamalarda da geçerli. Commit `fb45c58`.
- `composer.tsx`: görsel ekler 112 px kare önizleme (yükleniyor/hata katmanı, köşede kaldır). `project-picker.tsx` yeni; çalışma yeri ve proje seçicileri mesaj kutusunun altında, izin notu sağda; açık işte salt okunur. Commit `5e70a79`.
- Doğrulama: web tsc temiz, 16 test geçti; yerel önizlemede 1280 px düzen, önizleme ve proje menüsü görüldü, konsol hatası yok. Canlı ekranda ve masaüstünde klasör seçici görülmedi.
- Not: çalışma alanı `.claude/launch.json` Next'i pnpm yerine `node .../next/dist/bin/next dev setustu-ai-studio/apps/web` ile başlatıyor (pnpm bağımlılık denetimi takılıyor). Repoya girmez.
- Sıradaki adım: kullanıcı Mac'e 0.2.1'i elle kurup Ayarlar > Yedekler'de klasör seçimini denesin; age anahtarını parola yöneticisine kopyalasın.

## Aktif işler

- Faz 3 (MVP), Claude Code, dal `feat/faz3` (GitHub'a push edildi; depo herkese açık, sunucu IP'si depoda yok). Son iş: masaüstünde yerel çalışma alanları ve uygulama içi terminal (aşağıda).

## Bilgisayara yedek (2026-12-17) · sunucu canlıda (deploy + push), masaüstü 0.2.1 yayımlandı
- backup.sh: açık anahtar tanımlıysa şifreli kopya her zaman üretilir (Drive'dan bağımsız); en yenisi veri biriminde `yedek/<ad>.age` + `yedek/son.json` (ad, zaman, bayt, sha256), uid 10001, 700/600; eskiler silinir. `yedek/` yedeğe girmez. Şifreleme başarısızsa çalışma başarısız sayılır.
- Sunucu: `GET /api/backups/latest` (yalnız yönetici) şifreli dosyayı akıtır (`x-backup-sha256` başlığı); `son.json`daki ad desene uymazsa ya da yol içerirse 404. `/api/backup-status` artık `download` alanı taşır.
- Masaüstü: `local-backups.ts` açılıştan 1 dk sonra ve 6 saatte bir denetler; yeni yedek varsa seçilen klasöre `.part` üzerinden indirir, sha256 tutmazsa atar; en yeni 30 `studio-*.tar.gz.age` kalır, başka dosyalara dokunmaz. Ayar `userData/yerel-yedek.json`; varsayılan klasör `Belgeler/Setüstü Studio Yedekleri`. IPC: backup:state/run/choose/reveal, olay backup:state. Yönetici değilse 'not-admin' ile sessiz.
- Arayüz: Ayarlar > Yedekler'de "Son yedeği indir" (web ve masaüstü) ve masaüstünde "Bu bilgisayardaki yedekler" (klasör, son kayıt, sayı, Klasör seç/Klasörü aç/Şimdi kaydet). Bilgisayardaki kayıt hata verirse ya da 48 saatten eskiyse kenar çubuğu uyarısına da düşer.
- `restore-from-drive.sh`: denetim modunda, silinen geçici dosyayı gösteren yanıltıcı öneri satırı gizlendi.
- Doğrulamalar: 7 pakette tsc temiz; server 78 (+1 indirme ucu), web 16, desktop 25 (+5 yerel yedek: indirme+sha, bozuk indirme, yönetici değil/kötü ad, klasör değiştirme+30 sınırı, yazılamayan klasör). Canlı: deploy sağlık denetimi geçti; backup.sh exit 0, tatbikat geçti, Drive md5 doğrulandı, `yedek/` 700 ve dosyalar 600 uid 10001, durum ok:true (benzetilen hata kalktı). `/api/backups/latest` ve `/api/backup-status` oturumsuz 401. Sunucudaki şifreli kopya sha256'sı son.json ile tuttu ve Mac'teki anahtarla açıldı (auth.json, jobs, state, search.db). Yönetici oturumuyla indirme düğmesi ve Ayarlar > Yedekler ekranı DENENMEDİ (canlıda oturum yok). Elektron penceresinde elle denenmedi.
- Kırmızı uyarı arayüzde görülmedi: hata benzetimi canlıda kaldırıldı, normal yedek alındı.
- Masaüstü 0.2.1 (canlıdaki 0.2.0'dan sonraki ilk sürüm): mac arm64/x64 dmg+zip ve Windows x64 exe. electron-builder `&` içeren yolu reddettiği için çıktı `-c.directories.output=<TMPDIR>/studio-release` ile alınıp `apps/desktop/release/`a kopyalandı; `pnpm --filter` bağımlılık denetiminde takıldığı için `npx --no-install electron-builder` doğrudan çalıştırıldı. Paket asar'ında `backup:choose` var.
- Sıradaki adım: oturum açıkken Ayarlar > Yedekler ve "Son yedeği indir"; masaüstünde 0.2.1'e güncelle (Mac imzasız olduğu için elle kurulum), sonra klasör seçimi ve otomatik kaydı uygulamada dene. Kullanıcı age anahtarını parola yöneticisine kopyalamalı.

## Yedekte insan hatasını azaltan önlemler (2026-12-17) · canlıda (deploy + push 2026-12-17)
- backup.sh baştan yazıldı: veri biriminde hariç listesi (guncelleme, run, home, backup-status.json) dışındaki HER ŞEYİ yedekler (önceki sabit liste projects.json'u kaçırıyordu). Her gece: arşiv → restore.sh tatbikatı (geçmezse başarısız) → age şifreli Drive kopyası + md5 karşılaştırması → yalnız başarıdan sonra temizlik (yerelde 14 gün, en yeni 7 kalır; Drive'da 90 gün, en az 30 kalır) → veri birimine `backup-status.json` (uid 10001, 600). flock ile çakışma önlenir; ERR tuzağı başarısızlığı durum dosyasına yazar.
- Sunucu: `backup-status.ts` + `GET /api/backup-status` (yalnız yönetici). Sorun: son çalışma başarısız, son başarılı yedek > 26 saat (cron silinmesi/sunucu kapanması da buraya düşer), Drive kapalı ya da > 26 saat, dosya yok/bozuk. Dockerfile: `BACKUP_STATUS_FILE`, ayrıca `BILGE_FEEDBACK_FILE=/data/bilge-feedback.jsonl` (önce birimin dışına, /.data'ya yazıyordu → her deploy'da kaybolurdu; canlıda dosya yoktu, kayıp yok).
- Arayüz: yöneticiye kenar çubuğunda kırmızı "Yedekte sorun var" uyarısı (30 dk'da bir yenilenir), Ayarlar > Yedekler bölümünde ayrıntı.
- deploy.sh: her deploy'da cron satırını yeniden kurar (diğer satırlara dokunmaz) ve sonda son yedek durumunu yazar. `deploy/restore-from-drive.sh`: Mac'ten tek komutla Drive'daki yedeği indirir, Mac'teki anahtarla çözer, sunucuda denetler; `GERI_YUKLE=evet` ile geri yükler.
- Doğrulamalar: 7 pakette tsc temiz; server 77 (+4: durum değerlendirme 3, uç yetkisi 1), web 16; üç betikte `bash -n` temiz. Yeni backup.sh, restore-from-drive.sh ve arayüz canlıda ÇALIŞTIRILMADI (deploy otomatik modda onay bekliyor).
- Sıradaki adım: deploy + push; canlıda backup.sh çalıştır (durum dosyası, tatbikat, md5), `RCLONE_CONFIG=/dev/null` ile Drive hatası benzet ve uyarının arayüzde çıktığını gör, sonra normal çalıştırıp uyarının kalktığını gör; restore-from-drive.sh'ı denetim modunda dene.

## Yedekleme (2026-12-17) · sunucuda kurulu, Drive'a şifreli kopya
- Uzak kopya açıldı: `backup.env` → `BACKUP_RCLONE_REMOTE=gdrive:setustu-studio-yedek` (rclone `drive.file` kapsamı; aynı remote'u setathlon yedeği de kullanıyor, ayrı klasör) ve age açık anahtarı. Gizli anahtar yalnız Mac'te: `~/.config/setustu-studio/yedek-age.key` (600); kullanıcının parola yöneticisine kopyalaması gerekiyor. Drive'da saklama süresi yok (--immutable, silinmez; günlük ~4 KB).
- Doğrulama: yedek Drive'a gitti (`.age`, 4277 bayt); Drive'dan indirilip Mac'teki anahtarla çözüldü, sha256 sunucudaki arşivle aynı, 9 girdi. Sunucuda `.age` geçici dosyası kalmadı.
- `deploy/backup.sh`: auth.json, state/, jobs/, memory.json, settings.json ve search.db (node:sqlite backup API ile tutarlı kopya) → `/opt/backups/setustu-studio/studio-<UTC>.tar.gz` + `.sha256`, root'a özel (700/600). 14 gün saklanır. home/ (CLI oturumları, anahtar taşır), guncelleme/ ve run/ dışarıda. Canlıda Postgres yok; veri Docker biriminde dosya, yazmalar atomik (tmp + rename).
- `deploy/restore.sh <arşiv>`: tatbikat (sağlama toplamı, tüm JSON/JSONL, search.db integrity_check; ağsız konteynerde, canlıya dokunmaz). `--yes` ile gerçek geri yükleme: önce o anki yedeği alır, konteyneri durdurur, yedeklenen kısımları değiştirir, sağlığı bekler.
- `deploy.sh` iki betiği her sürümde `/opt/stacks/setustu-studio/` klasörüne yollar. Cron (root): `40 3 * * *` → `/var/log/setustu-studio-backup.log` (diğer iki cron satırı korundu).
- Doğrulamalar: ilk yedek alındı (9 girdi). Tatbikat geçti (1 iş, 5 olay, 2 kullanıcı, search.db ok). Bozuk arşiv sağlama toplamında yakalandı. Tam geri yükleme ayrı birimde, ağsız bir deneme konteyneriyle yapıldı: sağlıklı açıldı, 2 kullanıcı ve iş yüklendi, oturumsuz istek 401; deneme konteyneri ve birimi silindi. `--yes` yolu canlıda çalıştırılmadı (kesinti olur). İlk gece çalışması henüz olmadı.
- Açık riskler: Gizli anahtar tek kopya (Mac); kullanıcı parola yöneticisine almalı. Yedek başarısızlığı için uyarı yok (yalnız log). Drive kopyaları elle temizlenmeli.

## PDF ve görsel ekleme (2026-12-17) · canlıda
- Yükleme türü uzantıdan değil içerikten (`sniff`): PDF, PNG/JPEG/GIF/WebP, düz metin; başkası 415. Sınırlar: metin 2 MB, PDF 15 MB, görsel 3,75 MB (aşılırsa 413).
- PDF: metin yüklemede `pdftotext` (poppler) ile çıkarılır. Metinsiz (taranmış) PDF ve kurulu olmayan araç 422 ile açık mesaj verir. İş klasörüne PDF ile birlikte `ekler/<ad>.pdf.txt` yazılır. Sohbette metin mesaja gömülür, işte ajana `.txt` yolu verilir. Dockerfile'a `poppler-utils` eklendi (bir sonraki deploy'da imaj yeniden kurulur).
- Görsel: mesajla birlikte modele gider (ajan `ChatMessage.images`, kuyruğa düşen mesajlar dahil). İstek başına en çok son 4 görsel gönderilir, eskiler "[Görsel: ad] (daha önce gösterildi)" olur. Token tahmini base64'ü saymaz (görsel başına ~1600).
- Ağ geçidi: kullanıcı mesajı OpenAI biçiminde `[text, image_url(data:…)]` parçaları kabul eder (yalnız data: adresi ve 4 tür, mesaj başına 8 görsel, görsel başına ~5 MB base64; gövde sınırı 40 MB). Claude: `--input-format stream-json` ile tek kullanıcı mesajı (metin + görsel blokları). ChatGPT: görseller geçici dosyaya yazılıp `codex exec … - --image <dosya>`; iş bitince silinir. HTTP sağlayıcılara parça olduğu gibi gider.
- Arayüz: mesaj kutusu PDF ve görsel kabul eder, görsel ekte küçük önizleme; gönderilen mesajda görsel ekler küçük resim olarak görünür, tıklayınca çıktı panelinde açılır.
- Doğrulamalar: 7 pakette tsc temiz; agent 35, gateway 28, shared 4, server 73 (+3 test, biri gerçek pdftotext), web 16, desktop 20. Gerçek model denemesi: canlı konteynerdeki Claude CLI (haiku) stream-json görselini okudu ("Kırmızı"); Codex `--image` yerelde okudu ("Kırmızı"); canlıda ChatGPT hesabı bağlı olmadığından orada denenmedi. Tarayıcıda yerelde: PNG + PDF yüklendi, önizleme ve mesajdaki küçük resim göründü, `fatura.pdf.txt` oluştu (yerel ağ geçidi çalışmadığı için model yanıtı yok).
- Canlı doğrulama (deploy sonrası): konteynerde `/usr/bin/pdftotext` var ve örnek PDF'ten metni çıkardı; canlı ağ geçidine (port 8317) claude-haiku ile görselli istek HTTP 200 ve "Kırmızı" döndü; sağlık denetimi geçti. Arayüzden canlıda uçtan uca ek yüklenmedi.
- Açık riskler: Görsel desteği olmayan yerel modeller (Ollama/LM Studio metin modeli) görselli istekte sağlayıcı hatası verir. Taranmış PDF için OCR yok.

## İş yeniden adlandırma ve iş başına model (2026-12-17) · canlıda
- Ad: işe ayrı `title` alanı (task = ilk mesaj, değişmez). `PATCH /api/jobs/:id` {title, model, tier}; title: null özgün göreve döner. Arama başlık + görevde arar. Arayüz: kenar çubuğunda "…" → "Yeniden adlandır" ya da ada çift tıklama; Enter/odak kaybı kaydeder, Esc vazgeçer. Başlık, Projeler ve Kullanım ekranları da yeni adı gösterir.
- Model: işe `model` alanı (null = katmanın Ayarlar'daki modeli). İş açarken `model` gönderilebilir; sonradan PATCH. Ajanın her model çağrısı (sıkıştırma dahil) bu adla gider. `GET /api/models`: ağ geçidinin /models listesi (60 sn önbellek; anahtar istemciye gitmez). Mesaj kutusundaki seçici: "Katman" (altında eşlendiği model) ve "Bu iş için model" grupları; sürdürürken seçilen katman/model işe kaydedilir.
- pg: `title`, `model` kolonları eklendi (alter table … if not exists); upsert artık title/tier/model'i de günceller.
- Doğrulamalar: 7 pakette tsc temiz; agent 34, gateway 25, shared 4, server 70 (2 yeni test), web 16, desktop 20. Tarayıcıda yerelde: yeniden adlandırma (menüden, Enter), yenilemeden sonra ad kalıyor, aramada bulunuyor, ilk mesaj değişmiyor; katman değiştirip gönderince iş tier=g kaydı. "Bu iş için model" grubu yerelde görülemedi (yerel ağ geçidi anahtarı eşleşmedi); sunucu testinde model çağrıya gidiyor.
- Açık riskler: Ağ geçidi listesine ulaşılamazsa yalnız katmanlar görünür. Model adı ağ geçidinde yoksa iş, ağ geçidinin hatasıyla başarısız olur.
- Canlı: deploy edildi, sağlık denetimi geçti; konteynerdeki ağ geçidi /models 200 ile claude-opus, claude-sonnet, claude-haiku, chatgpt döndü (anahtar yazdırılmadan, konteyner içinden). Arayüzde seçicinin canlıda açılması kullanıcı tarafından görülmedi.
- Sıradaki adım: canlıda bir işte ChatGPT seçip yanıtın geldiğini gör.

## Token sayımı ve token tavanı (2026-12-17) · canlıda
- Sorun: Claude/ChatGPT hesap yolu (CLI) kullanım bildirmiyordu; token sayacı hep 0'dı, dolar tavanı da maliyet bilinmediği için hiç çalışmıyordu.
- Gateway: her yanıt OpenAI biçiminde `usage` taşır. Claude CLI'nin result olayındaki usage (önbellekten okunan/yazılan giriş dahil) kullanılır; ChatGPT (Codex) stderr'deki "tokens used" toplamından ayrılır; ikisi de yoksa 4 karakter ≈ 1 token tahmini. Akışta OpenAI'nin `include_usage` biçimi: boş `choices` ile son parça. HTTP sağlayıcılara `stream_options.include_usage` gider.
- Ajan: ağ geçidi kullanım vermezse istemci aynı tahmini yapar (`withEstimate`). Yeni `tokenBudget`: çalıştırmada giriş+çıkış toplamı tavanı aşınca iş durur, nedeni akışta yazar. Dolar tavanı ayarda kalır (maliyet bildiren geçitte çalışır) ama arayüzden kaldırıldı.
- Ayarlar: "Çalışma sınırları"nda dolar alanı yerine "Token tavanı" (varsayılan 2.000.000, 10.000–100.000.000; ortam `JOB_TOKEN_BUDGET`).
- Doğrulamalar: 7 pakette tsc temiz; agent 34, gateway 25, shared 4, server 68, web 16. Tarayıcıda yerelde Ayarlar alanı ve sınır uyarısı denendi (kaydedilmedi). Gerçek Claude/ChatGPT CLI ile canlı token sayımı denenmedi.
- Açık riskler: Codex'in stderr biçimi değişirse tahmine düşer. Tahmin kaba (Türkçe metinde gerçek token sayısından sapabilir).
- Canlı: deploy edildi, sağlık denetimi geçti, yeni kod konteynerde (sunucu ve gateway paketlerinde). Canlı ayar dosyasında tokenBudget yok, varsayılan 2.000.000 geçerli. Gerçek hesapla token sayımı henüz görülmedi.
- Sıradaki adım: canlıda bir iş çalıştırıp token sayacının dolduğunu gör.

## İş silme, arama ve dosya ekleme (2026-12-17) · canlıda
- Silme: `DELETE /api/jobs/:id` (yalnız sahibi). Çalışıyorsa durdurur; konuşma, olaylar, onaylar, iş klasörü ve arama dizini kaydı gider (pg: `delete from jobs` + cascade; dosya kalıcılığı: klasör silinir). Hafıza olguları kalır. Arayüz: kenar çubuğunda iş satırındaki "…" menüsü, iki adımlı onay.
- Arama: `GET /api/jobs?q=`. Başlıkta Türkçe harf/aksan/büyük-küçük duyarsız eşleşme, ardından konuşma içeriği (SQLite FTS arama dizini; yalnız bitmiş ve dizinlenmiş işler). Arayüz: kenar çubuğunda "İşlerde ara" (250 ms gecikmeli).
- Ekler: `POST /api/uploads` (çok parçalı, alan `file`), yalnız metin dosyası (UTF-8, NUL yok), en çok 2 MB, kullanıcı başına 10 bekleyen ek, bellekte 1 saat. İş açarken/mesajla `attachments: [id]`; dosya `ekler/<ad>` olarak iş klasörüne yazılır. Sohbette ya da yerel klasör işinde içerik model mesajına gömülür (toplam 30.000 karakter), sunucu işinde ajana read_file ile okuması söylenir. `user_message` olayı `attachments` taşır; arayüzde mesajın üstünde dosya etiketi (tıklayınca çıktı panelinde açılır). Mesaj kutusunda ataş düğmesi, sürükle-bırak ve yapıştırma.
- Doğrulamalar: 7 pakette tsc temiz; server 67 (yeni `job-actions.test.ts` 4 test), web 16, agent 32, gateway 23, shared 4, desktop 20. Tarayıcıda yerelde denendi: CSV eki yüklendi, PNG reddedildi, etiket mesajda göründü ve çıktı panelinde açıldı, arama buldu/bulmadı, silme işi listeden düşürüp yeni işe döndü. Gerçek modelle denenmedi (yerelde model yok).
- Açık riskler: PDF/görsel eki yok. Bekleyen ekler bellekte; sunucu yeniden başlarsa kaybolur (kullanıcı yeniden ekler). Yeni ve henüz dizinlenmemiş işlerin içeriği aramada çıkmaz, başlığı çıkar.
- Canlı: deploy edildi (sağlık denetimi geçti; `/api/uploads` ve `?q=` oturumsuz 401, yeni kod konteynerde). Gerçek modelle ek okuma canlıda henüz denenmedi.
- Sıradaki adım: kullanıcı canlıda bir dosya ekleyip sorsun; sonraki eksik grubu seçilsin.

## Gateway kuyruğu ve akan yanıt (2026-12-16) · canlıda
- Gateway: tek istek kilidi (her ikinci isteğe 429) kalktı. Aynı anda `concurrency` (vars. 3, `SETUSTU_GATEWAY_CONCURRENCY`) istek çalışır, fazlası en çok 20 bekleyen sıraya girer; sıra doluysa 429 + `Retry-After: 3`. Süre sıradan çıkınca başlar; bekleyen istemci ayrılırsa sıradan düşer.
- Gateway akış: araçlı (ajan) Claude çağrısında JSON `content` alanı geldikçe akıtılır (`jsonContentStream`); araç çağrısı sonda tek parça.
- Ajan model istemcisi: `onDelta` verilince `stream: true` ister ve SSE'yi okur (araç çağrısı parçalarını birleştirir). Meşgul 429'u (Retry-After'lı) 6 kez bekleyip yeniden dener; kota 429'u okunur hata metniyle düşer (ham JSON yok).
- Yeni geçici iş olayı `delta`: dinleyiciye gider, kayda/geçmişe girmez. Arayüz taslağı imleçle canlı yazar, tam mesaj gelince yerini alır.
- İş olay akışı: boşta 20 sn'de bir `ping`, `X-Accel-Buffering: no`.
- Doğrulamalar: 7 pakette tsc temiz; agent 32, gateway 23, server 63 (+5 atlandı), web 15, shared 4, desktop 20 (+1 atlandı). Gerçek modelle canlıda denenmedi.
- Açık riskler: Codex (ChatGPT) yanıtı akmaz, sonda tek parça gelir. Akışta token sayısı yine 0. Masaüstü uygulamadaki yerel gateway yeni sürüm yayımlanana kadar eski (tek istek) davranışta.
- Canlı: deploy edildi (sağlık denetimi geçti; yeni kod `/app/server/main.mjs` ve `/app/gateway/gateway.mjs` içinde doğrulandı). Gerçek modelle akış canlıda henüz denenmedi.
- Sıradaki adım: kullanıcı canlıda bir sohbet açıp yanıtın akışını görsün; isterse masaüstü 0.2.1 yayımı.

## Kullanıcı yalıtımı ve roller (2026-12-16) · canlıda
- İş (`ownerId`), proje (`ownerId`) ve hafıza olgusu (`owner`) sahibine bağlı; kural `apps/server/src/owner.ts` (`canSee`). Sahipsiz eski kayıtlar yöneticinin. Giriş kapalıyken tek yerel kullanıcı (`LOCAL`) her şeyi görür.
- Başkasının işine tüm `/api/jobs/:id/*` rotaları, onay kararı ve izin değişikliği 404 döner. İş listesi (pg: `owner_id` sütunu + indeks; dosya kalıcılığı: süzgeç) kullanıcıya göre.
- Hatırlama (recall) yalnız işin sahibinin görebildiği konuşmalardan parça getirir; hafıza ekleme/unutma/silme sahibine göre, 300 sınırı kullanıcı başına.
- Roller: `AuthStore` `admin` işareti; hiç işaret yoksa ilk açılan kullanıcı yönetici. Ayar yazma/deneme ve `/api/accounts*` yalnız yönetici. `/api/auth/me` `admin` döner.
- Yeni rotalar: `/api/users` (liste/ekle), `/api/users/:email` (sil), `/:email/admin`, `/:email/reset` (yönetici); `/api/auth/password` (kendi parolası, diğer oturumlar kapanır). Son yönetici silinemez/yetkisini bırakamaz.
- Canlı tarayıcı oturumu (sid) ilk açana bağlı.
- Arayüz: Ayarlar > Hesabım (parola), Ayarlar > Kullanıcılar (yönetici); üye model hesapları/bağlantı/katman/sınır bölümlerini görmez (`users-panel.tsx`, `settings-app.tsx`).
- Doğrulamalar: 7 pakette tsc temiz; server 62 test (+5 Postgres atlandı; yeni `isolation.test.ts` 5 test), web 14, agent 30, shared 4. Arayüz tarayıcıda denenmedi.
- Açık riskler: Bilge değerlendirme kayıtları hâlâ ortak. Cihaz/sid sahiplik haritaları bellekte.
- Canlı: deploy edildi (sağlık denetimi geçti, `/api/users` oturumsuz 401). Kullanıcı kararıyla canlıdaki iki hesap da `admin: true` işaretlendi (yalnız bu alan değişti).
- Sıradaki adım: kullanıcı Ayarlar > Kullanıcılar ve Hesabım'ı canlıda denesin; mükerrer hesabı isterse silsin.

## Yerel çalışma alanları ve uygulama içi terminal (2026-12-16)
- Karar (kullanıcı): "Sunucu + yerel araçlar". Arayüz, modeller ve hesaplar sunucuda kalıyor; ajanın dosya ve komut araçları masaüstü uygulaması açıkken kullanıcının seçtiği klasörde çalışıyor. Terminal: gerçek kabuk (zsh/PowerShell) sekmeler hâlinde, ajanın komutları "Ajan" sekmesinde canlı.
- Sunucu: `apps/server/src/workspaces.ts` (`LocalWorkspaces`: cihaz kaydı, SSE çağrı akışı, yanıt, süre/iptal; `workspaceTools`: list_files, read_file, write_file, run_command, onay zorunlu). Rotalar: `GET /api/workspaces`, `PUT /api/desktop/workspaces`, `GET /api/desktop/work?device=`, `POST /api/desktop/work/:id?device=` (giriş açıksa oturum çereziyle, kapalıysa yalnız 127.0.0.1). İşte `workspaceId` alanı (şema, jobs, pg sütunu `workspace_id`); sistem metnine çalışma alanı bölümü ekleniyor; onay kartında komutun hangi klasörde çalışacağı yazıyor.
- Sahiplik: cihaz, onu ilk kaydeden giriş yapmış kullanıcıya bağlı (`requireAuth` kullanıcı e-postasını isteğe ekliyor). Başka kullanıcı o cihazın klasörlerini göremez, iş açamaz, kaydı ezemez, çağrı akışını dinleyemez, yanıt taklit edemez (test var). Cihaz listesi yalnız bellekte; sunucu yeniden başlayınca uygulama yeniden kaydoluyor.
- Masaüstü: `src/workspaces.ts` (klasör deposu `userData/workspaces.json`, yol içerme kontrolü sembolik bağlantı dahil, ağaç listesi, ikili dosya reddi, yazmadan önce `userData/yedekler/<alan>` altına yedek, kabukta komut), `src/work-bridge.ts` (oturum çereziyle bağlanan köprü), `src/terminals.ts` (`@lydell/node-pty`). IPC `ws:*`, `term:*`; preload `workspaces`, `terminal`.
- Web: `workspace-picker.tsx` (yazma kutusunun üstünde "Çalışma yeri" seçici, klasör ekle/aç/kaldır), `terminal-panel.tsx` yeniden yazıldı (xterm; Ajan sekmesi + kabuk sekmeleri). Kök layout'taki tema betiği `next/script` beforeInteractive'e taşındı (React uyarısı).
- Uçtan uca deneme hatası düzeltmeleri: `write_file` nesne içeriği JSON metni olarak yazıyor (önce 0 baytlık dosya çıkıyordu); Docker yoksa `run_script`/`run_command` modele açıklayıcı mesaj dönüyor.
- Paket: sürüm 0.2.0 (dmg/zip arm64+x64, Windows exe; derleme çıktısı `&` içermeyen bir klasöre yazılmalı, electron-builder yoldaki `&`'i reddediyor), `asarUnpack` node-pty, `pnpm-workspace.yaml` `supportedArchitectures` (darwin/win32, arm64/x64).
- Doğrulamalar: 7 pakette tsc temiz. Testler: server 57 (+5 Postgres atlandı), agent 30, shared 4, web 14, desktop 20 (+1 gerçek pty testi kum havuzunda atlanıyor, dışarıda geçti). Yerelde Electron geliştirme sürümü yerel sunucuya bağlandı: sunucu klasörü "çevrimiçi" gördü, seçici klasörü listeledi, terminal o klasörde zsh açtı. Gerçek modelle yerel klasörde iş ÇALIŞTIRILMADI (yerel gateway anahtarı kullanılamadı); bu akış sunucu rota testiyle (sahte model) doğrulandı.
- Açık riskler: xterm'e klavye girdisi elle denenmedi; Windows'ta PowerShell ve node-pty gerçek makinede denenmedi; Mac paketi imzasız olduğu için kendini güncelleyemiyor (0.2.0 elle indirilmeli).
- Canlı (2026-12-16): sunucu deploy edildi (sağlık denetimi geçti, `/api/workspaces` oturumsuz 401); 0.2.0 paketleri `/guncelleme` altında yayımlandı (latest.yml ve latest-mac.yml 0.2.0, exe ve dmg'ler 200). Kod push edildi.
- Sıradaki adım: kullanıcıyla canlıda bir klasörde gerçek iş denemesi.

## studio.esensogutma.com yapısı, giriş, otomatik güncelleme, Windows ve Mac paketleri (2026-12-16) · commit edildi, push edilmedi (feat/faz3)
- Yapılanlar:
  - Tek adres yapısı: sunucu arayüzü (`STATIC_DIR`, `apps/server/src/static.ts`), API'yi ve güncelleme dosyalarını (`UPDATES_DIR` → `/guncelleme/*`) aynı kökenden sunuyor. Arayüz `STUDIO_EXPORT=1` ile statik dışa aktarılıyor (`apps/web/.next-export/`).
  - Kendi giriş sistemi (`apps/server/src/auth.ts`). Parolalar scrypt ile saklanıyor, oturum kimliğinin yalnız SHA-256 özeti tutuluyor ve oturum 30 gün sürüyor. Çerez HttpOnly ve SameSite=Lax, https'te Secure. Giriş denemesi IP ve e-posta başına 15 dakikada 8 ile sınırlı. GET dışındaki isteklerde Origin denetimi var. `PUBLIC_URL` verilince giriş kendiliğinden açılıyor (`AUTH=off` ile kapanır). Kullanıcı aracı: `create-user.ts` (`--liste`, `--sil`).
  - Arayüz: `/giris` sayfası, 401'de girişe yönlendirme (`apps/web/lib/api.ts`), Ayarlar > Sunucu'da oturum ve "Çıkış yap", giriş gerektirmeyen `/indir` sayfası (sürümü `latest*.yml` dosyasından okuyor).
  - Masaüstü: paketlenmiş uygulama varsayılan olarak `https://studio.esensogutma.com` adresini açıyor; uzak kipte yerel Gateway ve CDP kapısı kapalı. Sunucuya ulaşılamazsa açıklayıcı bir hata sayfası gösteriliyor.
  - Otomatik güncelleme: `apps/desktop/src/updater.ts` (electron-updater, generic besleme `https://studio.esensogutma.com/guncelleme/`). Uygulama açıldıktan 15 sn sonra, ardından 4 saatte bir denetliyor. Güncelleme arka planda iniyor. Kenar çubuğunda "Yeni sürüm hazır" bildirimi ve Ayarlar > Uygulama bölümü var.
  - Paketler (`apps/desktop/electron-builder.yml`, sürüm 0.1.0): `release/setustu-studio-setup-0.1.0.exe` (Windows x64, NSIS) ile Mac için arm64 ve x64 `.dmg` ve `.zip`. Mac paketi ad-hoc imzalı ve kendini güncelleyemiyor (Developer ID yok).
  - Sunucu adresi bilerek depoda yok (depo herkese açık): yerelde `.data/sunucu.txt`, git'e girmez.
  - VPS (<sunucu-ip>, Ubuntu 24.04, paylaşımlı; 80/443 portlarını `/opt/stacks/core` altındaki Nginx Proxy Manager tutuyor): Studio, `/opt/stacks/setustu-studio` altında tek konteyner olarak çalışıyor (`setustu-studio`, `proxy` ağı, dışarıya port açık değil, 3 GB bellek sınırı). Konteynerde sunucu ve gateway birlikte, Claude ve Codex CLI'ları kurulu. Veriler `setustu-studio_studio-data` biriminde. Dosyalar: `deploy/Dockerfile`, `entrypoint.sh`, `compose.yaml`, `deploy.sh`, `publish-release.sh`, README. Sunucu `HOST` ortam değişkeniyle 0.0.0.0'ı dinleyebiliyor (varsayılan 127.0.0.1). SSH anahtarı `~/.ssh/id_ed25519_setustu` (ssh config'de `setustu-vps`).
  - DNS: Cloudflare'de `studio.esensogutma.com` için A kaydı açıldı (<sunucu-ip>, proxy kapalı, kayıt kimliği 49d6ef4d43e55a67d9f83de5454080d7).
  - Ajanların kod çalıştırma kutusu sunucuda kapalı. Docker soketi paylaşılan sunucuda tüm sitelere erişim vereceği için bağlanmadı.
  - Windows düzeltmeleri: `.exe` çözümleme ve PowerShell ile JPEG dönüşümü (`packages/gateway/src/command.ts`), `key.ts` dosyasında `dirname`.
- Doğrulamalar (sunucu): `deploy.sh` ile sunucuda konteyner derlendi, sağlıklı; NPM konteynerinden `/giris` 200, `/api/skills` 401. Sunucudaki 45 konteynerin hepsi ayakta, setustu.com, korayakarsu.com ve kahveoyunlari.com cevap veriyor. İmaj daha önce yerelde de derlenip denendi.
- Doğrulamalar (yerel): 7 pakette tsc temiz. Testler: shared 4, agent 28, gateway 20, skills 3, server 42, web 15, desktop 13, hepsi geçti. Dağıtım paketi yerelde VPS düzeniyle denendi (gateway ve `run-server.sh` ayrı süreçler). Sayfalar 200, oturumsuz API 401, yanlış parola 401, başka Origin 403, doğru giriş 200 ve HttpOnly çerez, oturumla 88 skill, çıkıştan sonra 401, yol aşımı 404 döndü; sunucu gateway anahtarını aldı. Giriş ve indirme sayfaları tarayıcıda görüldü. Mac arm64 paketi açıldı ve uzak adrese bağlanmaya çalıştı (DNS kaydı henüz yok).
- Açık riskler:
  - Studio kullanıcısı ve Claude/ChatGPT girişleri henüz yapılmadı (kullanıcı yapacak, komutlar deploy/README.md'de).
  - Windows paketi gerçek bir Windows makinesinde denenmedi. Paketler imzasız: Windows'ta SmartScreen uyarısı, Mac kendini güncelleyemiyor.
  - Ajan tarayıcı paneli ve kod çalıştırma kutusu sunucuda çalışmıyor.
  - macOS paket adı ASCII (`Setustu AI Studio.app`); "ü" içeren adla Electron açılışta çöküyordu. Görünen ad Türkçe.
- Canlı (2026-12-16): NPM yönlendirmesi ve SSL kullanıcı tarafından eklendi; https://studio.esensogutma.com açık. `/`, `/giris`, `/indir`, `/api/health` 200, `/api/skills` 401. Giriş sayfası maskotlu iki sütunlu tasarımla yenilendi (`apps/web/components/studio/login-form.tsx`, görsel `public/brand/maskot.webp`); geniş ekran, mobil ve hata durumu tarayıcıda görüldü. Dockerfile artık `/app` izinlerini düzeltiyor (600 izinli görsel 500 hatası vermişti).
- Giriş hatası düzeltildi: `AuthStore` kullanıcı dosyasını yalnız açılışta okuyordu; sunucu çalışırken `create-user` ile açılan hesap görülmüyor ve doğru bilgiler 401 alıyordu. Artık her işlemde dosyanın değişme zamanına bakıp yeniden okuyor; kendi yazımından sonra zamanı güncelliyor (test eklendi). Kullanıcı hesabı (ko…@setustu.com) sunucuda var.
- Statik dosyalar artık akış olarak gönderiliyor ve tek aralıklı Range destekleniyor (206/416); önce 120 MB'lık paketler belleğe okunuyordu. Canlıda aralık isteği 206, tam indirme 200 (122849352 bayt), `latest.yml` sunuluyor; konteyner belleği 82 MB.
- Masaüstü paketleri yayımlandı: `/opt/stacks/setustu-studio/guncelleme` (exe, iki dmg, iki zip, blockmap'ler, latest*.yml).
- Model hesapları arayüzden bağlanıyor: Ayarlar > Model hesapları (Claude: bağlantı + kod yapıştırma; ChatGPT: cihaz kodu, otomatik algılama; durum, oturum bitişi, bağlantıyı kes). Sunucu `accounts.ts` CLI'ları (claude auth, codex login) çalıştırır; uçlar /api/accounts/*, giriş gerektirir. Canlıda uçtan uca denendi (geçici örnekle), arayüz yerelde görsel olarak denendi. Claude sunucuda bağlı (14 Oca 2027'ye kadar); ChatGPT henüz bağlanmadı. Model katmanlarının varsayılanı claude-haiku/sonnet/opus.
- Kod GitHub'a gönderildi (setustu/setustu-ai-studio, herkese açık; feat/faz3 varsayılan dal, feat/faz2). Sunucu IP'si depodan çıkarıldı. Masaüstü paketleri GitHub'a konmadı, kullanıcı sunucuda kalmasını istedi: https://studio.esensogutma.com/indir. Ayarlar → Uygulama, web'de bu sayfaya bağlantı veriyor.
- Doğrulama (commit öncesi): tsc 7 pakette temiz; testler shared 4, agent 28, gateway 20, skills 3, server 44, web 15, desktop 13 geçti.
- Giriş hâlâ 401 (16 Ara, 15:11 ve 15:36): kayıt sağlam (e-posta ASCII, scrypt özeti tam), yani büyük olasılıkla `create-user` parolayı terminalden görünmez karakterlerle aldı. Eklenenler: başarısız girişte nedeni (kullanıcı yok / parola uyuşmadı) maskeli e-postayla loglama, `create-user`'da kaçış dizisi ve kontrol karakteri ayıklama, kaydedilen parola uzunluğunu gösterme, iki tarafta NFC normalleştirme. Canlıda. Loglar üç denemede "parola uyuşmadı" gösterdi; kullanıcı parolayı yeniden belirledi ve 15:54'te giriş başarılı oldu.
- Sıradaki adım (eski): kullanıcı ilk Studio hesabını `docker exec -it setustu-studio node /app/server/create-user.mjs <e-posta>` ile açacak, ardından Claude/ChatGPT CLI girişleri yapılacak. Güncelleme beslemesi dışarıdan denenecek.

## Sohbetler arası hafıza haritası ve geçmiş konuşma araması (2026-12-16) · commit edildi (feat/faz3, push yok)
- Yapılanlar:
  - Hafıza haritası (`apps/server/src/memory.ts`, şema `packages/shared` içinde `MemoryFact`). Her olgunun kategorisi (kimlik, iş, marka, proje, tercih, ilgi, kişiler, diğer), önemi (1–3) ve ilgili varlıkları (kişi, marka, takım) var. Model yanıtın sonuna `<hafiza>- [kategori/önem] olgu {ilgili: A, B}</hafiza>` ya da `<unut>…</unut>` ekliyor. Sunucu bu etiketleri ayıklıyor, kaydediyor ve kullanıcıya etiketsiz metni gösteriyor. Aynı olgu tekrar gelirse yeni kayıt açılmıyor, önemi ve ilişkileri güncelleniyor. Dosya: `.data/memory.json` (`MEMORY_FILE` ile değiştirilebilir).
  - Harita her çalıştırmada sistem metnine kategori sırasıyla ve önemli olgular başta olacak şekilde giriyor. Sürdürülen işlerde `<!-- hafiza -->` işaretli bölüm güncelleniyor, durum özeti korunuyor.
  - Geçmiş konuşma araması (`apps/server/src/recall.ts`) Node'un içindeki SQLite FTS5 ile yapılıyor: trigram ayrıştırıcı ve BM25 sıralama. Ek paket ya da sunucu gerekmiyor. Her kullanıcı mesajında, o anki iş dışındaki konuşmalar aranıyor ve ilgili parçalar kullanıcı mesajından hemen önce sistem notu olarak ekleniyor (`RunOptions.recall`, `packages/agent/src/loop.ts`). Her çalıştırmanın sonunda dizin güncelleniyor. Açılışta dizinde olmayan eski işler ekleniyor. Dosya: `.data/search.db` (`SEARCH_DB`).
  - API: `GET /api/memory`, `DELETE /api/memory/:id`, `DELETE /api/memory`. Akış olayı `memory {added, removed}`. Akışta "Hafızaya eklendi: …" satırı Ayarlar'a bağlanıyor.
  - Ayarlar'a "Hafıza" bölümü eklendi (`memory-panel.tsx`): olgular kategoriye göre gruplu; önem, ilişkiler ve tarih görünüyor; birden çok olguya bağlı konular ayrıca listeleniyor. Her olgu tek tek ya da onayla toptan silinebiliyor.
- Doğrulamalar:
  - Tüm paketlerde tip denetimi temiz. Testler: desktop 11, shared 4, gateway 18, web 14, skills 3, agent 28, server 38.
  - Canlı deneme, normal eşiklerle ve üç ayrı yeni sohbetle yapıldı. Sohbet 1'den 6 olgu kaydedildi. Sohbet 2 adı ve fırını hafızadan bildi. Takım konusunda eski bir konuşmadaki çelişkiyi (Beşiktaş) fark edip kullanıcıya sordu. Sohbet 3 atölye ücretini (450 TL) ve kontenjanı (12) önceki konuşmadan aramayla buldu.
  - Arayüzdeki Hafıza bölümü tarayıcıda açılıp görülmedi.
- Açık riskler:
  - Model bazen yalnızca o konuşmaya ait ayrıntıları da kalıcı olgu olarak kaydediyor (örn. kampanya ölçüleri). Bunlar Ayarlar'dan silinebiliyor.
  - Hafıza projeye değil kullanıcıya bağlı (genel kapsam).
  - Arama kelime tabanlı; anlamca yakın ama farklı kelimelerle sorulan soruyu bulamayabilir.
- Sıradaki adım:
  - Hafıza bölümünü arayüzde gözden geçir.
  - Anlamsal arama (yerel embedding, örn. Ollama) için model indirmeye karar ver.

## Bağlam sıkıştırma ve adım adım geçmiş kaydı (2026-12-16) · commit edildi (feat/faz3, push yok)

- `packages/agent/src/compact.ts`: her adımdan önce tahmini bağlam (`estimateTokens`, ya da modelin bildirdiği token)
  `maxTokens`'ı aşarsa: (1) son `keepToolOutputs` dışındaki uzun araç çıktıları kırpılır; (2) yetmezse eski kısım
  yapılandırılmış durum özetine çevrilir (Hedef, tercihler/kararlar, dosyalar, yapılanlar, açık konular/sıradaki adım,
  aynen korunacak ayrıntılar). Özet sistem mesajında `SUMMARY_MARK` sonrası durur; sonraki sıkıştırmada önceki özetle
  birleştirilir. Kesme noktası araç sonucuyla başlamaz (çağrı/sonuç ayrılmaz). Özetleme hata verirse kırpılmış hâlle sürer.
- `runAgent`: `compact`, `onHistory` (her adımda geçmiş). Sunucu `COMPACT = {48k, keep 12k, 6 çıktı, 2000 karakter}`;
  geçmiş her adımda `.data/state/<id>/history.json`'a sıralı yazılıyor (önceki açık risk kapandı).
- Yeni olay `compacted` → akışta ayraç ("Önceki kısım özetlendi; kaldığı yer korunuyor").
- Doğrulama: agent 28 test (6 yeni), tüm paketler typecheck temiz, verify-ui temiz.
- Açık: özet kalitesi gerçek modelle canlı denenmedi; eşikler sabit (ayarlara taşınabilir). Sonraki adım: not hafızası.

## Dosya tabanlı iş kalıcılığı (2026-12-16) · commit edildi (feat/faz3, push yok)

- DATABASE_URL yokken `filePersistence` (`apps/server/src/file-persistence.ts`): `.data/state/<id>/job.json`, `events.jsonl`,
  `history.json`, `approvals.jsonl`. Yarım işler açılışta `failed` + açıklayıcı hata olayı; mesajla sürdürülebilir.
  `STATE_DIR` ile yer değiştirilebilir. Zaman damgası: Bugün/Dün/tarih (`time-stamp.ts`, test).
- Doğrulama: verify-ui temiz; canlı: chat işi oluşturuldu, sunucu yeniden başlatıldı, iş ve olaylar geri geldi.
- Açık: yarıda kalan çalıştırmanın model geçmişi kaydedilmez (history yalnız çalıştırma sonunda yazılıyor).
- Sıradaki büyük konu (kullanıcı sordu): uygulama hafızası (konuşmalar arası kalıcı bilgi). Tasarım kararı bekliyor.

## Sohbet/İş geçişi, mesaj işlemleri, Bilge canlı, kum havuzu imajı (2026-12-16) · commit edildi (feat/faz3, push yok)

- Açık konuşmada Sohbet ↔ İş seçici tıklanabilir (iş çalışmıyorken). `SendMessageRequest.mode`; sunucu `store.setMode`,
  sistem metnini yeni moda göre yeniler, geçmişi korur; persistence `mode` güncelliyor. Test: app.test (17→ toplam 31).
- Mesajlar: `user_message`/`message` olaylarında `at` (JobStore.emit ekler). Akışta saat, Kopyala, kullanıcı mesajında
  Düzenle (metni yazı kutusuna koyar, yeniden gönderilir; geçmişi yeniden yazmaz). Tarayıcıda görüldü.
- Silinmiş işe açılan ekran 404'te yeni işe döner ve nedenini söyler.
- Bilge: Ollama'da `bilge-translate:latest`; canlı tr→en (131 sn ilk yükleme) ve en→tr (6 sn) doğru. Kaynak GGUF silindi,
  lisans/README/SHA256SUMS `/Volumes/Dev/AI-Models/gguf/bilge/` altında duruyor.
- Kullanıcı onayıyla `docker pull python:3.12-alpine` yapıldı; shot_calc.py kum havuzunda çalışıyor. İmaj yoksa
  sandbox artık anlaşılır mesaj veriyor.
- Doğrulama: verify-ui temiz (web 13, server 31, gateway 18, agent 22).
- Açık: `generate_image` Studio'dan uçtan uca henüz tamamlanmadı (kullanıcının simit işi, sunucu dosya değişikliğiyle
  yeniden başlayınca silindi). DATABASE_URL yokken işler bellekte; geliştirmede her sunucu dosyası değişikliği açık işleri
  siler. Gateway 429 hata metni ham JSON olarak görünüyor.

## Görsel üretimi: ChatGPT hesabıyla, İş modunda (2026-12-16) · commit edildi (feat/faz3, push yok)

- Kullanıcı kararı: varsayılan ChatGPT görsel modeli. Codex CLI 0.144.1 `image_generation` özelliğiyle ChatGPT hesabından
  görsel üretiyor (canlı denendi: Türk kahvesi fotoğrafı, 1536×1024). Kullanıcının `~/.codex/config.toml` modeli
  (`gpt-6.3-astra`) ChatGPT hesabında desteklenmiyor; Gateway bu yüzden `--ignore-user-config` kullanıyor.
- Gateway: `POST /v1/images/generations` (`validateImage`, `codexImage`, `openaiImage`, `toJpeg` → `sips`, `pngHasAlpha`).
  Ajan: `generate_image` aracı (`imageTool`); `.jpg/.jpeg` → arka planlı JPEG, `.png` → saydam PNG; dosya sürümlenip çıktı
  panelinde açılıyor. `writeVersioned` ikili veri kabul ediyor. "Bana sor"da onay istiyor.
- Sunucu: `settingsImages`, ayarlarda `imageModel` (varsayılan `chatgpt`, ya da `openai/<ad>`); Ayarlar > Model katmanları >
  Görsel alanı. Sohbet istemi: fotoğraf İş modunda üretilir.
- Doğrulama: verify-ui temiz (gateway 18, agent 22). Gateway Electron'da yeniden başlatıldı. Studio'dan uçtan uca
  `generate_image` denemesi henüz yapılmadı. Saydam PNG'nin ChatGPT'den gerçekten alfa kanalıyla gelip gelmediği denenmedi.
- Açık: ajan kum havuzu `python:3.12-alpine` imajını bulamıyor (`--pull never`); skill betikleri (ör. shot_calc.py)
  çalışmıyor. `docker pull python:3.12-alpine` kullanıcı onayı bekliyor. DATABASE_URL yokken işler bellekte; sunucu
  `--watch` ile yeniden başlayınca açık işler kayboluyor (kullanıcı 404 gördü).

## Sohbette SVG çizimi (2026-12-16) · commit edildi (feat/faz3, push yok)

- Sohbet yanıtındaki ```svg (ya da etiketsiz, tam <svg>) kod bloğu artık çizim olarak gösteriliyor: `svgSource`
  (`markdown-parse.ts`, testli) + `components/studio/svg-block.tsx` (çizim/kod geçişi, kopyala, indir). Güvenlik: yalnız
  `<img src="data:image/svg+xml">`; betik çalışmaz, dış kaynak yüklenmez. Sohbet istemine (`packages/agent/src/prompt.ts`)
  SVG'nin çizileceği bilgisi eklendi.
- İş modunda .svg/.png/.jpg dosyaları çıktı panelinde zaten resim olarak gösteriliyordu (sandbox CSP ile); değişmedi.
- Doğrulama: verify-ui temiz (web 12 test). Electron'da gerçek bir SVG yanıtıyla görsel kontrol yapılmadı.
- Bekleyen karar: fotoğraf üretimi için hangi model (OpenAI gpt-image API, yerel Flux/SDXL, Higgsfield/Kling).
  Kullanıcı şartı: arka planlı fotoğraf .jpg/.jpeg, saydam arka planlı .png.

## Gateway'e araç çağrısı desteği (2026-12-15) · commit edildi (feat/faz3, push yok)

- Sorun: Studio işleri `Ağ geçidi 400: Desteklenmeyen alan: tools` ile düşüyordu; Gateway yalnız metin kabul ediyordu,
  ajan ise araç tanımı gönderiyor. Ayarlar'daki bağlantı testi de `max_tokens` yüzünden araç desteğini "yok" gösteriyordu.
- Çözüm (`packages/gateway/src/gateway.ts`): `tools`, `tool_choice`, `max_tokens`, `tool` mesajları ve
  `assistant.tool_calls` kabul ediliyor. Yerel/OpenAI'a olduğu gibi gidiyor; Claude/ChatGPT CLI için araçlar isteme
  yazılıyor, JSON yanıt `tool_calls`'a çevriliyor (`toolProtocol`, `parseToolReply`). Gövde sınırı 2.000.000 karakter.
- Doğrulama: gateway testleri 15/15 (3 yeni). Electron'da Gateway yeniden başlatıldı, Ayarlar > "Bağlantıyı dene":
  "claude-sonnet araç çağrısını kabul ediyor". Ajan işinin uçtan uca denemesi yapılmadı.
- Ek düzeltme: Claude bazen JSON yerine kendi `<invoke name=…>` XML biçimini yazıyordu; Studio'da çiğ metin olarak
  görünüyordu. `parseToolReply` artık bunu da araç çağrısına çeviriyor (testli). Bu düzeltme için Gateway'in
  yeniden başlatılması gerekiyor.
- Risk: CLI modelleri araçları istemle çağırdığı için yerel araç desteğine göre daha az güvenilir; büyük işlerde
  her turda tüm konuşma yeniden gönderiliyor (180 sn sınırı).

## Bilge çeviri ve geri bildirim; kenar çubuğu düzeltmeleri (2026-12-15) · commit edildi (feat/faz3, push yok)

- Karar: `docs/adr/0004-bilge-ceviri.md`. TÜBİTAK BİLGEM Bilge-gemma3-27b-translate, topluluk GGUF
  (OrkhonAI Q4_K_M, 16.6 GB, SHA256 doğrulamalı) → Ollama `bilge-translate` → Gateway `ollama/bilge-translate:latest`.
  Dosyalar Dev diskinde: GGUF `/Volumes/Dev/AI-Models/gguf/bilge`, Ollama `OLLAMA_MODELS=/Volumes/Dev/ollama/models`
  (kullanıcının mevcut ayarı, değiştirilmedi). Ekleme betiği `scripts/bilge-ollama.sh <gguf>`.
- Sunucu: `src/bilge.ts` (parçalama, model kartındaki istem, Gateway çağrısı, JSONL değerlendirme kaydı,
  maskeli Markdown rapor) + `bilge.test.ts` (6) + app testi; uçlar `/api/bilge`, `/api/bilge/translate`,
  `/api/bilge/feedback`, `/api/bilge/feedback/export`. Kayıt `.data/bilge-feedback.jsonl` (`BILGE_FEEDBACK_FILE`,
  model `BILGE_MODEL`). Şemalar ve istemci `@setustu/shared`.
- Web: `/bilge` sayfası (`components/studio/bilge-app.tsx`), menüde "Bilge çeviri". "Bilge ile geliştirilmiştir"
  ibaresi sayfada.
- Kenar çubuğu: "S" yerine uygulama ikonu (`public/brand/icon-128.png`, favicon `app/icon.png`). ⌘⇧O kısayolu
  "Yeni iş" düğmesinin içinde ve artık her sayfada çalışıyor (önce yalnız ana sayfa). Next.js geliştirme
  göstergesi sağ alta alındı.
- Doğrulama: verify-ui temiz (server 30 test dahil). Bilge sayfası Electron'da açıldı, "model yüklü değil"
  durumunu doğru gösterdi. Canlı çeviri: model indirmesi bitince yapılacak.
- Bilge-9B-base arşivi (`/Volumes/Dev/ollama/models/Bilge-9B-base.gz`, 14.5 GB, taban model) kullanıcı isteğiyle
  silindi; gerekirse Hugging Face'ten (BILGEM-AI/Bilge-9B-base) yeniden indirilir.
- Açık: Ollama `OLLAMA_HOST=0.0.0.0` ile tüm ağ arayüzlerinde dinliyor (kullanıcı ayarı).

## Setüstü AI Gateway Studio'nun içinde (2026-12-15) · commit edildi (bu dosyayı içeren commit)

- Karar: `docs/adr/0003-gateway-studio-icinde.md`. Ayrı SwiftUI uygulaması yerine `packages/gateway`
  (Node, belgedeki HTTP sözleşmesi) + masaüstü yöneticisi + Ayarlar bölümü. Eski uygulamaya
  (`~/Desktop/yeni-setustu/ai-gateway`) dokunulmadı.
- `packages/gateway`: `src/gateway.ts` (yönlendirme, güvenlik, SSE, Claude/Codex/HTTP sağlayıcıları),
  `src/key.ts`, `src/main.ts` (hazır satırı, `GATEWAY_ERROR`), giriş betikleri, `README.md`, 12 test.
- `apps/desktop/src/gateway-manager.ts` (+6 test): başlat/durdur, kapı dolu nedeni, durdurma bitmeden yeniden
  başlatmama, oturumluk OpenAI anahtarı, bağlantı testi (190 sn). `main.mts`'de IPC `gateway:*` (yalnız ana
  pencere), uygulama/pencere kapanınca Gateway kapanır; otomatik başlatma `userData/gateway.json`.
  `preload.cts` → `setustuDesktop.gateway`. Gateway anahtarı arayüze gitmez (maskeli), kopyalama ana süreçte.
- Web: `components/studio/gateway-settings.tsx`, Ayarlar'da yalnız masaüstünde görünen ilk bölüm.
- Doğrulama: verify-ui (typecheck, testler: desktop 11, shared 4, gateway 12, web 11, skills 3, agent 21,
  server 23, web build) temiz. Electron'da canlı: Gateway 8317'de başladı, `claude-opus` ve `chatgpt`
  bağlantı testleri "OK" döndü. Local sekmesi ve OpenAI API kipi canlı denenmedi (yerel sunucu/anahtar yok).
- Açık: eski Gateway uygulaması 8317'yi tutarsa Studio'nunki "kapı kullanımda" hatası verir (otomatik
  sonlandırma yok). Gateway araç çağrısı desteklemez; Studio'nun iş kipi bu adresle araç kullanamaz.
- Sıradaki: Local sekmesini Ollama/LM Studio açıkken denemek; paketlenmiş (.app) sürümde Gateway
  yolunu (`SETUSTU_GATEWAY_DIR`) ele almak.

## Masaüstü kabuğu: Electron ve gömülü tarayıcı (2026-12-15) · commit edildi (bu dosyayı içeren commit)

- Karar: `docs/adr/0002-masaustu-electron.md` (ADR 0001'deki Tauri yerine Electron, kullanıcı onayıyla).
- Yeni `apps/desktop` (Electron 45.7.0; `pnpm-workspace.yaml` içinde `allowBuilds: electron`). Çalıştırma:
  sunucu ve web açıkken `pnpm dev:desktop`. Ortam: `STUDIO_URL` (varsayılan :3300), `STUDIO_API` (:8788).
  - `src/main.mts`: pencere, sid başına WebContentsView (`persist:setustu-web`), adres/şema/özel ağ koruması,
    cihaz ölçüsü (`enableDeviceEmulation`), IPC (yalnız Studio penceresinden), 127.0.0.1'de rastgele CDP kapısı,
    sunucuya kayıt ve `/api/desktop/events` akışı.
  - `src/preload.cts`: `window.setustuDesktop.browser` köprüsü. `src/policy.ts` + test.
- Sunucu: `src/desktop.ts` (`DesktopBrowsers`, `connectOverCDP`, sayfa nesnesi hedef başına önbellekte),
  `/api/desktop/register|views|events` (yalnız yerel, Origin'siz). Ajan araçları masaüstü bağlıysa gömülü
  görünümü, değilse sunucu Chromium'unu kullanır (`AgentBrowsers` arayüzü).
- Web: `lib/desktop.ts`; tarayıcı paneli masaüstünde akış yerine görünümü sahneye yerleştirir, menü/pencere
  açıkken gizler. Cihaz ölçüleri masaüstünde görünüm ölçeklenerek uygulanır ("Gerçek boyut" kapalı).
- Hata: aynı bağlantıda bir hedef için ikinci sayfa nesnesi dönebiliyordu, ajanın görüntü numaraları ([ref])
  tıklamada bulunamıyordu. Sayfa nesnesi önbelleğe alınarak düzeltildi.
- Doğrulama: typecheck (6 paket) temiz; testler desktop 5, shared 4, web 11, skills 3, agent 21, server 23
  (+5 Postgres testi atlandı, TEST_DATABASE_URL yok); web build tamam. Uygulama açılıp kullanıcının
  gezdiği esensogutma.com görünümünde ajan araçlarıyla görüntü + arama düğmesine tıklama + Escape betikle denendi.
- Açık riskler: CDP kapısı makinedeki her yerel sürece açık (ADR 0002). Dağıtım paketi/imzalama yok.
  Windows denenmedi. Panelin açılır menüleri dışında arayüz katmanları (ör. bildirim) görünümün altında kalabilir.
- Uygulama ikonu: `apps/desktop/assets/icon.png` (kullanıcının verdiği görselden 1024 px). Geliştirme sürümünde
  Dock ve pencere ikonu olarak ayarlanıyor; paket için .icns henüz üretilmedi.
- Sıradaki adım: kullanıcı geri bildirimi; dağıtım öncesi CDP kapısını kaldırma veya belirteçle koruma.

## Görünüm ölçüleri, geniş panel, sekme taşıma (2026-12-15) · commit edildi (bu dosyayı içeren commit)

- Tarayıcı görünüm ölçüsü: Panele sığdır / Masaüstü 1440×900 / Tablet 768×1024 / Mobil 390×844; sabit ölçü
  panele ölçeklenir, "Gerçek boyut (%100)" ile küçültülmez ve kaydırılır. Tablet ve mobilde dokunmatik ve mobil
  tarayıcı kimliği (UA) açılır. Seçim tarayıcıda saklanır.
- Kare yakalama `page.screenshot({ scale: 'device' })` ile: ayrı CDP oturumundan alınan görüntü görünüm alanı
  değişikliğini izlemiyordu (ölçü değişince eski boyutta kalıyordu). Ölçü değişince bir kare elle alınır.
- Yan panel ana alanın %75'ine kadar genişler; panel çubuğundaki düğmeyle tam genişliğe alınır (sohbet gizlenir).
- Panel sekmeleri sürükle bırak ya da ⌘⇧←/→ ile yer değiştirir.
- Hız: hareket sırasında ekran akışının 1x kareleri hemen gönderilir, akış 180 ms durulunca 2x keskin kare
  alınır (önce her değişiklikte yavaş tam ekran görüntüsü alınıyordu). Fare hareketleri eylem sırasına girmez;
  biri yoldayken yalnız son konum bekletilir. Kaydırmada ~33 kare/sn, ortalama 72 KB ölçüldü.
- Yükleme çubuğu takılı kalıyordu: sayfa içi adres değişiminde (#, pushState) framenavigated "yükleniyor" açıyor,
  kapatan olay gelmiyordu. Artık CDP Page.frameStartedLoading/frameStoppedLoading (ana çerçeve) kullanılıyor;
  esensogutma.com'da ~1 sn açık kalıp kapandığı, 12 sn boyunca kapalı kaldığı betikle ölçüldü.
- Sınır: bu yaklaşım ekran paylaşımı gibidir (sunucu Chromium'unun kareleri akar). Yerel ve akıcı tarayıcı için
  masaüstü kabuğunda gömülü webview gerekir; karar kullanıcıda.
- İmleç: fare hareketinde sayfadaki öğenin imleci okunur (bağlantı/düğmede el, yazı alanında yazı imleci) ve
  panele `cursor` olayıyla gelir; yalnız bilinen imleç adları uygulanır.
- Doğrulamalar: verify-ui.sh geçti. Panelde: mobil kare 780×1688, tablet 1536×2048 (%85 ölçek), panel oranı 0.75,
  sekme sürükle bırak sırası değişti. Sunucuda betikle ölçü değişimi denendi.

## Ajan tarayıcı araçları, keskin kareler (2026-12-15)

- Ajan, panelde görünen Chromium oturumunu kullanır (`apps/server/src/browser-tools.ts`): browser_navigate,
  browser_snapshot, browser_click, browser_type, browser_select, browser_press, browser_scroll, browser_back,
  browser_text. Sayfa `page.ariaSnapshot({ mode: 'ai' })` ile öğe numaralı ([ref=e12]) okunur, eylemler
  `page.getByRef` ile yapılır; açık pencere (dialog) görüntünün başına konur (uzun sayfada kesilmesin).
  Oturum `job-<iş kimliği>`; panel açık işte o oturumu izler, ajan ilk kullanınca Tarayıcı sekmesi öne gelir
  ve "Ajan bu tarayıcıyı kullanıyor" şeridi görünür. "Bana sor" düzeyinde tıklama/yazma/seçme/tuş onay bekler.
  Sistem metni: form gönderme, satın alma vb. için request_approval; parola/kart yazılmaz.
- Keskin kareler: başsız Chromium'un screencast'i her zaman 1x üretiyor; artık screencast yalnız değişiklik
  sinyali, her değişiklikte `Page.captureScreenshot` ile ekran yoğunluğunda (Retina 2x) kare alınır.
- Düzeltme: oturum kapanınca boşta zamanlayıcısı temizlenmiyordu (süreç açık kalıyordu).
- Doğrulamalar: verify-ui.sh geçti (shared 4, web 11, skills 3, agent 21, server 18; build). Ajan araçları gerçek
  Chromium'da betikle denendi: esensogutma.com aç, arama düğmesi (ref) tıkla, combobox'a "kompresör" yaz, pencere
  ve sonuçlar görüntüde; yerel adres engellendi. Gerçek modelle denenmedi: 8317 araç isteklerini reddediyor.
  Panelde kare 1698 px (gösterim 849 px) ölçüldü.

## Yetki düzeyi, gerçek tarayıcı, panel düzeltmeleri (2026-12-15)

- Yetki düzeyi (`Permission`: ask/auto/full, işte `permission`, Postgres `jobs.permission`):
  Bana sor = dosya yazma, komut ve betik de onay bekler; Kendin yap (varsayılan) = yalnız
  `request_approval`; Tam yetki = hiçbir adım beklemez. Açık işte `POST /api/jobs/:id/permission`
  ile değişir, döngü her araçta düzeyi yeniden okur (`runAgent.requiresApproval`). Seçici yazı kutusunda.
- Panel tarayıcısı artık gerçek Chromium: `apps/server/src/browser.ts` (`RemoteBrowsers`, `playwright-core`
  1.66, Chromium Playwright önbelleğinden, ilk kullanımda başlar; `BROWSER=off` kapatır). Oturum başına
  ayrı bağlam; `GET /api/browser/:sid/stream` (SSE, CDP screencast JPEG kareleri + durum),
  `POST /api/browser/:sid/action` (navigate/back/forward/reload/stop, fare, tekerlek, tuş, metin, resize).
  Her istek (alt kaynaklar dahil) ajanın ağ kuralıyla denetlenir (`checkUrl`); indirme kapalı; yeni
  pencere aynı sekmede açılır; dinleyicisi kalmayan oturum 2 dk sonra kapanır, en çok 4 oturum.
  Klavye görünmez textarea'dan toplanır (Türkçe karakter, ölü tuş, IME, yapıştırma). Ajanın `open_url`
  aracı hâlâ metin okur; açtığı sayfalar panelde "Ajan açtı" şeridinde, tıklanınca canlı açılır.
  `/api/browse` (okuma görünümü, `frameable`) duruyor, panel artık kullanmıyor.
- Düzeltmeler: yan panel yeni iş ekranında da açılıyor; `ResizeHandle` sunucu çiziminde `document`
  kullanıp 500 veriyordu; sunucunun `error` olayı EventSource `onerror`'ını tetikleyip hızlı başarısız
  olan işi "Çalışıyor"da bırakıyordu.
- Açık riskler: kopyalama (uzak sayfadan panoya) yok; sağ tık menüsü yok; dosya indirme kapalı.
  Ajanın gerçek tarayıcıyı kullanması için ağ geçidinin araç desteği gerekiyor (8317 reddediyor).
- Doğrulamalar: `verify-ui.sh`: typecheck 5 paket; testler shared 4, web 11, skills 3, agent 21,
  server 18 (+5 DB atlandı); web build. Tarayıcıda: esensogutma.com açıldı, çerez bandına tıklama,
  arama kutusuna "kompresör" yazma (canlı sonuçlar geldi), ürüne tıklama, geri/ileri, yerel adres engeli.

## Projeler, Skill kataloğu, Kullanım; maliyetler gizlendi (2026-12-15)

- Kenar çubuğundaki "Yakında" grubu "Çalışma alanı" gezinmesi oldu: `/projeler`, `/katalog`,
  `/kullanim`. Ortak iskelet `components/studio/page-shell.tsx`.
- Projeler: `Project` şeması, `apps/server/src/projects.ts` (`.data/projects.json`, geçici dosya +
  rename), `GET/POST /api/projects`, `PATCH/DELETE /api/projects/:id`, `GET /api/jobs?project=`.
  İşte `projectId` (Postgres: `jobs.project_id`). Proje talimatı `withProject` ile sistem metninin
  sonuna eklenir (Studio kuralları önce gelir). Proje silinince işleri projesiz kalır.
  `UpdateProject` bilerek varsayılansız: zod 4'te `.partial()` varsayılanları doldurup alanları siliyordu.
- Skill kataloğu: arama (Türkçe harf/aksan duyarsız, `/` kısayolu), departman süzgeci, sağ panelde
  SKILL.md (`GET /api/skills/:name`, frontmatter ayıklanır), "İş modunda başlat" ve "Sohbette kullan".
  Ana ekran `?skill=`, `?mode=`, `?project=` ön seçimlerini bir kez uygulayıp adresten siler.
- Kullanım: iş/token özeti, son 14 gün grafiği (ekran okuyucu için tablo), katman ve projeye göre
  dağılım, en çok token kullanan işler (`usage-stats.ts`, testli).
- Maliyet arayüzden kaldırıldı (üst çubuk, kenar çubuğu); uygulama yalnız Setüstü içi. Ayarlar'daki
  bütçe tavanı kaldı. `/prototip` sayfasındaki örnek maliyetlere dokunulmadı.
- Sohbet/İş seçicisi üst çubuğa taşındı (`mode-switch.tsx`); açık işte yalnız işin modu ve proje
  bağlantısı görünür. Markdown görünümüne tablo desteği eklendi.
- 8317 bulgusu: yanıtlarda `usage` alanı yok, token sayıları 0 kalıyor; Kullanım sayfası bunu not olarak söylüyor.
- Doğrulamalar: typecheck 5 paket; testler web 11, server 14 (+5 DB atlandı), agent 21, shared 4,
  skills 3; web build (yeni rotalar dahil). Tarayıcıda: katalog araması ve paneli, ön seçim, proje
  oluşturma/talimat/projede sohbet (gerçek model talimata uydu)/silme, Kullanım sayfası, mobil üst çubuk.

## Sohbet ve iş modu (2026-12-15)

- `JobMode` (`chat` | `work`) şemaya, `CreateJobRequest`'e ve `jobs.mode` kolonuna eklendi (eski
  kayıtlar `work`). Sohbet araçsız çalışır, kendi sistem metni vardır (`chatPrompt`); skill seçilirse
  talimatı sistem metnine girer. Sürdürme ve iş sırasında gelen mesajlar işin modunu korur.
- Arayüz: yazma kutusunda Sohbet/İş seçici (son seçim tarayıcıda saklanır), moda göre karşılama
  ve yer tutucu metinleri. Sohbet işinde yan panel, panel düğmesi ve "taraf" sayacı gizli. Kenar
  çubuğunda sohbet işleri simgeyle işaretli. Ajan yanıtları küçük bir markdown görünümüyle
  gösteriliyor (`markdown.tsx` ve `markdown-parse.ts`; HTML üretmez, bağlantılar yalnız http(s)).
- 8317 bulgusu: yalın sohbet çalışıyor. Katmana model atanmamışsa `tier-d` adı gidiyor ve ağ geçidi
  400 dönüyor. Ayarlardan e/d/g = claude-haiku/claude-sonnet/claude-opus atandı
  (`.data/settings.json`); hata mesajına "Ayarlar > Model katmanları" ipucu eklendi.
- Doğrulamalar: typecheck 5 paket, testler (web 8, agent 21, server 13 + 5 DB atlandı, shared 4,
  skills 3), web build. Tarayıcıda gerçek ağ geçidiyle sohbet ve devam mesajı denendi.
- Açık: iş modu 8317'de hâlâ çalışmaz (araç desteği yok). Maliyet başlığı gelmediği için sohbet
  maliyeti "bilinmiyor".

## Ayarlanabilir genişlikler ve panel menüsü (2026-12-15)

- `apps/web/components/studio/resize.tsx`: paket eklemeden sürükleme tutamacı (`role=separator`,
  ok tuşları 16 px, Shift ile 64, Home/End, Enter ya da çift tıkla varsayılana dönüş). Genişlikler
  tarayıcıda saklanır. Kenar çubuğu 200–420 px (açıkken tutamaç, kapalıyken ray), yan panel 320–960 px
  ve ana alana en az 420 px bırakır. Sürüklerken geçişler kapalı (`html[data-resizing]`).
- Yan panel: sabit sekmeler yerine kapatılabilir sekmeler ve "+" menüsü (simge, sayı, kısayol).
  Kısayollar ⌥1 Çıktı, ⌥2 İş dağılımı, ⌥3 Tarayıcı, ⌥4 Terminal. Ajan tarayıcıyı ya da terminali
  kullanınca o sekme kendiliğinden eklenir (öne alınmaz). Son sekme kapanınca panel gizlenir.
- Doğrulamalar: typecheck 5 paket, tüm testler geçti, web build geçti. Tarayıcıda: iki tutamaç,
  ekran sınırı, menüden ekleme, ⌥3, sekme kapatma, son sekmede panelin kapanması.
- Bilinen: "N taraf" sayacı iş bulunamadığında da 2 gösteriyor (önceden vardı, dokunulmadı).

## Ajan tarayıcısı ve terminali (2026-12-15)

- Kullanıcı kararı: tarayıcıyı ve terminali ajan kullanır, kullanıcı panelden izler.
- `packages/agent/src/web.ts`: `open_url` aracı. Sayfa sunucuda açılır, okunabilir metne ve
  bağlantılara çevrilir. Yalnız http(s); localhost, .local ve özel, döngü ya da yerel ağa çözülen
  adresler reddedilir, her yönlendirme yeniden denetlenir (en çok 5); 15 sn, 2 MB sınırı.
- `run_command` aracı (`tools.ts`): `sh -c` Docker sandbox'ta; ağ kapalı, `/work` iş klasörü,
  `.studio` sürüm kayıtları salt okunur bağlanır (run_script için de). Docker artık
  `--pull never` ile çalışır: imaj yoksa hata verir, kendiliğinden indirmez.
- Olaylar `browse` ve `terminal` (shared şeması). Web: yan panelde Tarayıcı (adres çubuğu, sayfalar
  arası gezinme, okuma görünümü, bağlantılar) ve Terminal (komut, çıktı, çıkış kodu, süre) sekmeleri.
  Sistem istemine iki araç için kural eklendi.
- Doğrulamalar: typecheck 5 paket; testler shared 4, web 6, skills 3, agent 21, server 17 (12 geçti,
  5 DB atlandı); web build geçti. Sahte modelle uçtan uca tarayıcı denemesi: example.com açıldı,
  127.0.0.1:8317 engellendi, iki komut çalıştı, iki sekme doğru göründü.
- Olay: deneme sırasında Docker `alpine:3.22` imajını Docker Hub'dan onaysız çekti (yaklaşık
  3,6 MB). `--pull never` bununla eklendi.
- Açık riskler: `python:3.12-alpine` makinede yok (run_script ve run_command çalışmaz, imaj bir
  kez bilerek çekilmeli). Sayfa içeriği istem enjeksiyonu taşıyabilir; GET adresine veri koyarak
  dışarı sızdırma tamamen engellenmiyor (yalnız istemle uyarılıyor). DNS yeniden bağlama
  (rebinding) teorik açık. 8317 araç çağrısını desteklemediği için gerçek modelle çalışmıyor.
- Sıradaki istekler: Projeler, Skill kataloğu, Kullanım sayfaları; sohbet ve iş modu.

## Ayarlar sayfası (2026-12-15)

- Sunucu: `apps/server/src/settings.ts` (`SettingsStore`, `settingsModel`, `testConnection`, `merge`).
  Ayarlar .env ile başlar; arayüzden kaydedilenler `.data/settings.json` dosyasına 0600 izinle
  yazılır (git dışı, anahtar dahil). Model istemcisi her istekte güncel ayarı okur, yeniden
  başlatma gerekmez. Anahtar boşsa sunucu artık kapanmıyor, uyarı veriyor.
- API: `GET/PUT /api/settings` (anahtar hiç dönmez, yalnız `hasKey`), `POST /api/settings/test`
  (model listesi + araç desteği: supported/unsupported/unknown). Bütçe ve adım sınırı her
  çalıştırmada ayarlardan okunur. Şemalar `packages/shared/src/schemas.ts`, istemci yöntemleri
  `settings`, `updateSettings`, `testConnection`.
- Web: `/ayarlar` (`components/studio/settings-app.tsx`). Bölümler: Model bağlantısı (adres,
  yalnız yazılan anahtar, bağlantı denemesi), Model katmanları (denemeden gelen model listesiyle
  seçim), Çalışma sınırları, Görünüm (açık/koyu/sistem, tarayıcıda saklanır, ilk boyamadan önce
  uygulanır), Sunucu. Kaydedilmemiş değişiklik çubuğu, çıkışta uyarı, alan doğrulaması.
  Kenar çubuğuna Ayarlar bağlantısı; `lib/api.ts`, `lib/theme.ts` ortak modüller.
- Doğrulamalar: typecheck 5 paket; testler shared 4, web 5, skills 3, agent 14, server 17 (12
  geçti, 5 DB testi atlandı); web build geçti (`/ayarlar` dahil). Tarayıcıda: sayfa, otomatik
  bağlantı denemesi (araç desteklenmiyor doğru göründü), bütçe kaydetme, dosya izni 0600, tema
  kalıcılığı, mobil görünüm. Denemede değişen bütçe ve tema geri alındı.
- Bekleyen istekler: uygulama içi tarayıcı ve terminal (kapsam kullanıcıya soruldu).

## Sunucu yapılandırması: .env ve 8317 ağ geçidi (2026-12-15)

- Kullanıcı kararı: model için `http://127.0.0.1:8317/v1` ağ geçidi kullanılacak. Kısa süre
  denenen Anthropic SDK yolu bırakıldı; paket kaldırıldı, kilit dosyası commit'teki haline döndü.
- `apps/server/.env.example` (git'e girer) ve `apps/server/.env` (git dışı): `GATEWAY_URL`,
  boş `GATEWAY_KEY`, `MODEL_TIER_E/D/G`, `PORT=8788`, `ALLOWED_ORIGINS`, `JOB_BUDGET_USD`.
  Sunucu betikleri `node --env-file-if-exists=.env` ile okur. Varsayılan `GATEWAY_URL` 8317 oldu.
- `apps/web/.env.example` ve `apps/web/.env.local`: `NEXT_PUBLIC_STUDIO_API=http://127.0.0.1:8788`.
- `.gitignore` içindeki pilot satırları çıkarıldı.
- Doğrulamalar: typecheck 5 paket, `pnpm test` hepsi geçti, web build geçti. Gerçek ağ geçidiyle
  deneme yok (anahtar boş).
- Açık risk: pilot notlarına göre 8317 araç çağrısını desteklemiyor; ajan her adımda araç
  kullandığı için ilk istek hata verebilir.
- Kullanıcı anahtarı girdi; `pnpm dev:server` 8788'de açıldı (88 skill). Yoklama (anahtar yazdırılmadan):
  `/v1/models` 200, modeller `claude-sonnet`, `claude-haiku`, `claude-opus`. Araçsız istek 200.
  Araçlı istek 400: "Expected model, text messages and optional stream only". Maliyet başlığı yok.
- Sonuç: ajan bu ağ geçidiyle yerel araç çağrısı yapamaz. Seçenekler: metin tabanlı araç
  protokolü (model eylemi metin içinde JSON olarak yazar, istemci ayrıştırır) ya da araç destekli
  başka bir sağlayıcı. Karar kullanıcıda.

## Faz 0 pilotu kaldırıldı (2026-12-15)

- Kullanıcı kararıyla `pilot/` tamamen silindi: relay (8318 → 8317) durduruldu; `setustu-pilot`
  konteynerleri, ağı ve `setustu-pilot_litellm-db` volume'u (`docker compose down -v`) kaldırıldı;
  klasör `.env` dosyaları, OpenCode ikilisi ve deneme çıktılarıyla birlikte silindi.
  İzlenen dosyalar (`docker-compose.yml`, `litellm/config.yaml`, `relay/gw-relay.mjs`,
  OpenCode yapılandırması) `2b81652` commit'inde duruyor. LiteLLM Docker imajı silinmedi.
- `AGENTS.md` pilot kuralı çıkarıldı; ADR'deki `infra/` notu güncellendi. Araştırma raporu
  (`.setustu/research/2026-12-15-faz0-host-gateway/`) tarihî kayıt olarak değiştirilmedi.
- Bulgu: 8317 (Setüstü AI Gateway) anahtarını kendi geçici dosyasında tutuyor ve araç çağrısını
  desteklemiyor; Studio ajanı araç kullandığı için bu geçitle gerçek modelle çalışamaz.
  Sunucunun varsayılan `GATEWAY_URL` değeri (4400, eski LiteLLM) artık boş bir porta bakıyor.
- Sıradaki adım: araç çağrısını destekleyen bir sağlayıcı seçimi (kullanıcı kararı).

## Faz 3, model eşlemesi (2026-12-15)

- Kullanıcı yeni ağ geçidi adresi verdi: `http://127.0.0.1:8317/v1` (OpenAI uyumlu; anahtarsız
  istek `401 Invalid local key` döndü).
- `gatewayClient` artık `models` alır; sunucu `MODEL_TIER_E/D/G` ortam değişkenlerinden okur,
  verilmezse eskisi gibi `tier-<k>` gönderir. Test: agent 14/14; typecheck agent ve server temiz.
- Yazı tipi: başlıklar (h1–h4, kart ve çekmece başlıkları, `font-heading`) Barlow 500/600/700,
  gövde Geist (kullanıcı isteği). Tarayıcıda hesaplanan fontla doğrulandı.
- Sıradaki adım: kullanıcı anahtarı kendisi girip sunucuyu 8317'ye bağlar; gerçek modelle uçtan uca deneme.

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
