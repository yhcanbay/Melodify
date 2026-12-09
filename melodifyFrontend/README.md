# Melodify

Windows için yerel müzik oynatıcısı ve müzik kütüphanesi uygulaması.

Android başlangıç projesi ve yerel geliştirme komutları da hazırlanmıştır. Kurulum ve derleme için [mobil geliştirme rehberine](MOBILE.md) bakın. Mobil sürüm şimdilik yalnızca karşılama ekranını içerir; müzik özellikleri sonraki geliştirme aşamasındadır.

Android sürümünün teknoloji kararları, sıralı geliştirme adımları, kabul koşulları ve ilerleme kaydı [mobil geliştirme planında](MOBILE_PLAN.md) tutulur.

## Kullanıcılara verilecek dosyalar

`release/1.0.1/` klasöründe iki dağıtım bulunur:

- `Melodify-Windows-1.0.1-x64-Portable.exe`: Kurulum yapmadan çift tıklayarak açılır. Tek başına bu dosyayı paylaşabilirsiniz.
- `Melodify-Windows-1.0.1-x64-Setup.exe`: Melodify'ı bilgisayara kurar ve kısayol oluşturur. Ek araç kurulumu istemez.

Her iki paket de Electron, Node.js, yt-dlp, FFmpeg ve ffprobe içerir. Kullanıcıların Node.js, Python veya FFmpeg kurmasına gerek yoktur. Windows 10/11 64 bit hedeflenir.

Yerel müzikleri dinlemek için internet gerekmez. Çevrimiçi arama, indirme ve yt-dlp güncellemesi internet gerektirir. Taşınabilir sürüm açılırken içeriğini geçici klasöre çıkardığı için ilk açılış biraz sürebilir. Ayarlar ve güncellenen yt-dlp, Windows kullanıcı profilindeki uygulama veri klasöründe tutulur; taşınabilir dosyanın yanına yazılmaz.

`win-unpacked/Melodify.exe` tek başına dağıtılmaz; o sürüm bütün `win-unpacked` klasörüne ihtiyaç duyar.

Paketler kod imzalama sertifikası olmadan üretildiğinde Windows indirme veya açılış sırasında yayıncı uyarısı gösterebilir.

## Windows paketini yeniden oluşturma

Bu gereksinimler yalnızca **derleme bilgisayarı** içindir:

- Windows x64 ve Node.js 22 veya üzeri.
- PATH içinde Windows x64 `yt-dlp.exe`, `ffmpeg.exe` ve `ffprobe.exe`.
- İlk hazırlıkta bağımlılık ve lisans dosyalarını indirmek için internet.

```powershell
cd melodifyFrontend
npm ci
npm run build
```

Bu komut hem taşınabilir hem kurulumlu paketi üretir. Yalnızca taşınabilir paket için:

```powershell
npm run build:portable
```

Araçlar PATH içinde değilse üçünü aynı klasöre koyup konumunu belirtin:

```powershell
$env:MELODIFY_TOOLS_DIR = 'C:\MelodifyTools'
npm run build
```

`prepare:tools` araçları `vendor/windows-x64/` içine kopyalar, mimari ve sürüm kontrolü yapar; sürümleri, SHA-256 özetlerini ve lisans bildirimlerini paket için hazırlar. Node.js yürütücüsü derlemeyi çalıştıran Node.js'ten alınır. Bu klasör ve `release/` Git'e eklenmez. yt-dlp güncellemeleri paket içindeki dosyayı değiştirmek yerine kullanıcı veri klasöründeki kopyayı günceller.

Yeni sürüm için `package.json` içindeki `version` alanını değiştirip aynı komutu çalıştırın; çıktı klasörü ve dosya adları sürüm numarasını izler.

## Geliştirme

```powershell
npm run dev
npm run lint
npm run build:app
```

`build:app` yalnızca arayüzü ve Electron kodunu derler; dağıtılabilir exe üretmez. Geliştirmede hazırlanmış araçlar yoksa yt-dlp, Node.js ve FFmpeg sistem PATH'inden kullanılır.

Uygulama simgesinin kaynağı `public/melodify-icon.svg` dosyasıdır. Değiştirdikten sonra `npm run generate:icons` ile PNG ve çok boyutlu Windows ICO dosyalarını yenileyin, ardından Windows paketini tekrar derleyin.

Geliştirme, portable ve kurulu sürüm Windows görev çubuğunda ayrı gruplar kullanır; kurulu eski bir sürümün simgesi geliştirme/portable penceresine taşınmaz. Kurulu sürümün simgesini güncellemek için yeni setup paketini çalıştırın.

Windows görev çubuğunda Melodify'ın üzerine gelerek küçük pencere önizlemesindeki önceki parça, oynat/duraklat ve sonraki parça düğmelerini kullanabilirsiniz. Bu kontroller uygulama küçültülmüşken de çalışır; parça seçilmemişse pasif görünür.

Görev çubuğu değişikliklerini Windows'ta `npm run build:app` ardından `npm run check:taskbar` ile doğrulayın. Bu kontrol ayrı bir geçici profil kullanır; gerçek Windows TaskbarButtonCreated bildirimi gelmeden hiçbir thumbnail API çağrısı yapılmadığını, tıklama bildiriminin gerçek oynatıcıyı kontrol ettiğini ve gizle/göster sonrasında düğmelerin yeniden kurulduğunu sınar. Fareyle açılan küçük pencere önizlemesindeki görünürlüğü ayrıca elle kontrol edin.

## Dinleme geçmişi ve Supabase

Masaüstü uygulaması YouTube bağlantılı bir parça çalmaya başladığında video URL'sini ve dinleme zamanını `melodify-listening-history.json` dosyasına yazar. `Dinleme geçmişi` sekmesi bu cihazdaki son 50 kaydı gösterir. Supabase yapılandırması isteğe bağlıdır.

1. [Supabase Dashboard](https://supabase.com/dashboard) üzerinden bir Free proje aç. Projenin **SQL Editor** bölümünde [dinleme geçmişi şemasını](supabase/migrations/20261202000000_listening_events.sql) çalıştır.
2. **Authentication → Users** bölümünde **Add user** menüsünden e-posta ve parolayla bir kullanıcı oluştur. Bu kullanıcıyı e-postası onaylanmış olarak işaretle. [Supabase kullanıcı yönetimi](https://supabase.com/docs/guides/auth/users)
3. Proje adresini **Integrations → Data API**, `sb_publishable_` ile başlayan anahtarı **Settings → API Keys** bölümünden al. [Supabase Data API](https://supabase.com/docs/guides/api) · [Supabase API anahtarları](https://supabase.com/docs/guides/getting-started/api-keys)
4. [Örnek ayar dosyasını](.env.example) `melodifyFrontend/.env.local` adıyla kopyala ve iki değeri doldur. Melodify'ı `npm run dev` ile yeniden başlat. Windows paketinde kullanmak için aynı ayarlarla paketi yeniden derle.
5. Melodify'da **Dinleme geçmişi → Giriş yap ve eşitle** üzerinden oluşturduğun hesapla giriş yap. Bir parça çaldıktan sonra Supabase **Table Editor → listening_events** bölümünde `video_url` ve `played_at` alanlarını doğrula.

Eşitleme, bu cihazda henüz bir hesaba bağlanmamış kayıtları giriş yapılan hesaba ekler. Her kayıt aynı hesapta bir kez eklenir. Bağlantı kesilirse bekleyen kayıtlar cihazda kalır ve uygulama tekrar göndermeyi dener. Supabase erişim kuralları oturum açan kullanıcıları kendi satırlarıyla sınırlar. Uygulamaya yalnızca yayımlanabilir anahtarı gir. [Supabase erişim kuralları](https://supabase.com/docs/guides/database/postgres/row-level-security)

## Bulut kitaplığı ve geri yükleme

Mevcut Supabase projenin **SQL Editor** bölümünde [bulut kitaplığı şemasını](supabase/migrations/20261202000001_library_tracks.sql) çalıştır. Oturum açıldığında Melodify seçili yerel kitaplıktaki YouTube bağlantılı parçaları hesaba ekler. **Kitaplık → Bulut kitaplığı → Kitaplığı eşitle** düğmesi, klasörü yeniden tarayıp son değişiklikleri alır.

Başka bir Melodify kurulumunu aynı Supabase projesine bağla ve aynı hesapla giriş yap. Bir yerel kitaplık klasörü seçip **Bulut kitaplığı → Eksikleri indir** düğmesine bas. Melodify parçaları YouTube video kimliğiyle karşılaştırır ve eksikleri seçili kitaplığa MP3 olarak indirir. Bulut kaydı parça başlığını ve YouTube URL’sini içerir. YouTube bağlantısı olmayan dosyaların taşınması için ses dosyalarını ayrıca kopyala.

Kitaplık satırındaki çöp kutusu düğmesiyle silmeyi onayladığında dosya işletim sisteminin çöp kutusuna taşınır. Oturum açıksa ve seçili kitaplıkta aynı videonun başka kopyası yoksa bulut kaydı da kaldırılır. Ağ hatasında işlem tekrar denenir. Dosyayı işletim sisteminden sildiysen önce kitaplığı yenile, ardından eksik parçanın yanındaki **Buluttan kaldır** düğmesini kullan. Daha önce kaldırılan bir parçayı Melodify aramasından tekrar indirerek seçili kitaplığa eklersen bulut kaydı yeniden oluşturulur.

Aynı Supabase projesini kullanan başka bir uygulama, kullanıcı giriş yaptıktan sonra `library_tracks` tablosundan kendi `video_id`, `video_url` ve `title` alanlarını okuyabilir. Ekleme ve silme için sırasıyla `save_library_tracks` ve `remove_library_tracks` veritabanı fonksiyonlarını kullanır. [Supabase Data API](https://supabase.com/docs/guides/api)

## Bulut çalma listeleri

Mevcut Supabase projende **SQL Editor** bölümünde bulut çalma listeleri şemasını bir kez çalıştır. [SQL şeması](supabase/migrations/20261202000002_cloud_playlists.sql)

Masaüstünde veya Android’de aynı hesapla giriş yaptığında Melodify seçili kitaplıktaki listeleri ve Beğendiklerim’i bulutla otomatik eşitler. Aynı kimlikteki listenin daha yeni sürümü korunur. **Çalma Listeleri → Şimdi eşitle** düğmesiyle eşitlemeyi hemen çalıştırabilirsin. Tarayıcıda oturum açarak buluttaki listeleri ve parça sıralarını görebilirsin.

Liste adı, açıklama, parça sırası ve varsa YouTube video kimlikleri bulutta saklanır. Cihazdaki dosya yolları yerelde kalır. Eksik parçalar listede görünür ve bağlantısı bilinenler **Eksik parçaları indir** düğmesiyle indirilebilir. Bağlantısı olmayan parçayı kopyaladığında Melodify dosya adı kitaplıkta tekse parçayı eşleştirir.

Oturum açıkken listeyi Melodify'dan silmek bulut kaydını da kaldırır. Bağlantı kesilirse silme isteği cihazda bekler. Başka cihazlarda duran yerel liste dosyaları için silme işlemi o cihazda yapılır.
