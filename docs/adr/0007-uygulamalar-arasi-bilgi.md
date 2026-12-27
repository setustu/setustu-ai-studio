# ADR 0007: Setüstü uygulamaları arasında bilgi alışverişi

Durum: Öneri (2026-12-27). Kullanıcı onayı bekliyor, kod yazılmadı.

## Bağlam

Kullanıcı ekip liderinden müşteri sayısını istedi, yanıt alamadı. Bilgi proje.setustu.com'da (SETPROJECT) duruyor. Kullanıcı isteği: Setüstü uygulamaları birbirinden bilgi alıp verebilmeli.

SETPROJECT'te müşteri, CRM, finans ve proje modülleri var. İncelenen kodda (yerel depo, 27 Aralık) iki uygulamada da MCP yok. Ortak giriş ADR 0005'te kararlaştırıldı.

## Öneri

1. Her uygulama kendi bilgisini küçük bir MCP sunucusuyla sunar. Studio bunlara bağlanır. MCP seçilir, çünkü aynı bağlantıyı Claude ve Codex de kullanabilir ve her uygulama için ayrı istemci yazılmaz.
2. İlk uygulama SETPROJECT, ilk sürüm yalnız okur: müşteri sayısı ve listesi, projeler ve durumları, bekleyen işler, ödeme özeti.
3. Yetki SETPROJECT'te denetlenir. İstek, Studio'ya SETPROJECT ile giriş yapmış kişinin adına gider; kişi orada göremediğini burada da göremez. Müşteri hesabı erişemez.
4. Yazan işlemler (görev açma, durum değiştirme) ikinci sürümdedir ve sohbette onay kartından geçer.
5. Gelen bilgi veri sayılır, talimat sayılmaz. Hafızaya kendiliğinden yazılmaz; her soruda güncel hâli okunur.
6. Varsayılan yanıtlar sayı ve özet verir. Telefon, e-posta ve kimlik bilgisi gönderilmez, çünkü yanıt model sağlayıcısına gider.
7. Her okuma SETPROJECT'in denetim kaydına yazılır.

## Sıra

1. SETPROJECT: okuma araçları, yetki ve denetim kaydı testleri.
2. Studio: bağlantı ayarı, ekip liderlerine ve işlere okuma araçları.
3. Yazan işlemler.
4. Diğer uygulamalar (SetTrade, SetMarketing ve benzerleri) aynı kalıpla.

Her adımın yayını ayrı onay ister.

## O zamana kadar

Ayarlar'daki "Şirket bilgileri" alanı elle doldurulur ve bütün ekip liderlerine verilir. Bağlantı gelince değişen sayılar buraya yazılmaz.
