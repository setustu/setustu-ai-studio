# Görev Planı: Ajan mesajlaşma uygulaması

> 27 Aralık 2026 · Risk sınıfı: HIGH (oturum, bildirim ve canlı yayın içerir) · Durum: kullanıcı onayı bekliyor, kod yazılmadı

## Hedef

Kullanıcı telefonuna kurduğu uygulamaya kendi hesabıyla girer. Ajanlarla tek tek, departmanla ve açtığı toplantıda yazışır. Ajanlar da ona kendiliğinden yazabilir.

Taslak: `../.setustu/design-briefs/2026-12-27-ajan-mesajlasma/taslak/index.html`

## Kabul kriterleri

- [ ] Uygulama Android'de (Chrome) ve iPhone'da (Safari) ana ekrana kurulur, kendi simgesiyle tam ekran açılır.
- [ ] Her şef kendi görevine ve üslubuna göre cevap verir. Konuşma telefon, bilgisayar ve sunucu yeniden başlatması arasında kaybolmaz.
- [ ] Sohbette istenen iş gerçek bir Studio işi olarak açılır. İlerlemesi, dosyaları ve onayı aynı sohbette görünür.
- [ ] Departmana yazılan mesajı şefi yanıtlar. Toplantıda herkes sırayla konuşur, kullanıcı istediği kişiye @adıyla sorar.
- [ ] İş bitince, onay gerekince ya da bir sorun çıkınca ilgili şef önce yazar. Uygulama kapalıyken telefona bildirim gelir.
- [ ] Kaybolan telefonun oturumu başka cihazdan kapatılır. O telefona artık bildirim de gitmez.
- [ ] Kullanıcı yalnız kendi sohbetlerini görür.

## Mevcut durum (koddan okundu)

**Hazır olanlar**
- Giriş, 30 günlük oturum ve deneme sınırı: `apps/server/src/auth.ts`.
- İş açma, sürdürme, onay ve canlı akış: `apps/server/src/app.ts`, `jobs.ts`. Bitmiş iş aynı konuşmada sürer.
- Uzun konuşmayı özetleme, hafıza, dosya eki ve zamanlanmış görevler.
- Şeflerin adı, görevi ve portresi: `apps/web/components/studio/departments.ts`.
- Veriler sunucuda dosyada tutuluyor ve her gece yedekleniyor. Yeni veri dosyası yedeğe kendiliğinden girer (`deploy/backup.sh`).

**Eksik olanlar**
- Şeflerin kişiliği yalnız ekranda. Sohbette hangi şef seçilirse seçilsin aynı talimat çalışıyor (`packages/agent/src/prompt.ts`).
- Birden çok konuşmacılı sohbet, okunmamış sayısı ve ajanın önce yazması yok.
- Telefona kurulum dosyası, servis çalışanı (service worker) ve anlık bildirim yok.
- Açık cihaz listesi ve uzaktan çıkış yok. Oturum kaydında cihaz adı yalnız komut satırı girişinde tutuluyor.
- Departmanlardaki 37 uzman ajanın tanımı `setustu-ai-agents` deposunda, Studio onları çalıştırmıyor. Studio bugün becerileri (skill) çalıştırıyor.

**Dikkat:** Sunucu yeniden başlayınca süren iş yarım kalıyor, bekleyen onay da reddedilmiş sayılıyor (`failInterrupted`). Telefonda onay saatlerce bekleyebileceği için bu önemli hâle geliyor.

## Yaklaşım

1. **Studio'nun içinde ayrı bir ekran:** `/mesajlar`. Hesap, hafıza ve işler ortak kalır. ADR 0001 mobil için ayrı Expo uygulaması öngörüyor. Bu plan onun yerine kurulabilir web uygulamasını seçer, gerekçesi yeni bir ADR'ye yazılır.
2. **Sohbet ile iş ayrı durur.** Sohbet hafiftir, tek model çağrısıyla cevap verir. Şefin tek aracı "iş başlat"tır. İş bugünkü ajan döngüsünde, bugünkü onay kapısıyla çalışır ve sohbete kart olarak bağlanır.
3. **Durum mesajları uydurulmaz.** "Bitti", "onayın gerekiyor", "hata çıktı" mesajları gerçek iş kaydından ve hazır kalıptan yazılır. Model çağrısı harcamaz.

### Ajanlar ne zaman kendiliğinden yazar?

| Olay | Kim yazar | Bildirim |
|---|---|---|
| İş bitti ya da hata verdi | İşi yapan şef | Evet |
| Onay ya da bilgi gerekiyor | İşi yapan şef | Evet |
| Zamanlanmış görev sonuç verdi | Göreve seçilen şef | Evet |
| Haber, blog, yedek ya da hesap bağlantısı bozuldu | Hope | Evet |
| Kullanıcı "her pazartesi bana yaz", "yarın hatırlat" dedi | İstenen şef | Evet |
| Günlük özet (kullanıcı açarsa) | Cin | Evet, günde bir |

Ajan bunların dışında kendiliğinden yazmaz. Sebepsiz mesaj hem kullanım hakkı harcar hem bildirimlerin ciddiyetini düşürür. Her şef ayrı ayrı susturulabilir. Gece sessiz saatinde mesaj sohbete düşer, telefon çalmaz. Aynı olay bir kez bildirilir. Onaylar dışında günde en çok 10 bildirim gider, fazlası tek bildirimde toplanır. Sınır Ayarlar'dan değişir.

### İki telefon arasındaki farklar

| Konu | Android (Chrome) | iPhone (Safari) |
|---|---|---|
| Kurulum | Uygulamanın içindeki "Kur" düğmesi | Paylaş menüsünden "Ana Ekrana Ekle". Uygulama adımları resimle gösterir |
| Bildirim | Kurulmadan da çalışabilir, kurulum önerilir | iOS 16.4 ve sonrası, yalnız ana ekrana eklenmiş uygulamada |
| İzin | Düğmeye basınca sorulur | Düğmeye basınca sorulur, kendiliğinden sorulamaz |
| Sessiz bildirim | Kullanılmaz | Yasak, bildirimi göstermeyen uygulamanın aboneliği iptal olur |
| Giriş | Tarayıcıyla ortak olabilir | Uygulamada bir kez daha giriş gerekebilir |
| Bilinen risk | Pil tasarrufu bildirimi geciktirebilir | Eski sürümlerde bildirim yok, sohbet yine çalışır |

Kod iki telefonda ortaktır, fark yalnız kurulum ve izin ekranlarındadır. iPhone kuralları WebKit'in duyurusundan alındı: https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/. Diğer satırlar gerçek telefonda sınanacak. `NOT_TESTED`

## Adımlar

Her aşama kendi başına kullanılabilir. Yayın her aşamada ayrıca onaya sunulur.

### 1. Şeflerle tek tek yazışma
1. Şef bilgisini `packages/shared/src/chiefs.ts` içine taşı, Hope ve Turin'i ekle, web oradan okusun → doğrulama: tsc, katalog ve başlangıç ekranı aynı görünür.
2. Kişilik metinlerini yaz: görev, üslup, ilk soru, sınır. Dürüstlük ve yazım kuralları aynen kalır → doğrulama: aşağıdaki kişilik denemesi.
3. Sohbet deposu: `apps/server/src/messenger/store.ts`. Sohbetler, sıra numaralı mesajlar, okundu bilgisi, sahiplik → doğrulama: yeniden yükleme, sahiplik ve bozuk satır testleri.
4. İş açma kodunu `POST /api/jobs` içinden ortak işleve ayır, davranışı değiştirme → doğrulama: mevcut sunucu testleri değişmeden geçer.
5. Yanıt motoru ve "iş başlat" aracı, cinin doğru şefe yönlendirmesi → doğrulama: sahte modelle testler. Aynı mesaj iki kez gelirse tek iş açılır.
6. İş olaylarını sohbete bağla: ilerleme, dosya, onay, yarım kalan işte "Sürdür" → doğrulama: iş testleri, yeniden başlatma denemesi.
7. `/mesajlar` ekranı: liste, sohbet, işler, ayarlar. Bağlantı kopunca kaldığı mesajdan sürer → doğrulama: 360, 390, 768 ve 1440 genişlik, açık ve koyu tema, klavye.

### 2. Telefona kurulum ve ajanların önce yazması
1. Uygulama bildirimi (`manifest`), simgeler ve servis çalışanı. Yalnız arayüz dosyaları önbelleğe alınır, sohbet ve API yanıtı alınmaz → doğrulama: Chrome'da kurulabilirlik, çıkıştan sonra telefonda sohbet kalmaz.
2. Bildirim aboneliği ve gönderimi. Anahtar çifti sunucuda üretilir, dosyayı yalnız uygulama okur. Yalnız bilinen bildirim servislerinin adresleri kabul edilir → doğrulama: sahte servisle testler, süresi dolmuş abonelik silinir.
3. Yukarıdaki olay tablosu, susturma, sessiz saat ve günlük sınır → doğrulama: her olay için test, aynı olay iki kez bildirilmez.
4. Kilit ekranında varsayılan olarak yalnız "Spark sana yazdı" görünür. İçeriği göstermek ayrı bir ayardır → doğrulama: gönderilen içeriğe bakılır.
5. Açık cihazlar ve uzaktan çıkış, oturumla birlikte bildirim aboneliği de silinir → doğrulama: kapatılan cihaz 401 alır, bildirim gitmez.
6. Android ve iPhone kurulum anlatımı → doğrulama: iki gerçek telefon.

### 3. Departmanlar
> Canlıda (27 Aralık).
1. Departman sohbeti: şef yanıtlar, işi departmanın becerileriyle açar → doğrulama: her departman için bir yönlendirme testi.
2. Uzmanlar yalnız gerçekten çalıştıklarında konuşur. Bunun için `setustu-ai-agents` içindeki ajan tanımları okunur ve işin alt adımı olarak çalıştırılır → doğrulama: sohbette adı geçen her uzman için iş kaydında karşılığı var.

### 4. Toplantılar
> Canlıda (27 Aralık).
1. Konu ve en çok beş katılımcı. Açılışta herkes bir kez konuşur, öncekilerin dediğini görür → doğrulama: sıra ve sınır testleri.
2. Sonra yalnız adı anılan, ad yoksa konuya en yakın kişi yanıtlar. "Herkes söz alsın" ayrı düğmedir → doğrulama: mesaj başına model çağrısı sayılır.
3. Bitince karar ve iş dağılımı özeti çıkar. İşler kullanıcı başlatınca açılır → doğrulama: onaysız iş açılmadığını gösteren test.

### 5. Sonraya bırakılanlar
Sesli mesaj, ajanların kendi aralarında toplantı açması, başka kişilerle ortak sohbet, parmak iziyle uygulama kilidi, mağaza uygulaması.

## Güvenlik

- Para harcayan, gönderen ve yayımlayan adımlar bugünkü onay kapısından geçer. Bildirimin üstünden onay verilmez, uygulama açılır ve neyin onaylandığı görünür.
- Sohbetten açılan iş "otomatik" yetkiyle başlar. "Tam yetki" telefondan verilemez.
- Web'den ya da dosyadan gelen metin veri sayılır, ajan ona dayanarak iş açamaz.
- Yeni anahtarlar depoya ve kayıtlara yazılmaz.

## Kullanım hakkı

Bire bir mesaj bir model çağrısıdır. Departmanda da bir çağrı, varsa ardından iş vardır. Beş kişilik toplantının açılışı beş çağrıdır. Kısa sohbet orta katmanla, yönlendirme en ucuz katmanla yapılır. Gerçek tüketim 1. aşamada ölçülür, toplantı sınırları ona göre kesinleşir.

## Kişilik denemesi

1. aşama yayımlanmadan önce aynı 5 mesaj bütün şeflere gönderilir. Bakılanlar: cevaplar birbirinden ayırt ediliyor mu, uydurma var mı, uzmanlık dışı işi doğru kişiye gönderiyor mu? Örnekler kullanıcıya gösterilir. Kişilik gerçek model çağrısıyla denenir ve hesabın kullanım hakkından harcar.

## Doğrulama

`pnpm typecheck` ve `pnpm test`, ardından web yayın derlemesi ve masaüstünün kullandığı dışa aktarım. Adres değişkenleri `?sohbet=` biçiminde olur, çünkü dışa aktarım dinamik adres desteklemiyor.

## Varsayımlar

- İlk sürüm yalnız mevcut Studio kullanıcıları içindir, yeni kayıt açılmaz.
- Şefler üretilen metinde esinlendikleri gerçek kişinin sözüymüş gibi konuşmaz.
- Bildirim için yeni paket eklenmedi (27 Aralık): şifreleme ve imza Node'un kendi araçlarıyla yazıldı, RFC 8291 örneğiyle birebir doğrulandı.

## Geri dönüş

Her aşamadan önce canlı imaj saklanır. Yeni veriler ayrı dosyalarda durduğu için eski sürüme dönmek mevcut işleri etkilemez.

## Onay

Gerekli: evet. Önce bu plan, sonra her aşamanın yayını ve commit'i ayrı onay ister.
