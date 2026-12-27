# ADR 0008: Set'in posta kutuları

Durum: Kabul edildi (2026-12-27, kullanıcı kararı). Yazıldı, yayımlanmadı.

## Bağlam

Kullanıcı Set'in kendi adresine gelen mailleri yanıtlamasını, şirketin genel kutusundaki önemli mailleri de haber vermesini istedi. Adresler `set@setustu.com` ve `hello@setustu.com`. İkisi de Hostinger'da duruyor.

Mail dışarıdan gelir. İçinde Set'i yönlendirmeye çalışan metin, giriş kodu ya da müşteri bilgisi olabilir. Gönderilen yanıt geri alınamaz.

## Karar

1. Kutunun iki kipi vardır. "Yanıtlar": Set taslak hazırlar, kullanıcı Gönder'e basınca gider. "İzler": Set haber verir ve istenirse taslak yazar; o kutudan hiçbir şey gönderilmez.
2. Gelen kutusu salt okunur açılır. Mail silinmez, taşınmaz, okundu işaretlenmez. Tek yazma, gönderilen yanıtın Gönderilmiş klasörüne konmasıdır.
3. Mailin metni yalnız iki araçsız model çağrısına girer: sınıflandırma ve taslak. Set'in araçlı sohbetine gönderen, konu ve temizlenmiş kısa özet geçer. Taslak çağrısı "Şirket bilgileri" metnini görür; hafızayı ve SETPROJECT verisini görmez.
4. Alıcı, mailin yanıt adresidir; modelden alınmaz. Gönderenle alan adı farklıysa kart uyarır. Kartta görünen metin, imzasıyla birlikte olduğu gibi gider.
5. Düz "evet" mail göndermez. Düğme gerekir ya da kullanıcı, gördüğü tek açık kart için "gönder" yazar.
6. Banka, giriş kodu ve şifre mailleri modele gitmeden ayıklanır. Kart ve kimlik numaraları örtülür. Süzgeç kurallıdır ve hepsini yakalayamayabilir. Ayıklananların göndereni ve sayısı sabah özetinde yazar.
7. Studio'da mailin kendisi saklanmaz. Kısa özet, gönderen, konu ve ileti kimliği 60 gün tutulur. Yanıt kartları sohbette kalır.
8. Önemli mail hemen haber verilir, kalanlar sabah 09.00 özetindedir. İki gündür yanıtlanmayan mail hatırlatılır.

## Uygulama

- Kod `apps/server/src/inbox/` altındadır. Hesaplar `posta.json` dosyasında durur; şifre düz yazıdır, dosya yalnız uygulamaya açıktır (0600). SMTP hesabı da aynı biçimde saklanıyor.
- Kutuya üç dakikada bir bakılır. Şifre reddedilirse denemek bırakılır ve kullanıcıya bir kez yazılır.
- Gönderim sırasında bağlantı koparsa yanıt yeniden gönderilmez; kart "Gittiği kesin değil" der.
- Günlük sınır: 200 sınıflandırma, 20 anında haber. Aşan mailler özette yer alır.
- `imapflow` ve `mailparser` (ikisi de MIT). `mailparser`'ın HTML çevirisi kapalıdır, çünkü kullandığı `domutils` sürümünde bilinen hizmet engelleme açıkları var. Metni `htmlText` çıkarır.

## Kabul edilen riskler

- Mail metni model sağlayıcısına gider. Sitenin gizlilik metninde bu yazmalıdır.
- Mailin özeti dışarıdan yönlendirilebilir. Bu yüzden özet yalnız bilgi sayılır ve geri alınamayan her adım kullanıcı onayı ister.
