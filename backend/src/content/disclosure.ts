/**
 * Çalışan aydınlatma metni (KVKK m.10).
 *
 * Kişi sisteme girdiğinde, bu sürümü henüz okumadıysa metin ekranda açılır ve
 * "Okudum, bilgilendirildim" demeden devam edemez. Bu bir "onay" değildir:
 * KVKK Kurulu'nun 2026/347 sayılı ilke kararına göre aydınlatma için onay
 * istenmez, yalnızca bilgilendirmenin yapıldığı kayıt altına alınır.
 *
 * Metni değiştirince `version`ı da değiştir: herkes yeni sürümü tekrar okur,
 * eski okuma kayıtları kanıt olarak kalır. Okunan metnin özeti (hash) de
 * kayda yazıldığı için sürümü değiştirmeden metni düzenleme.
 *
 * `draft: true` iken pencerede "Taslak" etiketi görünür. Hukukçunun
 * hazırladığı metin gelince içeriği değiştir ve `draft: false` yap.
 */
export type DisclosureText = {
    version: string;
    title: string;
    draft: boolean;
    /**
     * Sade biçim: "## " ile başlayan satır alt başlık, "- " ile başlayan satır
     * madde, boş satır paragraf ayırır, **iki yıldız** arası kalın yazılır.
     */
    body: string;
};

export const DISCLOSURE: DisclosureText = {
    version: "2026-12-01",
    title: "Kişisel Verilerin Korunması Kanunu Kapsamında Personel Aydınlatma Metni",
    draft: false,
    body: `Değerli Çalışanımız;

İşbu aydınlatma metni, veri sorumlusu tarafından, 6698 sayılı Kişisel Verilerin Korunması Kanununun ("KVKK") 10. maddesi ile Aydınlatma Yükümlülüğünün Yerine Getirilmesinde Uyulacak Usul ve Esaslar Hakkında Tebliğ çerçevesinde, kişisel verilerinizin işlenme amaçları, hukuki nedenleri, toplanma yöntemlerini, kimlere aktarılabileceğini ve KVKK kapsamındaki haklarınıza ilişkin olarak sizleri bilgilendirmek amacıyla hazırlanmıştır.

## 1. Hangi Kişisel Verilerinizi İşliyoruz?

İş sözleşmesi gereği ve ilgili kanunlar çerçevesinde;

- **Kimlik Verisi:** Adınız, soyadınız, T.C. Kimlik Numaranız, doğum tarihiniz, doğum yeriniz, cinsiyetiniz, medeni durumunuz, nüfus cüzdanı fotokopisi, imzanız, sosyal güvenlik numaranız
- **İletişim Verisi:** Şahsi telefon numaranız, ikametgah adresiniz, şahsi e-posta adresiniz, kurumsal e-posta adresiniz, şirket cep telefonu numaranız, e-posta imzanız, acil durumlarda ulaşmamızı istediğiniz kişinin irtibat bilgileri ve diğer aile üyelerinin ad-soyad, telefon ve doğum tarihi bilgileri
- **Lokasyon Verisi:** Şirket aracı lokasyon bilginiz
- **Özlük Verisi:** Özgeçmişiniz, askerlik terhis belgeniz, sürücü ehliyetinizin sureti, işe giriş/çıkış tarihi bilgileriniz, finansal ve maaş detaylarınız, bordronuz, prim tutarlarınız, banka hesap bilgileriniz, aylık toplam mesai bilginiz, izin durumu çıkış/dönüş tarihiniz, performans değerlendirmeleriniz, şirket işlerinin icrası sırasında yaptığınız masraflara ilişkin bilgiler, sigorta giriş/emeklilik bilgileriniz
- **Fiziksel Mekan Güvenliği Verisi:** Güvenlik kamerası kayıtlarınız
- **Hukuki İşlem:** Adli makamlarla yazışmalardaki bilgileriniz, Dava dosyasındaki bilgileriniz
- **İşlem Güvenliği ve Bilişim Sistemleri Kullanım Verisi:** Şirket bilgisayarınıza ait IP numaranız, şirketimizin bilgi ve irtibat sistemlerini kullanımınıza ilişkin bilgileriniz, kurumsal e-posta hesapları ve diğer kurumsal iletişim sistemlerinin kullanımına ilişkin IP adresi, kullanıcı hesabı, oturum açma ve kapatma kayıtları, erişim tarih ve saatleri, işlem kayıtları, log kayıtları, cihaz ve sistem tanımlayıcıları, erişim yetkileri, kurumsal ağ trafiğine ilişkin güvenlik kayıtları
- **Kurumsal İletişim ve Yazışma Verileri:** İşin yürütülmesi amacıyla kullanılan kurumsal e-posta hesapları, kurumsal mesajlaşma ve anlık iletişim uygulamalarındaki veriler , iş amaçlı telefon ve çağrı sistemleri verileri, müşteri ilişkileri yönetimi sistemleri verileri, dosya paylaşım sistemleri ve benzeri iletişim kanalları üzerinden gerçekleştirilen iletişimlere ilişkin üstveriler, gönderici ve alıcı bilgileri, tarih ve saat kayıtları, konu ve başlık bilgileri, ek dosya bilgileri, erişim ve işlem kayıtları ile somut olayın gerektirdiği durumlarda iletişim içerikleri
- **Mesleki Deneyim Verisi:** Öğrenim durumunuz, diplomalarınız, sertifikalarınız, aldığınız eğitimler, becerileriniz, aldığınız kurslar
- **Görsel ve İşitsel Kayıtlar:** Fotoğraflarınız, videolarınız, santral ses kayıtlarınız
- **Sağlık Verisi:** Detaylı sağlık bilgileriniz veya tıbbi bilgileriniz, istirahat raporlarınız

## 2. Kişisel Verilerinizi Hangi Amaçlarla İşliyoruz?

Yukarıda yer alan Kişisel ve Özel Nitelikli Kişisel Verileriniz;

- İnsan kaynakları politikaları ve süreçlerini (performans değerlendirmeleri, maaş planlamaları, eğitim ihtiyaçlarının tespiti, özlük dosyası oluşturma ve izin/mesai süreçlerinin takibi) planlayabilmemiz ve uygulayabilmemiz, şirket içi ve dışı iletişim faaliyetlerini, saklama ve arşiv faaliyetlerini yürütebilmemiz,
- Sizlere maaş ödemelerinizi, sigorta ödemelerini yapabilmemiz ve bunlara ilişkin vergi ve sosyal güvenlik yükümlülüklerimizi yerine getirebilmemiz,
- Acil durum yönetim süreçlerini, bilgi güvenliği süreçlerini, çalışan memnuniyeti ve bağlılığı süreçlerini, faaliyetlerimizi mevzuata uygun yürütebilmemiz,
- Müşteri memnuniyeti ve işlem güvenliğini sağlamak,
- Yürütülen ticari faaliyetlerin gerçekleştirilmesi için ilgili iş birimlerimiz tarafından gerekli çalışmaları yapabilmemiz ve buna bağlı iş süreçlerini yürütebilmemiz,
- Ticari ve/veya iş stratejilerini planlayıp, uygulayabilmemiz, finans ve muhasebe işlerini yürütebilmemiz,
- Sizlerin bedensel ve ruhsal güvenliğini, şirketimizin emniyetini ve bunlara ilişkin idari, teknik tedbirleri sağlayabilmemiz,
- Her türlü iş ilişkisine girilen şirketlerle ilgili kişilerin hukuki, teknik ve ticari-iş güvenliğini sağlayabilmemiz,
- Gerekli durumlarda kimlik bilgi ve belgelerinizi teyit edebilmemiz; suistimallerin, kayıp ve dolandırıcılığın önlenmesi için gerekli işlemleri yapabilmemiz,
- İlgili mevzuat gereği saklanması gereken bilgilerinizi muhafaza edebilmemiz; bilgi kayıplarının önlenebilmesi için kopyalanması ve yedeklenmesi işlerini gerçekleştirmemiz; bilgilerinizin tutarlılığının kontrolünü sağlayabilmemiz; bilgilerinizin güvenliği için gerekli teknik ve idari tedbirleri alabilmemiz,
- Düzenleyici ve denetleyici kurumlara, yasal düzenlemelerin gerektirdiği veya zorunlu kıldığı hukuki yükümlülüklerimizi yerine getirebilmemiz, yasal takipleri ve hukuki süreçleri yürütebilmemiz,
- Kimlik, İletişim, Özlük, Mesleki Deneyim, Görsel Kayıtlar ile İşlem Güvenliği ve Bilişim Sistemleri Kullanım Verileriniz; Akkaş Kokpit adlı platform aracılığıyla şirket içi operasyonel süreçlerimizin yürütülmesi, çalışan profillerinizin oluşturulması ve güncel tutulması, personel özlük bilgilerinin dijital ortamda kayıt altında tutulması, izin ve özlük taleplerinizin dijital ortamda takip edilmesi, mesai ve iş süreçlerinin takibi, kullanıcı hesaplarınızın tanımlanarak sisteme güvenli giriş ve yetkilendirme süreçlerinizin yönetilmesi, şirket içi iletişim rehberi ve organizasyon şemasının oluşturulması ile departmanlar arası koordinasyonun ve iş birliğinin artırılması ,

amaçları ile işlenecek, kaydedilecek, depolanacak, muhafaza edilecek, sınıflandırılacak ve gerektiğinde yukarıda belirttiğimiz amaçlar dahilinde yetkili kamu kurum ve kuruluşlara, bağlı şirketlerimizle entegre çalışabilmek amacıyla grup şirketlerimize, hukuki süreçlerin takibi amacıyla anlaşmalı olduğumuz avukatlık bürolarına, finans ve muhasebe işlerinin yürütebilmesi amacıyla mali müşavirlere, iş sözleşmesinin ifası amacıyla bankalara, iş sağlığı ve güvenliği hizmetini yerine getirmek amacıyla OSGB şirketine, şirketin ihtiyaçlarını karşılamak amacıyla danışmanlara, bes amacıyla sigorta şirketine ve finans ve muhasebe işlerinin yürütebilmesi amacıyla muhasebe programı desteği aldığımız şirketlere aktarılabilecektir.

## 3. Denetim Faaliyetleri kapsamında veri işleme faaliyetinde bulunurken dikkat edilecek hususlar nelerdir?

Şirket tarafından çalışanlara tahsis edilen veya işin yürütülmesinde kullanılan kurumsal iletişim araçları ve bilişim sistemleri üzerindeki denetim faaliyetleri; denetimin amacı, kapsamı, yöntemi ve sınırları önceden belirlenerek çalışanlara açık ve anlaşılır biçimde bildirilir. Bu bilgilendirmede, hangi iletişim araçlarının ve sistemlerin denetime tabi olduğu, denetimin hangi amaçlarla gerçekleştirileceği, hangi yöntemlerin kullanılacağı ve denetim sonucunda elde edilen kişisel verilerin hangi amaçlarla işlenebileceği açıklanır. Denetim faaliyetleri, önceden bildirilen amaç ve kapsamla sınırlı olarak yürütülür. Özel kullanıma izin verilen veya özel kullanımın iş amaçlı kullanımdan ayrılamadığı durumlarda, çalışanın mahremiyet beklentisi ve özel hayatının gizliliği dikkate alınır. Öncelikle trafik ve log kayıtları, erişim kayıtları gibi daha az müdahaleci yöntemler değerlendirilir. Bu yöntemlerin denetimin amacına ulaşmak bakımından yetersiz kalması ve içerik incelemesinin gerekli olması halinde, ilgili hukuki şartlar çerçevesinde daha kapsamlı inceleme yapılabilir. Kurumsal e-posta ve mesajlaşma içeriklerinin incelenmesi; somut, meşru ve belirli bir işleme amacının bulunması, içerik incelemesinin bu amaca ulaşmak için gerekli olması ve daha az müdahaleci yöntemlerin yeterli olmaması şartlarıyla gerçekleştirilebilir. İnceleme, belirlenen amaçla bağlantılı, sınırlı ve ölçülü tutulur; yalnızca inceleme amacı bakımından gerekli içeriklere erişilir. İnceleme sırasında çalışanın mahremiyet beklentisi ve iletişimde yer alan üçüncü kişilerin hakları gözetilir. Denetim sırasında müşterilere, tedarikçilere, çalışanlara veya diğer üçüncü kişilere ait kişisel verilerin elde edilmesi hâlinde bu verilerin işlenmesi ve bunlara erişim denetimin amacı ve gereklilikleriyle sınırlı tutulur. Denetim sonucunda elde edilen kişisel verilere erişim, yalnızca görev ve yetkileri kapsamında erişmesi gerekli olan yetkili kişilerle sınırlandırılır. Erişim yetkileri belirlenir ve gerekli erişim kayıtları tutulur. Denetim sonucunda elde edilen veriler, ilgili hukuki şartların bulunması ve işleme amaçlarıyla bağlantılı, sınırlı ve ölçülü olması kaydıyla bilgi güvenliği olaylarının incelenmesinde, disiplin süreçlerinde, iş ilişkisinin yürütülmesi veya sona erdirilmesi süreçlerinde ve hukuki uyuşmazlıklarda kullanılabilir.

## 4. Kişisel Verilerinizin Toplanma Yöntemleri Ve Bunlara İlişkin Hukuki Sebepler Nelerdir?

Yukarıda belirtilen kişisel verileriniz 6698 sayılı Kanun'un 5. ve 6. maddelerinde belirtilen **(i)** açık rızanın alınması **(ii)** kanunlarda açıkca öngörülmesi **(iii)** veri sorumlusunun hukuki yükümlülüğünü yerine getirebilmesi için zorunlu olması **(iv)** bir sözleşmenin kurulması veya ifasıyla doğrudan doğruya ilgili olması kaydıyla, sözleşmenin taraflarına ait kişisel verilerin işlenmesinin gerekli olması **(v)** ilgili kişinin temel hak ve özgürlüklerine zarar vermemek kaydıyla veri sorumlusunun meşru menfaati için zorunlu olması hukuki işleme sebepleriyle ve aşağıda belirtilen verileriniz ise açık rızanıza dayanılarak işlenecektir:

- Size ulaşamadığımız durumlarda bu kişilere ulaşılabilmesi amacıyla acil durumlarda ulaşmamızı istediğiniz kişinin irtibat bilgileri,
- Acil bir durumda ilk müdahalenin yapılabilmesi amacıyla kan grubu bilginiz,
- SGK eksik gün bildiriminin yapılması amacıyla istirahat ve izin talebinizi gösteren sağlık raporunuz,
- Mevzuattan ("5510 sayılı Sosyal Sigortalar ve Genel Sağlık Sigortası Kanunu Md.18., 4857 Sayılı İş Kanunu Md. 74, Gebe Veya Emziren Kadınların Çalıştırılma Şartlarıyla Emzirme Odaları Ve Çocuk Bakım Yurtlarına Dair Yönetmelik) kaynaklanan yükümlülüklerimizi yerine getirebilmemiz amacıyla kadın çalışanlarımızın gebe olmaları halinde doktordan alacakları gebeliğe ilişkin çalışabilir/çalışamaz raporu,
- Fotoğraflarınız ve videolarınız, reklam ve tanıtım faaliyetlerini yürütebilmesi amacıyla işlenmesine ve kataloglarda, broşürlerde, sunucuları yurtdışında bulunan sosyal medya hesaplarında ve web sitesinde paylaşılmasına, aktarılmasına
- İş sağlığı güvenliği mevzuatına uyduğumuzu teyit edebilmek amacıyla İşyeri hekimimizin çalışmanıza mani bir sağlık probleminiz olup olmadığını gösteren beyanı.

Kişisel verileriniz, işbu Aydınlatma Metninde belirtilen amaçlar kapsamında Kanun'un 4. Maddesinde sayılan Genel İlkelere uygun olarak;

**a)** Hukuka ve dürüstlük kurallarına uygun olmak,

**b)** Doğru ve gerektiğinde güncel olmak kaydıyla,

**c)** Belirli, açık ve meşru amaçlar ile,

**d)** İşlendikleri amaçla bağlantılı, sınırlı ve ölçülü olarak,

**e)** İlgili mevzuatta öngörülen veya işlendikleri amaç için gerekli olan süre kadar muhafaza edilmek üzere otomatik olan ya da herhangi bir veri kayıt sisteminin parçası olmak kaydıyla otomatik olmayan yollarla (e-mail, kağıt ortamında, formlarla, telefonla vb.) işlenecek, kaydedilecek, depolanacak, muhafaza edilecek, sınıflandırılacak ve gerektiğinde yukarıda belirtilen yerlere aktarılabilecektir.

## 5. Kişisel Verilerinizi Yurt Dışına Aktarmakta mıyız?

Kişisel verilerinizi yurt dışına aktarmamaktayız.

## 6. Kişisel Verilerinizi Paylaşmak İstemezseniz?

İstenilen kişisel verilerinizi vermek istemezseniz, sizinle olan sözleşmeden doğan borçlarımızı (size ödeme yapma, size bir menfaat sağlama borcumuz vb.) veya yasal yükümlülüklerimizi (çalışanlarımızın sağlık ve güvenliğini sağlama vb.) tamamen yerine getiremeyebiliriz.

## 7. Kişisel Verilerin İşlenmesine Dair Haklarınız Nelerdir ve Bu Haklara Nasıl Erişebilirsiniz?

Anayasa'nın 20. maddesinde herkesin, kendisiyle ilgili kişisel veriler hakkında bilgilendirilme hakkına sahip olduğu ortaya konulmuştur. KVKK'nın 11. maddesinde kişisel veri sahibinin kanun kapsamındaki hakları sayılmıştır.

KVKK kapsamındaki haklarınıza ilişkin taleplerinizi "Veri Sorumlusuna Başvuru Usul ve Esasları Hakkında Tebliğ" Madde 5'e göre ERKAN AKKAŞ DANIŞMANLIK EĞİTİM SAN.VE TİC.LTD.ŞTİ. - AKKAŞ ORTAK SAĞLIK GÜVENLİK BİRİMİ LTD.ŞTİ. - AKKAŞ TEKNOLOJİ A.Ş. - AKER PATENT ERKAN AKKAŞ - CEN BİLGİ TEKNOLOJİLERİ MERKEZİ LİMİTED ŞİRKETİ - NURALAİ YAZILIM VERİ VE BİLİŞİM TEKNOLOJİLERİ LTD.ŞTİ.'ye yazılı olarak veya kayıtlı elektronik posta (KEP) adresi, güvenli elektronik imza, mobil imza ya da ilgili kişi tarafından veri sorumlusuna daha önce bildirilen ve veri sorumlusunun sisteminde kayıtlı bulunan elektronik posta adresini kullanmak suretiyle iletebilirsiniz.

**Veri Sorumlusu:** ERKAN AKKAŞ DANIŞMANLIK EĞİTİM SAN.VE TİC.LTD.ŞTİ. - AKKAŞ ORTAK SAĞLIK GÜVENLİK BİRİMİ LTD.ŞTİ. - AKKAŞ TEKNOLOJİ A.Ş. - AKER PATENT ERKAN AKKAŞ - CEN BİLGİ TEKNOLOJİLERİ MERKEZİ LİMİTED ŞİRKETİ - NURALAİ YAZILIM VERİ VE BİLİŞİM TEKNOLOJİLERİ LTD.ŞTİ.

**Adres:** Hasanpaşa Mah. Uzunçayır Cad. No:51 Akkaş Plaza Kadıköy/İstanbul

**Mail:** info@akkasgroup.com`,
};