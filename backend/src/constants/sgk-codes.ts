/**
 * E-Bildirge Hazırlama seçenekleri (DİA PER2300 ekranındaki listeler).
 *
 * Diziler sıralı tutulur: "12", "14447" gibi kodlar nesne anahtarı olsaydı
 * JavaScript onları sayı gibi öne alıp sırayı bozardı.
 *
 * DİA'da kesik görünen belge türü adları (23, 24, 39, 42, 43, 44, 49, 50)
 * SGK'nın belge türleri listesinden (EK-9) tamamlandı.
 *
 * Belge türü ve kanun no yalnız belgenin etiketidir; primler ve indirim
 * bordrodan gelir. Kokpit 5510 hazine indirimi dışında teşvik hesaplamaz.
 */

export type SgkOption = { code: string; name: string };

export const SGK_BELGE_TURLERI: SgkOption[] = [
  { code: "01", name: "Tüm Sigorta Kollarına Tabi Çalışanlar (Yabancı uyruklu sigortalılar dahil)" },
  { code: "02", name: "Sosyal Güvenlik Destek Primine Tabi Çalışanlar (Emekliler)" },
  { code: "04", name: "Yer Altında Sürekli Çalışanlar (Maden işyerleri)" },
  { code: "05", name: "Yer Altında Gruplu Çalışanlar (Maden işyerleri)" },
  { code: "06", name: "Yer Üstü Gruplu Çalışanlar (Maden işyerleri)" },
  { code: "07", name: "3308 Sayılı Kanunda Belirtilen Aday Çırak, Çırak ve Meslek Eğitimi Gören Öğrenciler" },
  { code: "12", name: "Geçici 20. Maddeye Tabi Olanlar" },
  { code: "13", name: "Tüm Sigorta Kollarına Tabi Olup İşsizlik Sigortası Primi Kesilmeyenler" },
  { code: "14", name: "Libya'da Çalışanlar" },
  { code: "19", name: "Ceza İnfaz Kurumları ile Tutukevleri Bünyesinde Çalıştırılan Hükümlü ve Tutuklular" },
  { code: "20", name: "İstisna Akdine İstinaden Almanya'ya Götürülen Türk İşçileri" },
  { code: "21", name: "Türk İşverenler Tarafından Sosyal Güvenlik Sözleşmesi Olmayan Ülkelerde Çalıştırılanlar" },
  { code: "22", name: "Meslek Liselerinde Okumakta İken veya Yükseköğrenim Sırasında Zorunlu Staja Tabi Tutulanlar" },
  { code: "23", name: "Harp Malulleri ile 3713 ve 2330 Sayılı Kanunlara Göre Vazife Malullüğü Aylığı Alanlardan Kısa Vadeli Sigorta Kollarına Tabi Olanlar" },
  { code: "24", name: "Harp Malulleri ile 3713 ve 2330 Sayılı Kanunlara Göre Vazife Malullüğü Aylığı Alanlardan Kısa ve Uzun Vadeli Sigorta Kollarına Tabi Olanlar" },
  { code: "25", name: "İş Kurumu Tarafından Düzenlenen Eğitimlere Katılan Kursiyerler" },
  { code: "28", name: "4046 Sayılı Kanunun 21 inci Maddesi Kapsamında Kısmi İstihdam" },
  { code: "29", name: "Tüm Sigorta Kollarına Tabi Çalışıp 60 Gün Fiili Hizmet Süresi Zammına Tabi Olanlar" },
  { code: "30", name: "İşsizlik Sigortası Hariç 60 Gün Fiili Hizmet Süresi Zammına Tabi Olanlar" },
  { code: "31", name: "Harp Malulleri ile 3713 ve 2330 Sayılı Kanun Kapsamında Aylık Alanlardan 60 Gün FHSZ'ye Tabi Olanlar" },
  { code: "32", name: "Tüm Sigorta Kollarına Tabi Çalışıp 90 Gün Fiili Hizmet Süresi Zammına Tabi Olanlar" },
  { code: "33", name: "İşsizlik Sigortası Hariç 90 Gün Fiili Hizmet Süresi Zammına Tabi Olanlar" },
  { code: "34", name: "Harp Malulleri ile 3713 ve 2330 Sayılı Kanun Kapsamında Aylık Alanlardan 90 Gün FHSZ'ye Tabi Olanlar" },
  { code: "35", name: "Tüm Sigorta Kollarına Tabi Çalışıp 180 Gün Fiili Hizmet Süresi Zammına Tabi Olanlar" },
  { code: "36", name: "İşsizlik Sigortası Hariç 180 Gün Fiili Hizmet Süresi Zammına Tabi Olanlar" },
  { code: "37", name: "Harp Malulleri ile 3713 ve 2330 Sayılı Kanun Kapsamında Aylık Alanlardan 180 Gün FHSZ'ye Tabi Olanlar" },
  { code: "39", name: "Birleşik Krallıkta İkamet Edenler ve İsviçre Vatandaşı Olanlardan Uzun Vadeli Sigorta Kolunun Uygulanmasını Talep Etmeyenler" },
  { code: "41", name: "Kamu İdarelerinde İş Akdi Askıda Olanlar" },
  { code: "42", name: "3308 Sayılı Kanunda Belirtilen Aday Çırak, Çırak ve İşletmelerde Mesleki Eğitim Gören Öğrencilerden Bakmakla Yükümlü Olunmayanlar" },
  { code: "43", name: "Meslek Liselerinde Okumakta İken veya Yüksek Öğrenimleri Sırasında Staja Tabi Tutulan Öğrenciler ile 2547 Sayılı Kanun Uyarınca Üniversitelerde Kısmi Zamanlı Çalıştırılan Öğrencilerden Bakmakla Yükümlü Olunmayanlar" },
  { code: "44", name: "Türkiye İş Kurumu Tarafından Düzenlenen Eğitimlere Katılan Kursiyerlerden Bakmakla Yükümlü Olunmayanlar" },
  { code: "48", name: "Emekli Yeraltında Çalışan" },
  { code: "49", name: "Mesleki ve Teknik Orta Öğretim Sırasında Tamamlayıcı Eğitim Ya Da Alan Eğitimi Gören Öğrencilerden Bakmakla Yükümlü Olunanlar" },
  { code: "50", name: "Mesleki ve Teknik Orta Öğretim Sırasında Tamamlayıcı Eğitim Ya Da Alan Eğitimi Gören Öğrencilerden Bakmakla Yükümlü Olunmayanlar" },
  { code: "51", name: "Güvenlik Korucuları EK-15" },
  { code: "56", name: "Geçici 20 İşsizlik Hariç" },
  { code: "57", name: "Geçici 20 İşsizlik Hariç Emekli" },
];

/** name ekranda olduğu gibi gösterilir (kod dahil) */
export const SGK_KANUNLAR: SgkOption[] = [
  { code: "00000", name: "Herhangi Bir Kanuna Tabii Değil" },
  { code: "05510", name: "05510 5510 Sayılı Kanun (hazine indirimi)" },
  { code: "05746", name: "05746 Arge ve Yenilik Faaliyetlerinin Desteklenmesi" },
  { code: "06111", name: "06111 İstihdam Teşvik İndirimi" },
  { code: "00687", name: "00687 Sayılı Kanun Teşviki" },
  { code: "01687", name: "01687 sayılı kanuna tabii" },
  { code: "05084", name: "05084 Hazine İndirimi %100" },
  { code: "85084", name: "85084 Hazine İndirimi %80" },
  { code: "04325", name: "04325 Olağanüstü hal kanununa tabii" },
  { code: "04369", name: "04369 Sendika indirimi kanununa tabii" },
  { code: "04382", name: "04382 Sakatlık indirimi kanununa tabii" },
  { code: "04747", name: "04747 Borç erteleme indirimi kanununa tabii" },
  { code: "4747S", name: "4747S Sendika Borç İndirimi Kanununa Tabii" },
  { code: "03218", name: "05510 (03218) Sayılı Serbest Bölgeler Kanunu" },
  ...[
    "04410", "05615", "85615", "04447", "14447", "84447", "64447", "44447", "24447",
    "05350", "85350", "14857", "54857", "05921", "06486", "46486", "56486", "66486",
    "06645", "25510", "16322", "17103", "27103", "37103", "07166", "26322", "07252",
  ].map((code) => ({ code, name: `${code} sayılı kanuna tabii` })),
  { code: "02828", name: "2828 sayılı SGK kanununa tabi" },
  { code: "27256", name: "27256 İlave İstihdam Desteği" },
  { code: "17256", name: "17256 İstihdama Dönüş Desteği" },
  { code: "07316", name: "07316 Faaliyetine Ara Verilen Sektörlere Yönelik Teşvik" },
  { code: "03294", name: "03294 Sosyal Yardımlaşma ve Dayanışmayı Teşvik Kanunu" },
  { code: "15510", name: "15510-SGDP-5510 Sayılı Kanun Geçici 95. Madde" },
  { code: "15510-05746", name: "15510 (05746-SGDP) Arge ve Yenilik Faaliyetlerinin Desteklenmesi" },
  { code: "15510-04691", name: "15510 (04691-SGDP) Arge ve Yenilik Faaliyetlerinin Desteklenmesi" },
  { code: "25225", name: "25225 Kültür Yatırımları Teşviki" },
  { code: "55225", name: "55225 Kültür Yatırımları Teşviki" },
];

export const SGK_SORTS = ["sicil", "name", "tc", "group", "start", "branch", "salary", "days", "gross", "net"] as const;
export type SgkSort = (typeof SGK_SORTS)[number];

export const isBelgeTuru = (code: string) => SGK_BELGE_TURLERI.some((o) => o.code === code);
export const isKanun = (code: string) => SGK_KANUNLAR.some((o) => o.code === code);
