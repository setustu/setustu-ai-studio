# ADR 0006: Mesajlaşma uygulaması

Durum: Kabul edildi (2026-12-27). Birinci ve ikinci aşama (kurulum, bildirim, kendiliğinden yazma) canlıda; bildirim Android telefonda çalıştı, iPhone'da denenmedi. Üçüncü (departman sohbetleri) ve dördüncü aşama (toplantılar) 27 Aralık'ta canlıya alındı.

## Bağlam

Kullanıcı, Studio'nun şefleriyle telefonundan yazışmak istiyor: tek tek, departmanla ve açtığı toplantıda. Şefler de ona kendiliğinden yazabilmeli. Android ve iPhone birlikte planlanır. ADR 0001 mobil için Expo öngörüyordu.

## Kararlar

1. Uygulama Studio'nun içinde `/mesajlar` sayfasıdır; aynı hesap ve aynı sunucu kullanılır. Telefona PWA olarak kurulur. Expo bu iş için kullanılmaz.
2. Her kullanıcının her şefle tek ve kalıcı bir sohbeti vardır. Şeflerin bilgisi `packages/shared/src/chiefs.ts` içindedir; Studio arayüzü ve sohbet aynı kaynaktan okur.
3. Şef sohbette iş yapmaz, iş önerir. Kullanıcı kartta "Başlat"a basınca ya da açıkça "evet" yazınca Studio'da gerçek bir iş açılır. Model kendi başına iş başlatamaz.
4. İşin onay isteği, raporu ve hatası iş kaydından sohbete yazılır. Bunun için model çağrılmaz.
5. Cin yalnız yönlendirir: isteği uygun şefe iletir, şef kendi sohbetinden yanıt verir.
6. Sohbetler ayar dosyasının yanındaki `messenger/` klasöründe, kullanıcı başına ayrı tutulur. Yönetici de başkasının sohbetini göremez.
7. Görünen ad `MESSENGER_NAME` sabitindedir. "SetMessenger" çalışma adıdır; marka ve alan adı uygunluğu araştırılmadı.
8. Bildirim için `web-push` paketi eklenmedi. RFC 8291 ve VAPID `node:crypto` ile yazıldı ve RFC örneğiyle sınanıyor. Sunucu yalnız Google, Apple, Mozilla ve Microsoft'un bildirim servislerine istek yollar.
9. Bildirim aboneliği oturuma bağlıdır. Oturum kapanınca, parola değişince ya da cihaz çıkarılınca bildirim kesilir.
10. Şefler yalnız belirli olaylarda kendiliğinden yazar: zamanlanmış iş, duran akış, istenen hatırlatma, açılmışsa günlük özet. Bildirimden onay verilemez.
11. Telefonda yalnız arayüz dosyaları saklanır, sohbet saklanmaz.
12. Mesajlaşma ayrı adresten sunulur: `mesaj.setustu.com` (`MESSENGER_URL`; verilmezse yalnız Studio içinden açılır) ve arama motorlarına `noindex` gönderir. `noindex` erişimi korumaz, koruma giriştir.
13. Her departmanın da tek ve kalıcı bir sohbeti vardır (`ekip-<departman>`, `chiefs.ts` içindeki `ROOMS`). Mesajı departmanın lideri yanıtlar, bir mesaj bir model çağrısıdır.
14. Uzman ajan sohbette konuşturulmaz, işin alt adımı olarak çalışır (`ask_specialist`, `apps/server/src/specialists.ts`). Sohbetteki uzman mesajı yalnız iş kaydındaki `specialist` olayından yazılır. Tanımlar `setustu-ai-agents/src/agents` içinden okunur, araçlar tanımdaki izinlere göre verilir.
15. Uzman işin onay kapısını ve harcama tavanını paylaşır. Bir çalıştırmada en çok 4 uzman çalışır. Bire bir sohbetten açılan iş uzman çalıştırmaz.
16. Ekranda "şef" yerine "ekip lideri" denir (kullanıcı kararı, 27 Aralık). Koddaki `chief` adları aynı kalır.
17. Toplantı geçici değil kalıcı bir sohbettir (`toplanti-<kimlik>`), en çok 5 kişiliktir ve kullanıcı başına 100 ile sınırlıdır. Her söz tek model çağrısıdır (şirket verisi okunursa bir ya da iki çağrı daha); ad anılmadıysa ucuz katmanla bir seçim çağrısı eklenir. Söz sırası diske yazılır, hata ya da yeniden başlatmada kaldığı kişiden sürer.
18. Toplantıda yalnız şirket verisini okuyan araçlar vardır (ADR 0007). İş ancak kapanış özetindeki karttan, kullanıcının onayıyla açılır. Silinen toplantının işleri yapanın kendi sohbetine geçer.
19. Rapor ve dosyadaki bilgi hafızaya yalnız kullanıcının onayladığı kartla girer; karttaki metin aynen yazılır.
20. Şirket bilgileri hafızadan ayrı tutulur: kullanıcı yazar, model değiştiremez, her sohbete ve işe verilir.

## Sonuçlar

- Mağaza hesabı ve incelemesi gerekmez. iPhone'da bildirim için uygulamanın ana ekrana eklenmesi gerekir (2. aşama).
- Sohbetlerin model kullanımı Kullanım sayfasında görünmez.
- Tek sunucu süreci varsayılır; birden çok süreçte canlı akış ve dosya yazımı yeniden ele alınmalıdır.
