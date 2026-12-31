# Yetkilendirme: Nasıl Çalışır, Yeni Sayfa Nasıl Eklenir

## Kısaca nasıl çalışıyor

- Her sayfa ya da işlem bir **izne** bağlı. İzin adı `kaynak:işlem` biçiminde: `vehicles:manage`, `checkup:report` gibi.
- **Roller** izin taşır (Satış yöneticisi, Çalışan...). Roller ve izinleri **Yetkilendirme** ekranından yönetilir, kodda sabit değildir.
- Bir kişinin birden fazla rolü olabilir. Rolünde olmayan bir izin kişiye özel de verilebilir.
- **Menü** (frontend) ve **API** (backend) aynı izne bakar. Menüde görünmeyen sayfa adres yazılarak da açılamaz (403).
- **Herkese açık izinler:** `home:view` (Ana sayfa) ve `my-report:write` (Günlük raporum). Rolü ne olursa olsun herkeste vardır.
- **Admin** bütün izinlere sahiptir. Tek istisna çalışan sayfaları (Günlük kayıtlarım, Günlük raporum, Müşteri ziyaret raporum): Admin'de varsayılan olarak kapalıdır, Admin isterse Yetkilendirme → Roller → Admin'den kendine açar.
- **Ekipler:** Her ekibin bir yöneticisi var. Üyeler günlük rapor yazarken yönetici alıcı olarak hazır gelir. Rapor yalnızca seçilen alıcılara gider.

## Yeni sayfa eklerken yapılacaklar

### 1. Sayfayı menüye ekle: izin burada doğar

`frontend/app/(dashboard)/_lib/navigation.ts` içindeki `navigationItems` listesine sayfayı ekle:

```ts
{
  label: "İzin talepleri",
  href: "/izin-talepleri",
  icon: CalendarDays,
  permission: "leave-requests:view",          // yeni bir ad yazmak izni oluşturur
  permissionLabel: "İzin taleplerini görüntüle", // Yetkilendirme ekranındaki açıklama
  permissionGroup: "Kayıtlar ve raporlar",     // Yetkilendirme ekranındaki başlık
  personal: true,                              // sadece çalışanın kendi sayfasıysa
},
```

Her madde aynı alanları taşır. `permissionLabel` ve `permissionGroup` zorunludur; unutursan `tsc` hata verir. Yeni bir başlık gerekiyorsa `PERMISSION_GROUPS` listesine ekle.

Başka bir dosyaya dokunmana gerek yok. Kendiliğinden olanlar:

- İzin oluşur ve Yetkilendirme → Roller'de `permissionLabel` ile, `permissionGroup` başlığı altında kutucuk olarak çıkar.
- **Admin** sayfayı otomatik görür. `personal: true` ise Admin'de kapalı başlar.
- Diğer roller görmez. Kimin göreceği Yetkilendirme ekranından açılır.
- Backend `npm run dev` / `npm run build` ile başlarken izni öğrenir (`sync:permissions` kendiliğinden çalışır).

İzin adı örnekleri:
- Sayfayı görmek: `leave-requests:view`
- Kayıt girmek / düzenlemek: `leave-requests:manage`
- Kişinin kendi kaydı: `my-leave:write`

Aynı izin birden fazla menü öğesinde kullanılabilir (ör. günlük ve haftalık araç raporu ikisi de `reports:view`).

### 2. API'yi izne bağla (backend)

Sayfanın backend'de API'si varsa route dosyasında:

```ts
import { requirePermission } from "../middlewares/auth.js";

router.get("/", requirePermission("leave-requests:view"), controller.list);
router.post("/", requirePermission("leave-requests:manage"), controller.create);
```

- `requirePermission("a", "b")`: kişide **a veya b** varsa geçer.
- **`requireRole` kullanma.** Eski sistem; rolleri ekrandan değişen kişilerde yanlış sonuç verir.
- Backend'i açıkken menüye yeni izin eklediysen backend'i yeniden başlat; yoksa yeni izni tanımaz.

### 3. Sayfası olmayan izin (buton) gerekiyorsa

Sayfa içindeki bir butonu ayrı bir izne bağlamak istersen (ör. "Kişi ekle" → `people:manage`), izni `frontend/app/(dashboard)/_lib/permission-catalog.ts` içindeki `ACTION_PERMISSIONS`'a ekle:

```ts
"leave-requests:approve": {
  label: "İzin taleplerini onayla",
  group: "Kayıtlar ve raporlar",
  note: "İzin talepleri sayfasındaki onay butonu",
},
```

Sayfada kullanımı:

```tsx
{hasPermission(user, "leave-requests:approve") && <Button>Onayla</Button>}
```

### 4. Kontrol et

```powershell
cd backend;  npm.cmd run sync:permissions; npx.cmd tsc --noEmit
cd ../frontend; npx.cmd tsc --noEmit
```

Sonra tarayıcıda:
- [ ] Yetkilendirme → Roller'de yeni izin kutucuk olarak çıkıyor
- [ ] Admin'de açık (çalışan sayfasıysa kapalı)
- [ ] Bir role verip kaydedince o roldeki kişi sayfayı görüyor (sayfayı yenileyince, yeniden giriş gerekmez)
- [ ] İzni olmayan kişi menüde görmüyor; adresi elle yazınca 403 alıyor

## Dosya haritası

| Dosya | Ne işe yarar |
|---|---|
| `frontend/app/(dashboard)/_lib/navigation.ts` | **Menü ve sayfa izinleri** (ad, başlık, çalışan sayfası). Yeni sayfa buraya eklenir |
| `frontend/app/(dashboard)/_lib/permission-catalog.ts` | Sayfası olmayan izinler (`ACTION_PERMISSIONS`); ekran listesini üretir |
| `frontend/app/(dashboard)/_lib/permissions.ts` | `hasPermission`, herkese açık izinler |
| `backend/scripts/sync-permissions.mjs` | Frontend'deki izinleri backend'e taşır (dev/build öncesi kendiliğinden) |
| `backend/src/constants/permissions.ts` | Betiğin ürettiği dosya, **elle düzenlenmez** |
| `backend/src/constants/admin-permissions.ts` | Admin'in izinlerini hesaplar (çalışan sayfaları hariç) |
| `backend/src/middlewares/auth.ts` | `requirePermission` |
| `backend/src/utils/effective-permissions.ts` | Kişinin izinlerini hesaplar (roller + kişiye özel + herkese açık) |

## Sık sorulanlar

**Rolümü değiştirdim, menüm değişmedi.** Kendine rol ya da kişiye özel izin veremezsin; bunu başka bir yetkili yapmalı. "Yetki ver" iznin varsa sende olan bir rolün izinlerini değiştirebilirsin, yalnız o rolden "Yetki ver" iznini kaldıramazsın. Başkası değiştirdiyse sayfayı yenilemek yeterli.

**Yetkilendirme ekranını kim kullanabilir?** `permissions:view` izni olanlar yalnız görür (sunucuda da yalnız okuma uçları açılır). Rol, izin ve ekip değiştirmek `permissions:manage` ("Yetki ver") ister; bu izin sayfayı kendiliğinden açar. Yetki verenler Admin rolüne ve kendi yetkilerine dokunamazlar; Admin rolünü sadece Admin verir.

**Yeni eklenen kişinin rolü ne olur?** Kişiler formunda seçilen role göre otomatik verilir (Çalışan / Araç yöneticisi / Admin). Sonra Yetkilendirme'den değiştirilebilir.

**Bir sayfayı menüden kaldırırsam ne olur?** İzni de listeden kalkar. Rollerde kayıtlı eski izin yok sayılır, bir şey bozulmaz.

## Talepler

- **Talepler** sayfası herkese açıktır: Mail İmzam gibi Ana sayfa iznini (`home:view`) kullanır, Yetkilendirme'de ayrı kutusu yoktur.
- **Talep açan kişi talebi kime göndereceğini seçer.** Bilmiyorsa boş bırakır; talep "Talepleri yönet" izni olanlara düşer, onlar yönlendirir.
- **Talebin gönderildiği kişi** (izni olmasa da) talebi işleme alır, çözer ya da gerekçesiyle reddeder, iç not yazar, başkasına devreder. Devreden kişi talebi görmeye devam eder.
- **Talep eden** talep açıkken geri çekebilir.
- **Durumlar:** Yeni → İşlemde → Çözüldü (ya da Reddedildi / Geri çekildi). Çözülen ya da reddedilen talep yeniden açılabilir.
- **Talepleri yönet** (`requests:manage`, Yetkilendirme → Talepler): tüm talepleri, atanmamış ve hedef süresi geçmiş talepleri görür, herkese atar, Excel'e aktarır. Migration bu izni Admin rolüne ekler. Yetkilendirme → Talepler başlığındaki tek kutu budur.
- **Hedef süreler** (yalnızca talebi karşılayana ve yöneticiye görünür): Yüksek 1, Normal 3, Düşük 7 iş günü; hafta sonu ve resmi tatiller sayılmaz (`backend/src/utils/request-sla.ts`).
- **Hatırlatmalar:** Hedefe 24 saatten az kalınca ve hedef geçince atanan kişiye (yoksa yöneticilere) birer kez e-posta gider. `.env`'de `REQUEST_REMINDERS=off` kapatır.

## Teklifler

- **Teklifler** sayfası (`/teklifler`, menüde Müşteri Ziyaretleri altında) **Teklif hazırla ve gönder** (`offers:create`) iznine bağlıdır. Bu izni olan kişi teklif hazırlar, Word/PDF indirir, e-posta ve WhatsApp ile gönderir, sözleşme oluşturur. Kendi tekliflerini görür.
- **Tüm teklifleri görüntüle** (`offers:view-all`): herkesin teklif ve sözleşmelerini görür, düzenler.
- **Teklif alanlarını ve şablonlarını yönet** (`offers:manage-areas`): `/teklifler/alanlar` ekranında alan (KVKK, OSGB…), teklif türü, teklif no ayarları ve Word şablonlarını yönetir.
- Üç izin de Yetkilendirme → Müşteri ziyaretleri başlığındadır. Migration üçünü de Admin rolüne ekler; satışçıların rolüne `offers:create` elle verilmelidir.
- **Durumlar kendiliğinden belirlenir:** Hazırlandı → (e-posta ya da WhatsApp) Gönderildi → (sözleşme oluşturulunca) Sözleşme yapıldı. Sözleşmesi yapılan teklif düzenlenemez.
- **Teklif no:** yıl + alan kodu + sıra (2026KVK10000). Sıra yıl değişince sıfırlanmaz. Elle değiştirilebilir; kullanılmış numara girilemez, elle girilen numaralar otomatik sırada atlanır.
- **Şablonlar:** Word'de `{teklif_no}`, `{musteri_unvani}`, `{teklif_tarihi}`, `{teklif_tarihi_nokta}`, `{fiyat}`, `{fiyat_yaziyla}`, `{musteri_adresi}`, `{sozlesme_tarihi}` yazan yerler doldurulur. Yeni şablon yüklenince eski teklifler eski şablonla kalır. Kodla gelen hazır KVKK şablonları `backend/assets/offer-templates` klasöründedir.
- **Dosyalar** `OFFER_FILE_DIR` klasöründe (varsayılan `uploads/offers`) durur. PDF, Check-Up raporundaki gibi Gotenberg ile oluşturulur.
- **E-posta Kokpit'ten gitmez:** satışçının kendi e-posta programı (o an açık olan hesabı) alıcı, konu ve mesaj hazır şekilde açılır; PDF iner ve satışçı ekleyip gönderir. Bilgisayarında Outlook programı olanlar "Outlook'ta ekli taslak" ile PDF'i hazır ekli açabilir. Kokpit yalnızca gönderimi kaydeder. SMTP ayarı gerekmez.
- Elle yazılan firmalar cari listesine (Customer) eklenmez: o liste muhasebe Excel'inden aktarılıyor ve bir sonraki aktarımda pasife düşerdi. Firma bilgisi teklifin üzerinde saklanır.

## İSG Takip

- **Akkaş'ın kendi kullandığı bir modül değil**; Kokpit'i satın alan müşteriler için. Menüdeki "İSG" grubu (Plan Takibi, Firmalar, Ziyaret Takvimi) OSGB uzmanlarına aittir, bununla ilgisi yoktur.
- **Sayfa:** `/isg-takip`, tek sayfa, iki sekme: Personel Eğitimleri, Bakım ve Kalibrasyon. Makineler ayrı sekme değildir: Bakım ve Kalibrasyon'da her satır bir makinedir (bilgileri, garanti, sigorta, bakım, periyodik kontrol, kalibrasyon); makine ekleme, düzenleme, pasife alma da oradan yapılır. Üstteki kartlar süresi geçen / 30 gün içinde dolacak kayıtları sayar; tıklanınca ilgili sekme o filtreyle açılır. Her sekme kendi listesini Excel'e aktarır.
- **Erişim yalnızca izinle**, diğer sayfalar gibi (Yetkilendirme → İSG Takip): **İSG Takip sayfasını görüntüle** (`isg-tracking:view`) ve **İSG Takip kayıtlarını yönet** (`isg-tracking:manage`: kayıt ekler, düzenler, kaldırır, sertifika ve belge yükler, eğitim türlerini yönetir). Migration ikisini de Admin rolüne ekler. Modül (`ISG_TAKIP`) kontrolü ilk sürümde vardı, `20261221170000_isg_takip_modul_kaldir` ile kaldırıldı.
- **Eğitimler** Kokpit'teki kişilere bağlıdır. Bitiş tarihi eğitim türünün geçerlilik süresinden önerilir (değiştirilebilir, boş = süresiz). Başlangıçta 8 eğitim türü gelir; süreleri ekrandan değiştirilir.
- **Makineler:** garanti bitişi = satın alma tarihi + garanti süresi (backend hesaplar). "Kalibrasyon gerektirir" / "Periyodik kontrol gerektirir" işaretli makinede kayıt yoksa "Yapılmadı" uyarısı çıkar. Pasife alınan makine takipten ve kartlardan çıkar.
- **Sigorta:** her yenilemede yeni poliçe girilir (şirket, poliçe no, başlangıç, bitiş, poliçe dosyası), eskiler geçmişte kalır. Makinenin sigorta durumu başlangıcı en yeni poliçenin bitişine göre hesaplanır; yeni poliçede başlangıç önceki poliçenin bitişi, bitiş +1 yıl önerilir.
- **Periyodik kontrol** (İş Ekipmanları Yönetmeliği'ne göre yasal muayene) bakım tipi değildir; kalibrasyon gibi ayrı takip edilir: tarih, sonuç (uygun / uygun değil), sonraki kontrol (+1 yıl önerilir), yapan, rapor no, rapor dosyası. Durum son kayda göre. İlk sürümde bakım tipiydi; `20261229180000_isg_takip_periyodik_sigorta` eski kayıtları "Uygun" sonuçla taşıdı ve bu kayıtları olan makineleri "Periyodik kontrol gerektirir" yaptı.
- **Bakım tipleri:** Aylık, Yıllık, Arıza bakımı. Sonraki bakım aylıkta +1 ay, yıllıkta +1 yıl önerilir; değiştirilebilir. Makinenin "sonraki bakım"ı, sonraki tarihi girilmiş en son bakım kaydından okunur (arıza kaydı planlı bakımı gizlemez). Kalibrasyonda sonraki tarih +1 yıl önerilir.
- **Silme yok:** eğitim, bakım, periyodik kontrol, kalibrasyon ve sigorta kayıtları kaldırılınca `deletedAt` dolar, dosyası saklanır. Makine ve eğitim türü pasife alınır.
- **Dosyalar:** PDF, JPG, PNG; en fazla 10 MB. `ISG_TRACKING_FILE_DIR` klasöründe (varsayılan `uploads/isg-tracking`), yalnızca yetkili uçtan verilir. Yeni dosya yüklenince eskisi diskten silinir.
- **Bir kişiye açmak için:** Yetkilendirme'den kişinin rolüne `isg-tracking:view` (kayıt girecekse `isg-tracking:manage`) verilir. Bir kurulumda kullanılmayacaksa Admin rolünden de kapatılır; o zaman menüde kimse görmez.
- Kod: `backend/src/routes/isg-tracking.routes.ts`, `services/isg-tracking.service.ts`, `utils/isg-tracking-dates.ts` (durum kuralları, frontend `lib/isg-tracking.ts` ile aynı), `utils/isg-tracking-excel.ts`; ekran `frontend/app/(dashboard)/_components/screens/isg-tracking/`. Migration'lar: `20261221120000_isg_takip`, `20261221170000_isg_takip_modul_kaldir`, `20261229180000_isg_takip_periyodik_sigorta`.

## Hukuk Takip

- **Sayfa:** `/hukuk`. Sekmeler: Alacak Takibi, Hukuki Dosyalar, Özel Dosyalar, Avukatlar. Hukuki Dosyalar avukatların listesidir: firma (ya da müşteri) ve avukat seçilir, altında mahkeme ve icra dosyaları listelenir. Satıra tıklayınca `/hukuk/<id>`: son durum notları, duruşmalar, son tarihler, masraflar, belgeler.
- **İzinler** (Yetkilendirme → Hukuk Takip):
  - Her sekmenin kendi izni vardır; bir sekmenin izni ötekini açmaz. "Yönet" aynı sekmenin "görüntüle"sini kendiliğinden açar.
  - **Hukuki Dosyalar:** `legal-cases:view` (avukatı olduğu dosyaları görür), `legal-cases:manage` (onları düzenler, kendi adına yeni dosya ekler, avukatı değiştiremez), `legal-cases:manage-all` (herkesinkini görür ve düzenler, Excel'den yükler).
  - **Alacak Takibi:** `legal-debts:view`, `legal-debts:manage`. **Avukatlar:** `legal-lawyers:view`, `legal-lawyers:manage`. **Özel Dosyalar:** `legal-private:*` (aşağıda).
  - Sayfa izni `legal:view` Yetkilendirme'de görünmez; sekme izinlerinden biri verilince açılır (`IMPLIED_PERMISSIONS` ve frontend `PAGE_OPENED_BY`).
  - 29.12.2026'da eski `legal:view`, `legal:view-all`, `legal:manage` izinleri kaldırıldı; migration `20261229100000_hukuk_sekme_izinleri` karşılıklarını yazar.
- **Görme kuralı backend'de:** `legal.repository.ts` → `caseScope`. Başkasının dosyası adresle açılmak istenirse 404 döner; belgeler de aynı kuraldan geçer.
- **Dosyanın sahibi** ya grup firması (`companyId`) ya da davasını takip ettiğimiz müşteridir (`clientName`, serbest metin); ikisi birden olmaz. Müşteri, kişi kartlarındaki firma listesine eklenmez.
- **Pasif** (`passiveAt`): kişi elle alır, "Yeniden aktif yap" ile geri döner. Satır gri ve en altta durur; uyarılara ve aktif dosya sayısına girmez. Dosya durumundan ve takipsizlikten bağımsızdır.
- **Firma / müşteri seçimi:** grup firmaları ve ziyaret eklerken çıkan firmalar tek kutuda aranır (`legal-owner-field.tsx`): firma kaydının tamamı (Hukuk "yönet" izniyle; `companies:suggest` aranmaz) ve kişinin kendi ziyaret / Check-Up kayıtlarındaki firmalar (`/api/customers/search`). Seçilen müşteri `customerId` ile bağlanır; listede yoksa yazılan ad `clientName` olarak kalır. Migration `20261230100000_hukuk_dosya_musterisi`.
- **Excel'den yükle** (`legal-cases:manage-all`): avukatların "HUKUK DOSYA" listesi (`utils/legal-case-import.ts`). Her sekmenin firması / müşterisi ve avukatı ekranda seçilir, gri satır pasif gelir, "Dosya borcu" hücresinden tutar, yatan para ve itiraz / takipsizlik ayrılır. Aynı birim ve dosya no ikinci kez eklenmez.
- **Avukatlar:** unvanında (`JobTitle.nameTr`) "avukat" geçen aktif kişilerin kaydı liste açılınca oluşur. Unvanı farklı olan Kokpit kişisi "Avukat ekle" ile seçilir; dışarıdan avukat/büro eklenmez. Ad, telefon ve e-posta kişi kartından okunur. Listeden çıkarılan ya da pasif olan avukat yeni dosyada seçilemez, eski dosyalarında kalır.
- **Avukatın baktığı firmalar:** seçilmezse bütün firmalar. Bu seçim yalnızca dosyada hangi avukatların çıkacağını belirler, görme yetkisi vermez.
- **Firmalar** kişi kartı ve bordrodaki listenin kendisidir (`GroupCompany`). Üst/alt firma ayrımı 24.12.2026'da kaldırıldı: bütün firmalar tek düz listedir; veritabanındaki `parentId` alanı duruyor ama Hukuk Takip onu kullanmaz.
- **Uyarılar** yalnızca ekranda: 7 gün içindeki duruşma ve son tarih sarı, geçen son tarih kırmızı. Yasal süre hesaplanmaz, tarih elle girilir. E-posta gitmez.
- **Günlük rapor:** avukat listesindeki kişinin Hukuki Dosyalar'da ve Özel Dosyalar'da yaptığı her şey (yeni dosya, alan değişikliği, son durum, duruşma, son tarih, masraf, belge) kendi günlük raporunun otomatik bölümüne düşer: önce yapılan işlemler (güncellemede önceki haliyle), altında dosyanın o anki bütün bilgileri; OSGB hareketleriyle aynı tablo (`ExternalReportActivity`, kaynak `HUKUK_TAKIP`). Rapor gitmeden düzeltilen kayıt tek madde kalır. Alacak Takibi ve Excel'den yükleme yazılmaz. Özel dosya bilgilerini raporun alıcıları ve Admin de okur (kullanıcı kararı, 29.12.2026). Kod: `legal-report-activity.service.ts`, `utils/legal-report-html.ts`.
- **Silme yok:** kaldırılan kayıtta `deletedAt` dolar, dosyası saklanır. **Belgeler:** PDF, Word, JPG, PNG; en fazla 10 MB; `LEGAL_FILE_DIR` (varsayılan `uploads/legal`).
- Bordrodaki "Personel İcra/Nafaka Takibi" ayrıdır, bağlantısı yoktur. Migration: `20261222150000_hukuk_takip`, `20261225160000_hukuki_dosyalar`, `20261226140000_ozel_dosyalar_tebligat`, `20261228150000_hukuk_guncelleme_tarihi` (kullanılmıyor, `20261228170000_hukuk_guncelleme_tarihi_kaldir` geri alır).

### Özel Dosyalar sekmesi

- **Ne için:** müşterilerin özel dosyaları (miras davası gibi). `/hukuk?sekme=ozel`, ayrıntı `/hukuk/ozel/<id>`. Firma yerine **dosya muhatabı** grup firmalarından (`companyId`) ya da müşterilerden (`customerId` / `clientName`) seçilir; avukatın baktığı firmalar aranmaz. 30.12.2026'dan önce açılan dosyada çalışan (`personId`) olabilir; o çalışan izni varsa dosyasını görmeye devam eder, yeni çalışan seçilemez. Müşterinin hesabı olmadığı için dosyayı avukatı ve "herkesinki" izni olan görür. Dosyayı davanın avukatı ekler; avukatı kendisi olur. "Herkesinkini yöneten" ise avukatı seçerek ekler.
- **İzinler:** `legal-private:view` (kendi dosyasını görür), `legal-private:manage` (kendi dosyasını düzenler, avukatsa yeni ekler), `legal-private:manage-all` (herkesinkini görür ve düzenler). Üstteki alttakini ve sayfayı kendiliğinden açar. Migration hiçbirini Admin'e eklemez.
- **"Kendi dosyası":** muhatabı ya da avukatı olduğu dosya; ekleyen olmak görmeye yetmez. Muhatabın ve avukatın da en az `legal-private:view` izni olmalıdır.
- **Ayrım:** kayıtlar `LegalCase` tablosundadır (`isPrivate`). `caseScope` olağan uçlarda bunları hiç getirmez; Hukuki Dosyalar izinleri açmaz. Özel dosyalar yalnızca `/api/legal/private` uçlarından gelir. İşlem kayıtlarına ad yazılmaz, yalnızca dosya ID'si yazılır.

### Alacak Takibi sekmesi

- **Ne için:** borcunu ödemeyen müşteriler (`/hukuk?sekme=alacak`, ayrıntı `/hukuk/alacak/<id>`). Müşteri bize borçluysa buraya, diğer hukuki işler Dosyalar'a girilir.
- **İzinler:** `legal-debts:view` ve `legal-debts:manage`. Tahsilat ekibine bunlar verilir; mahkeme davalarını görmezler. Hukuki Dosyalar izinleri bu sekmeyi açmaz. İzni olan bütün alacakları görür.
- **Aşamalar:** İhtar, Arabuluculuk, İcra, Hukuki dosyaya aktarıldı, Kapandı. "Aşama değiştir" her geçişi tarihiyle `LegalDebtStep`'e yazar; yalnızca son aşama geri alınabilir. Kapatırken sonuç zorunludur.
- **Hukuki dosyaya aktarma** (yalnızca icradan, `POST /debts/:id/transfer`): Hukuki Dosyalar'da dosya açılır, notlar ve belgeler kopyalanır; ödemeler, aşamalar, tebliğ ve iletişim bağlı kayıttan (`LegalCase.debtId`) gösterilir. Alacak burada da kalır. Aynı birim ve dosya no zaten varsa onayla o dosyaya eklenir, dolu alanları değişmez. Aşama geri alınırsa bağ kopar, hukuki dosya silinmez.
- **İhtar tarihleri:** `noticeDate` (ihtarın üzerindeki tarih) ihtar aşamasının tarihiyle aynı tutulur; `noticeSentAt` (gönderildiği tarih) ayrıca girilir, boş kalabilir; `noticeDeliveredAt` (tebliğ tarihi) yalnızca "Tebliğ edildi" iken girilir. Sıra ihtar → gönderim → tebliğdir. Excel'den gelen tarih ihtar tarihidir.
- **Güncel bakiye elle girilir** (Tahsilat Yönetimi'nden gelmez). Ödeme eklerken "Güncel bakiyeden düş" seçilebilir; ödemeyi düzenlemek ya da kaldırmak bakiyeyi değiştirmez.
- **Borçlu** müşteri listesinden (`Customer`, ziyaret raporundaki firma önerisiyle aynı liste) seçilir; elle ad yazılamaz, sunucu da denetler. Listede olmayan borçlu yalnızca Excel'den yüklenen kayıtta olabilir; o kayıt borçlusu değişmeden düzenlenebilir. İletişim bilgisi elle yazılır, hiçbir yerden önerilmez.
- **Excel'den yükle:** sayfa adı aşamayı belirler (İHTAR, ARABULUCU, İCRA, KAPANAN). Ön izlemede tarih ve tutar hataları gösterilir, onaylanmadan kayıt yapılmaz. "Excel'e aktar" aynı düzende dosya verir. Kural: `utils/legal-debt-excel.ts`.
- Migration: `20261223150000_hukuk_alacak_takibi`.

## İzinler

Yetkilendirme ekranında İzinler başlığı altında iki sayfa izni ve bir işlem izni var. **Kimin kimin iznini onaylayacağı Yetkilendirme'den değil, Ekipler sayfasından gelir.**

| Ekranda | İzin adı | Ne sağlar |
|---|---|---|
| İzinlerim (izin talep et) | `leaves:view` | İzinlerim sayfası: kendi izin bakiyesini ve geçmişini görür, izin talep eder, bekleyen talebini geri çeker. |
| İzin talepleri (ekibin izinlerini onayla) | `leave-requests:view` | İzin Talepleri sayfası: **yöneticisi olduğu ekiplerin üyelerinin** taleplerini onaylar/reddeder, PDKS uyuşmazlığını çözer, izin girer/siler, Excel'e aktarır. Yönetici değilse sayfa boş görünür. |
| Tüm izinleri yönet (İK) | `leaves:approve` | Herkesin izinlerini görür ve Excel'e aktarır; **ekip yöneticisi olmayan** kişilerin taleplerini onaylar. Sayfayı açabilmek için `leave-requests:view` de verilmelidir. |
| Hassas bilgileri görüntüle (Kişi Kartı) | `people:profile:sensitive` | İzin Excel'inde mazeret izni sütunları (evlilik, vefat, babalık, çocuk bakımı...) yalnızca bu izinle gelir. |

### Kurallar

- **Onaylayan kişi:** talep sahibinin ekip yöneticisi. Yöneticinin onayı kesindir, ikinci bir onay yoktur.
- **Yöneticisi olmayan kişi** (ör. hiçbir ekipte üye olmayan bir yönetici): talebi `leaves:approve` izni olanlara düşer.
- **Kimse kendi talebini onaylayamaz/reddedemez**, kendi PDKS uyuşmazlığına karar veremez (yönetici ya da İK olsa da). Talebi, onun yöneticisi ya da İK karara bağlar.
- **API de aynı izinlere bakar:** `leaves:view` olmadan kendi izin uçları, `leave-requests:view` olmadan ekip uçları 403 döner. Menü rozetleri (bekleyen talep sayısı) izin yoksa 0 döner. Yetki kodu: `backend/src/routes/daily-report.routes.ts`; kimin kimi yönettiği: `daily-report.service.ts` (`leaveScope`, `assertCanManageLeave`).
- **Bakiye:** kişi kartında açılış bakiyesi (devreden gün + tarih) girilmeden yıllık izin hesaplanmaz. Hak ediş İş Kanunu md. 53'e göre (5 yıla kadar dahil 14, 15 yıldan az 20, 15 yıl ve üstü 26 gün; 18 yaş ve altı, 50 yaş ve üstü en az 20 gün).
- **Mazeret izinleri** yıllık izinden düşmez; kanuni sınırları aşan talep onaylanamaz.
- **Otomatik işler** (`backend/src/jobs/leave-jobs.ts`, 08:00'den sonra 15 dakikada bir): biten izinlerin PDKS kontrolü, 2 gündür bekleyen talep hatırlatması, yeni hak ediş bildirimi. `.env`'de `LEAVE_JOBS=off` kapatır.
- **Yeni bir İK kullanıcısı için:** rolüne `leave-requests:view` + `leaves:approve` verin; mazeret sütunlarını da görecekse `people:profile:sensitive`.

## Cari Borçlar

**Yetki tablosu (Yetkilendirme → Tahsilat):**

| Yetki | Ne açar |
|---|---|
| Cari borçları görüntüle (kendine atananlar) — `receivables:view` | Sayfayı açar. Yalnız kendisine atanan firmaları (Tahsilat Takibi ataması ya da firmaya özel sorumlu) görür; iletişim kişisi / telefon girer. WhatsApp hiç görünmez. |
| Tahsilat yöneticisi (tüm firmalar ve genel ayarlar) — `receivables:view-all` | Bütün firmalar; Tahsilat Takibi'ni kişilere atar, firmaya özel sorumlu seçer, firmaları başka tahsilata taşır (DİA değişmez, Kokpit'te kalıcı). Genel durum'daki WhatsApp gönderim kartını görür. "Firma ayarı" yetkisiyle birlikte genel mesaj kurallarını değiştirir. |
| Tahsilat: WhatsApp yazışmaları ve mesaj gönder — `receivables:send` | Görebildiği firmalarda WhatsApp sekmesi, cevaplar, bildirim, şablon gönderme, Kokpit'ten cevap, arama sonucu. Aynı numaradaki diğer firmaların cevapları da görünür (numara = sohbet). |
| Tahsilat: firma ayarı, hatırlatma ve kurallar — `receivables:manage` | Görebildiği firmalarda tahsilat ayarı, hatırlatma, aylık tutar; kural rakamları. |
| Tahsilat: DİA Excel'i yükle — `receivables:import` | Excel yükleme. |

Kısıtlar sunucuda uygulanır (`backend/src/services/receivable-access.service.ts`): görülmeyen firmanın ayrıntısı, takvimi, geçmişi açılmaz, ona işlem yapılamaz; WhatsApp yetkisi yoksa firma yanıtlarından mesaj/cevap alanları çıkarılır. Migration `20261215120000` bugün sayfayı gören herkese `receivables:view-all` verir (kimse kısıtlanmaz); kısıtlamak için bu yetki kaldırılır.


- **Cari Borçlar** sayfası (`/cari-borclar`, Yetkilendirme → Tahsilat): **Cari borçları görüntüle** (`receivables:view`). Excel yükleme ayrı izin: **Cari borç Excel'i yükle (DİA)** (`receivables:import`). Migration ikisini de Admin rolüne ekler; muhasebe/tahsilat ekibine elle verilir.
- Muhasebe DİA'dan bakiye listesini Excel olarak alır ve yükler. Önce önizleme gelir (veritabanına yazmaz), "Yükle" ile kaydedilir.
- **Her yükleme o günün fotoğrafıdır.** Ekranda en son yükleme görünür; eskiler silinmez, Yükleme geçmişi'nden açılır. Firma kaydına (Customer) hiçbir şey yazılmaz.
- **Sütunlar başlık adından bulunur**, sıra önemli değil; başlıktan önce rapor başlığı satırları olabilir (ilk 15 satırda aranır). Zorunlu: Ünvan + Bakiye (ya da Borç/Alacak). Varsa okunur: Firma Adı (birim), Cari Kodu, Vergi No, TC, Cep Telefonu, Telefon, B/A, Vade Tarihi, Gecikme Günü, Vadesi Geçen Tutar. Ünvan sütunu yoksa "Firma Adı" ünvan sayılır. "Toplam" satırları atlanır.
- **Telefon:** önce cep sütunu, sonra diğerleri; ilk Türkiye cep numarası `905XXXXXXXXX` olarak saklanır. Sabit hatta WhatsApp gitmez.
- **Firma eşleşmesi:** aynı vergi no / TC, yoksa şirket ekleri hariç aynı ünvan (tek firma). Eşleşmeyenler "Kokpit'te kayıtlı değil" görünür. TC kimlik no saklanmaz.
- **Değişim sütunu:** aynı firma + birimin bir önceki yüklemedeki bakiyesiyle farkı (ödeme yapılmış mı).
- Kod: `backend/src/services/receivable-import.service.ts`, `backend/src/routes/receivable.routes.ts`, `frontend/app/(dashboard)/_components/screens/receivables-screen.tsx`, `.../receivables/upload-view.tsx`, `frontend/lib/receivables.ts`.
- **Tahsilat ayarı, hatırlatma, aylık tutar:** **Tahsilat ayarı, hatırlatma ve aylık tutar gir** (`receivables:manage`). Migration Admin rolüne ekler. Firma penceresinden (satıra tıklayınca) girilir; Excel'den gelmez, yüklemeler arasında kalır. Her değişiklik firmanın tahsilat geçmişine yazılır.
- **Mesaj sütunu (kural, firma bazında; birimler toplanır):** borç yoksa gitmez → "Mesaj gönderme" ayarlıysa gitmez, "Sadece aransın" ise aranacaklar → açık hatırlatma/söz varsa günü gelene kadar bekler, günü gelince "Bugün hatırlatılacak" (rakamlara bakılmaz) → borç ≥ en az tutar (5.000 TL) **ya da** borç ÷ aylık fatura ≥ en az ay (3) ise gider → cep numarası yoksa "Numara yok". Rakamlar ekrandaki "Mesaj kuralı → Değiştir" ile ayarlanır.
- **Hatırlatma türleri:** bu tarihte hatırlat, ödeme sözü, her ay (ayın 1–28'i). Geçmiş tarih girilemez.
- **Yeni Excel yüklenince** açık hatırlatmalar karşılaştırılır (önizlemede gösterilir): borç kapandı/düştü → tek seferlik hatırlatma ve söz "ödeme geldi" ile kapanır, tekrarlayan açık kalır (borç yoksa o ay mesaj gitmez); söz tarihi geçmiş ve borç düşmemişse "sözü tutulmadı". Firma yeni dosyada yoksa borcu kapanmış sayılır. Kod: `backend/src/services/receivable-collection.service.ts`.
- **WhatsApp (Kapso):** **Tahsilat WhatsApp mesajı gönder (Kapso)** (`receivables:send`); migration Admin rolüne ekler. Cevaplar Kokpit'ten değil **Kapso'nun ekranından** yazılır; Kokpit gönderir ve izler.
  - "WhatsApp gönder" yalnızca kuralın "Mesaj gidecek" / "Bugün hatırlatılacak" dediği firmalara gider (bir seferde en fazla 300). Gönderim anında kural yeniden hesaplanır.
  - Aynı firmaya en erken **15 gün** sonra (Mesaj kuralı → Değiştir) tekrar gider. Son mesaj iletilemediyse o numaraya tekrar denenmez ("İletilemedi").
  - **Her grup şirketinin kendi şablonu var** (gönderen cümlesi ve IBAN şablonun sabit metninde). Gövde iki değişkenli: `{{1}}` firma ünvanı, `{{2}}` bakiye ("1.250" ya da "1.250,50"; "TL" metinde). Örnek: "Merhaba, Akkaş OSGB'den size ulaşıyoruz. {{1}} firmasına ait cari hesapta *{{2}} TL* açık bakiye bulunmaktadır. … IBAN …"
  - Firmanın borcu olan her grup şirketinden **ayrı mesaj** gider, o şirketin bakiyesiyle. Şablonu tanımlı olmayan ya da grup şirketi belirtilmemiş borca mesaj gitmez (gönderim sonucunda "atlandı" olarak yazar). Aynı gün giden mesajlar "cevapsız mesaj" sayımında tek sayılır.
  - **Toplu gönderim arka planda:** "Hepsine gönder" sunucuda bir iş (`ReceivableSendJob`) başlatır (`POST /api/receivables/messages/jobs`); firmalar sırayla gönderilir, ekranın üstünde ilerleme şeridi ve **Durdur** (`/messages/jobs/:id/stop`) vardır, sayfa kapatılabilir. Aynı anda tek iş çalışır. Sunucu yeniden başlarsa iş kaldığı firmadan devam eder; mesaj kaydı Kapso'ya göndermeden önce yazıldığı için yarıda kalan firmaya ikinci mesaj gitmez.
  - **Günlük WhatsApp sınırı** (Kural → "Günlük WhatsApp sınırı (kişi)", varsayılan 250): son 24 saatte Kokpit'ten şablon giden farklı numara sayısı bu sınıra gelince yeni numaraya mesaj gitmez; toplu gönderim "Günlük WhatsApp sınırı doldu" ile durur, kalanlar ertesi gün yine "Mesaj gidecek"te olur. Numaranın Meta sınırı yükseldikçe artırılır. Migration: `20261204130000_toplu_gonderim`.
  - Webhook: Kapso'da numaranın webhook'u `https://kokpit.akkasgroup.com/api/kapso/webhook`, tür kapso, olaylar `whatsapp.message.received/sent/delivered/read/failed`, gizli anahtar = `KAPSO_WEBHOOK_SECRET`. İmza (`X-Webhook-Signature`, HMAC-SHA256) doğrulanır.
  - Firma cevap verince (buton ya da yazı) listede "Cevap verdi / Arama istedi / Ödediğini söyledi / Ekstre istedi" görünür; işlenene kadar o firmaya yeni mesaj gitmez.
  - **Kapso'nun ekranından yazılan cevaplar** da webhook ile gelir (Kokpit'ten gitmemiş giden mesaj): firmanın konuşmasında "Kapso'dan yazıldı" olarak görünür, iletildi/okundu izlenir ve o firmanın bekleyen cevapları kendiliğinden **işlendi** olur. Bu mesajlar 15 gün kuralına ve listedeki "son mesaj"a sayılmaz. Cevap gerekmeyen durumda firma panelinden elle "İşlendi" denir.
  - `.env` (compose.prod.yml'e eklendi): `KAPSO_API_KEY`, `KAPSO_PHONE_NUMBER_ID`, `KAPSO_WEBHOOK_SECRET`, `KAPSO_TEMPLATES` (grup şirketi = şablon adı, virgülle: `OSGB=osgb_bakiye_v2,AKER=aker_bakiye,DANIŞMANLIK=danismanlik_bakiye`; sol taraf bakiye Excel'indeki grup şirketi adı, Türkçe harf ve büyük/küçük harf farkı önemsiz; şablon adı değişince (_v3) yalnızca bu satır güncellenir), isteğe bağlı `KAPSO_TEMPLATE_LANG` (tr). Kod: `backend/src/services/receivable-message.service.ts`, `routes/kapso-webhook.routes.ts`.
- **Grup şirketleri (AKER, DANIŞMANLIK, NURALAİ, OSGB, TEKNOLOJİ):** listenin üstündeki "Grup şirketleri" seçicisi. **Tümü**: her firma tek satır, bakiye bütün birimlerin toplamı, altında döküm (OSGB 9.000 · DANIŞMANLIK 2.000). Bir ya da birkaç birim seçilince yalnızca onların toplamı. Mesaj kuralı ve WhatsApp'taki bakiye her zaman firmanın bütün birimlerinin toplamıdır. Bu sütun Excel'de "Grup Şirketleri / Grup Şirketi / Firma Adı / Firma / Birim / Şube / Şirket / Alt Cari / İşletme…" başlıklarından biriyle gelmeli. Seçicideki liste her zaman Kokpit'teki grup şirketlerinden (Cari Aktarımı "Firma Adı") gelir.
  - **Grup şirketi başına ayrı dosya:** yüklerken "Bu dosya hangi grup şirketine ait?" seçilir (ör. OSGB). Dosyanın bütün satırları OSGB bakiyesi olur; son yüklemedeki **diğer grup şirketlerinin satırları aynen taşınır**, böylece ekran her zaman bütün grup şirketlerinin güncel hâlini gösterir. Grup şirketi belirtilmeden yüklenmiş eski satırlar bakiyesi 0 olarak taşınır (aynı borç iki kez sayılmasın; firma kalır). Dosyada sütun varsa seçim yok sayılır.
  - Grup şirketi belirtilmemiş borç **hiçbir grup şirketine yazılmaz** (Kokpit firma kaydındaki grup şirketlerine bakılmaz: firma birkaç grup şirketinde kayıtlı olsa da borç yalnız birine aittir); yalnız "Tümü"nde görünür, seçicide "N firmanın grup şirketi belirtilmemiş" notu çıkar.
  - **Şirket sayfaları:** ekranın üstünde Tümü + her grup şirketi sekmesi. Sekmede borçlu sayısı, toplam, bakiyenin hangi tarihli dosyadan olduğu ("Güncel: 04.12"; 7 günden eskiyse sarı) ve kontrol bekleyen eski bakiye sayısı görünür. Şirket seçiliyken liste, gönderim ve "Excel yükle" yalnız o şirket içindir.
  - **Yeni Excel her zaman günceldir; dosyada olmayan firma düşmez.** Dosyanın kapsamı (seçilen grup şirketi ya da dosyadaki grup şirketleri) içinde önceki yüklemede borçlu olup bu dosyada olmayan firma eski bakiyesiyle **"Son yüklemede yok"** olarak taşınır (okunduğu tarihle). Kullanıcı "Borç devam ediyor" (mesaj gidebilir) ya da "Ödedi" (onay sorulur, bakiye 0 olur; **firma hiçbir durumda silinmez**, aramada bulunur) diyene kadar mesaj kuralına sayılmaz; firmanın başka borcu yoksa durumu **"Kontrol et"** olur (Bugün'de ayrı grup). Bu firmalarda hatırlatma/söz sonucu çıkarılmaz. İşlem: `POST /api/receivables/firm/missing` (`receivables:send`), firma geçmişine yazılır.
  - Her bakiye satırında önceki bakiye (`prevBalance`), "yeni gelen" işareti ve okunduğu an (`seenAt`) saklanır: listede "↓ ödeme geldi", "Yeni", "Son yüklemede yok", "12 gün önce" etiketleri; Tüm firmalar'da "Son yüklemede yok / Yeni gelen / Ödeme geldi" süzgeçleri. Yükleme önizlemesi "Son yüklemeyle karşılaştırma" gösterir (ödeme gelen, borcu artan, yeni, dosyada olmayan); önceki borçluların %20'si ve en az 5'i yoksa "Dosya eksik olabilir" uyarısı çıkar. Migration: `20261204100000_bakiye_guncellik`.
- **Geçmişten çıkarım:** yüklemeler boyunca firmanın toplam bakiyesi düşmediyse "N aydır ödeme yok" (ilk yüklemeden beri ise "en az N ay"), düştüyse "son ödeme: tarih". Mesajlar için "N mesaj · dönüş yok". Liste ve panelde etiket, "Uyarı" filtresi (2+/3+/6+ ay ödemesiz, hiç dönüş yok, cevap vermiş) ve "3+ ay ödemesiz" kutusu. Yükleme ne kadar sık yapılırsa sonuç o kadar keskin.
- **Kademe:** son cevaptan beri art arda 2 (Kural → ayarlanır) şablona dönüş yoksa mesaj durur, firma **"Aranmalı"** olur. Firma cevap verince sayaç sıfırlanır.
- **Kokpit'ten cevap:** firma panelindeki WhatsApp sekmesinde kutu hep görünür; üstündeki bilgi notu WhatsApp'ın kuralını anlatır: müşterinin son mesajından sonraki **24 saat** içinde serbest metin yazılır (kalan süre yazar), sonra ya da firma hiç yazmadıysa yalnızca şablon. Gönderince bekleyen cevaplar işlenir. Elle yazılan cevaplar (Kapso ya da Kokpit) 15 gün kuralına sayılmaz.

## Telefon bildirimi (Web Push) ve rapor hatırlatması

- Ayrı bir ayar ekranı ya da pencere yok: rapor yazan kişi sayfada ilk dokunduğunda telefonun kendi bildirim izni sorusu çıkar (kapatılırsa en erken 1 gün sonra yeniden). Sonrası telefonun ayarlarına bağlıdır (Ayarlar > Bildirimler > Koqpit). İzin verilen cihazın aboneliği `PushSubscription` tablosuna kişiye bağlı saklanır; izin kaldırılınca gönderimde kendiliğinden silinir, ayarlardan yeniden açılınca bir sonraki girişte kendiliğinden oluşur. Çıkış yapınca o cihazın aboneliği silinir; aynı cihazda başka kişi girerse bildirimler ona gelir.
- iPhone'da yalnız ana ekrana eklenmiş Koqpit'te (iOS 16.4+) çalışır; Android ve bilgisayarda Chrome / Edge / Firefox.
- `frontend/public/sw.js` yalnız bildirimi gösterir ve tıklanınca sayfayı açar; sayfa önbelleği tutmaz.
- **Günlük rapor hatırlatması:** iş günleri belirlenen saatte (varsayılan 21:00, İstanbul) o gün henüz rapor göndermemiş, "Günlük raporum" yazma yetkisi olan ve bildirimi açık kişilerin bütün cihazlarına bir kez "Günlük raporunuz ulaşmadı" bildirimi gider; dokununca Günlük Raporum açılır. Hafta sonu, tam gün resmi tatil ve tam gün izinliler atlanır; taslak gönderilmiş sayılmaz. Kişi+gün `DailyReportReminder` tablosunda tekil (ikinci bildirim gitmez); sunucu o saatte kapalıysa sonradan gönderilmez. Kod: `backend/src/services/daily-report-reminders.ts`, `push.service.ts`.
- `.env`: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (bir kez `npx web-push generate-vapid-keys` ile üretilir; değişirse herkes bildirimi yeniden açar), `VAPID_SUBJECT` (mailto: adresi), `DAILY_REPORT_REMINDERS=on` (varsayılan kapalı), `DAILY_REPORT_REMINDER_HOUR` (0-23, varsayılan 21).
