# ADR 0007: Setüstü uygulamaları arasında bilgi alışverişi

Durum: Kabul edildi (2026-12-27, kullanıcı kararı). Okuma bölümü 27 Aralık 2026'da yayımlandı (SETPROJECT 503046a, Studio 6f9e567).

## Bağlam

Kullanıcı ekip liderinden müşteri sayısını istedi, yanıt alamadı. Bilgi proje.setustu.com'da (SETPROJECT) duruyor. Kullanıcı isteği: Setüstü uygulamaları birbirinden bilgi alıp verebilmeli.

SETPROJECT'te müşteri, CRM, finans ve proje modülleri var. İncelenen kodda (yerel depo, 27 Aralık) iki uygulamada da MCP yok. Ortak giriş ADR 0005'te kararlaştırıldı.

## Karar

1. Her uygulama kendi bilgisini küçük bir MCP sunucusuyla sunar. Studio bunlara bağlanır. MCP seçilir, çünkü aynı bağlantıyı Claude ve Codex de kullanabilir ve her uygulama için ayrı istemci yazılmaz.
2. İlk uygulama SETPROJECT, ilk sürüm yalnız okur: müşteri sayısı ve listesi, projeler ve durumları, bekleyen işler, ödeme özeti.
3. Yetki SETPROJECT'te denetlenir. İstek, Studio'ya SETPROJECT ile giriş yapmış kişinin adına gider; kişi orada göremediğini burada da göremez. Müşteri hesabı erişemez.
4. Yazan işlemler (görev açma, durum değiştirme) ikinci sürümdedir ve sohbette onay kartından geçer.
5. Gelen bilgi veri sayılır, talimat sayılmaz. Hafızaya kendiliğinden yazılmaz; her soruda güncel hâli okunur.
6. Varsayılan yanıtlar sayı ve özet verir. Telefon, e-posta ve kimlik bilgisi gönderilmez, çünkü yanıt model sağlayıcısına gider.
7. Her okuma SETPROJECT'in denetim kaydına yazılır.

## Uygulama

1. Bağlantı girişten ayrıdır. Kullanıcı Ayarlar'da "Bağla"ya basar, SETPROJECT'in izin ekranı neyin okunacağını söyler. Studio oturumu ve hesabı değişmez; iki uygulamadaki e-postalar farklı olabilir.
2. SETPROJECT 30 günlük, salt okunur bir anahtar verir. Studio bunu `auth.json` içinde şifreli saklar (AES-256-GCM, anahtar istemci sırrından türetilir). Süre dolunca yeniden bağlanılır.
3. Araçlar yalnız sohbette ve toplantıda vardır. İşlere verilmez, çünkü işlerin web erişimi var ve okunan bir sayfadaki talimat veriyi dışarı taşıyabilir. Gereken rakamı ekip lideri işin görev metnine yazar; kullanıcı kartı başlatmadan önce görür.
4. Studio yalnız `readOnlyHint` işaretli araçları alır ve adlarına `setproject_` ekler.
5. SETPROJECT yanıt vermezse sohbet sürer. Ekip lideri okuyamadığını söyler, tahmin yürütmez.
6. Okunan veri sohbetin model geçmişinde kalır (`messenger` klasörü), hafızaya yazılmaz.
7. Masaüstü uygulamasının kendi sunucusunda SETPROJECT ayarı yoktur; bölüm orada görünmez.

## Sıra

1. Yayın: önce SETPROJECT, sonra Studio. Her biri ayrı onay ister.
2. Yazan işlemler (görev açma, durum değiştirme), onay kartıyla.
3. Diğer uygulamalar (SetTrade, SetMarketing ve benzerleri) aynı kalıpla.

"Şirket bilgileri" alanı kalır: SETPROJECT'te olmayan bilgiler (ne yapıyoruz, hedef müşteri) oraya yazılır. İkisi çelişirse okunan veri geçerlidir.
