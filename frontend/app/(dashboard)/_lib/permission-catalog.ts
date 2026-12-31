import type { UserRole } from "@/lib/auth-storage";

import {
  navigationItems,
  PERMISSION_GROUPS,
  type PagePermission,
  type PermissionGroup,
} from "./navigation";

export { PERMISSION_GROUPS, type PermissionGroup } from "./navigation";

export type PermissionInfo = {
  /** Ekranda görünen açıklama */
  label: string;
  group: PermissionGroup;
  /** Yetkilendirme ekranında etiketin altında görünen kısa açıklama */
  note?: string;
  /** Çalışanın kendi sayfası: Admin görmez, isterse kendine açar */
  personal?: boolean;
};

/**
 * Sayfası OLMAYAN izinler: sayfa içindeki butonlar gibi. Sayfa izinleri
 * buraya yazılmaz; navigation.ts'teki menü listesinden kendiliğinden gelir.
 */
const ACTION_PERMISSIONS = {
  "isg-firms:assign": {
    label: "İSG firmalarını uzmanlara ata",
    group: "İSG",
    note: "Firmayı uzmana atar, başka uzmana aktarır, atamayı kaldırır. Bu yoksa kişi yalnız kendi listesine firma ekleyip çıkarabilir. Firmalar sayfasını kendiliğinden açar.",
  },
  "kvk-calendar:view-all": {
    label: "Bütün KVK takvimlerini gör ve düzenle",
    group: "KVK",
    note: "Takvim sayfasında uzman seçer, takvimini görür ve düzenler, günleri uzmanlar arasında kopyalar ya da taşır. Uzmanların gönderdiği planlar bu izni alan kişilere bildirilir; Admin'e de gelsin istenirse bu izni taşıyan ikinci bir rol verilir. Uzmanlara verilmez: “Kendi KVK takvimini kullan” ile birlikte alan kişi yönetici sayılır ve uzman listesinde çıkmaz.",
  },
  "isg-tracking:manage": {
    label: "İSG Takip kayıtlarını yönet",
    group: "İSG Takip",
    note: "Eğitim, makine, bakım ve kalibrasyon kaydı ekler, düzenler, sertifika ve belge yükler, eğitim türlerini yönetir.",
  },
  "legal-cases:view": {
    label: "Hukuki Dosyalar: kendi dosyasını görüntüle",
    group: "Hukuk Takip",
    note: "Yalnızca avukatı olarak seçildiği hukuki dosyaları görür, değiştiremez.",
  },
  "legal-cases:manage": {
    label: "Hukuki Dosyalar: kendi dosyasını yönet",
    group: "Hukuk Takip",
    note: "Avukatı olduğu dosyaları görür ve düzenler; kendi adına yeni dosya ekler. Başkasının dosyasını görmez. Avukatlara bu verilir.",
  },
  "legal-cases:manage-all": {
    label: "Hukuki Dosyalar: herkesinkini gör ve yönet",
    group: "Hukuk Takip",
    note: "Bütün avukatların dosyalarını görür, ekler, düzenler, kaldırır; Excel'den yükler.",
  },
  "legal-debts:view": {
    label: "Alacak Takibi: görüntüle",
    group: "Hukuk Takip",
    note: "Alacak Takibi sekmesini açar: bütün borçlu müşterileri görür, Excel'e aktarır. Mahkeme davalarını görmez.",
  },
  "legal-debts:manage": {
    label: "Alacak Takibi: yönet",
    group: "Hukuk Takip",
    note: "Borçlu müşteri ekler, Excel'den yükler, aşamasını değiştirir; ödeme, not ve belge girer. Mahkeme davalarını görmez. Tahsilat ekibine bu verilir.",
  },
  "legal-private:view": {
    label: "Özel Dosyalar: kendi dosyasını görüntüle",
    group: "Hukuk Takip",
    note: "Müşterilerin özel dosyaları (miras davası gibi). Yalnızca avukatı olduğu özel dosyaları görür, değiştiremez.",
  },
  "legal-private:manage": {
    label: "Özel Dosyalar: kendi dosyasını yönet",
    group: "Hukuk Takip",
    note: "Avukatı olduğu özel dosyaları görür ve düzenler, yeni özel dosya ekler. Başkasının özel dosyasını görmez.",
  },
  "legal-private:manage-all": {
    label: "Özel Dosyalar: herkesinkini gör ve yönet",
    group: "Hukuk Takip",
    note: "Bütün özel dosyaları görür ve düzenler. Admin'e kendiliğinden verilmez; yalnızca bilmesi gereken kişiye verin.",
  },
  "legal-lawyers:view": {
    label: "Avukatlar: görüntüle",
    group: "Hukuk Takip",
    note: "Avukatlar sekmesini açar: avukatların iletişim bilgilerini, baktığı firmaları ve dosya sayılarını görür.",
  },
  "legal-lawyers:manage": {
    label: "Avukatlar: yönet",
    group: "Hukuk Takip",
    note: "Avukat ekler, listeden çıkarır, baktığı firmaları ve vekâletname bitişini düzenler.",
  },
  "chat:create-group": {
    label: "KİS'te grup kur",
    group: "Kokpit İletişim Sistemi (KİS)",
    note: "Bu yoksa kişi birebir yazışır ve eklendiği gruplarda konuşur, yeni grup kuramaz.",
  },
  "chat:broadcast": {
    label: "KİS'te toplu mesaj gönder",
    group: "Kokpit İletişim Sistemi (KİS)",
    note: "Bir mesajı birden çok kişiye, her birine kendi birebir sohbetinde ayrı ayrı gönderir.",
  },
  "report-calendar:view-all": {
    label: "Rapor takviminde herkesi görüntüle",
    group: "Günlük raporlar",
    note: "Bu yoksa takvimde yalnız yönettiği ekipler ve kendisine rapor gönderenler görünür.",
  },
  "pdks:view-all": {
    label: "Tüm Personel Takibi'nde herkesi görüntüle",
    group: "Çalışma Süresi Yönetim Sistemi",
    note: "Bu yoksa Tüm Personel Takibi'nde yalnız yönettiği ekipler görünür.",
  },
  "kpi:view-all": {
    label: "Tüm personelin performansını görüntüle",
    group: "KPI ve Performans",
    note: "Kurum genelindeki personel ve departman performans sonuçlarını görüntüler.",
  },
  "kpi:manage": {
    label: "KPI dönem, hedef ve ağırlıklarını yönet",
    group: "KPI ve Performans",
    note: "Değerlendirme dönemlerini oluşturur ve personel kriterlerini yönetir.",
  },
  "kpi:verify": {
    label: "Tarihsel yükümlülükleri doğrula",
    group: "KPI ve Performans",
    note: "Kurum genelindeki personel yükümlülüklerini doğrular. Kendi kayıtlarını doğrulayamaz.",
  },
  "kpi:finalize": {
    label: "Performans sonuçlarını kesinleştir",
    group: "KPI ve Performans",
    note: "Doğrulama kontrolleri tamamlanan performans sonuçlarını kesinleştirir.",
  },
  "kpi:adjust": {
    label: "Performans puanlarını düzelt",
    group: "KPI ve Performans",
    note: "Performans puanlarında gerekçeli ve kayıtlı düzeltme yapar.",
  },
  "kpi:lock": {
    label: "KPI değerlendirme dönemini kilitle",
    group: "KPI ve Performans",
    note: "Tamamlanan değerlendirme dönemlerinin değiştirilmesini engeller.",
  },
  "kpi:export": {
    label: "Performans raporlarını dışarı aktar",
    group: "KPI ve Performans",
    note: "Görüntüleme yetkisi bulunan performans sonuçlarını Excel veya PDF olarak aktarır.",
  },
  "receivables:send": {
    label: "Tahsilat: WhatsApp yazışmaları ve mesaj gönder",
    group: "Tahsilat",
    note: "Yalnız görebildiği firmalarda: WhatsApp sekmesi ve cevapları görür, şablon mesaj gönderir, Kokpit'ten cevap yazar, arama sonucu girer. Bu yetki yoksa WhatsApp sekmesi, cevaplar ve WhatsApp bildirimleri hiç görünmez",
  },
  "receivables:manage": {
    label: "Tahsilat: firma ayarı, hatırlatma ve kurallar",
    group: "Tahsilat",
    note: "Yalnız görebildiği firmalarda: mesaj gitmesin / sadece aransın ayarı, hatırlatma günü, aylık fatura tutarı. Genel mesaj kurallarını (5.000 TL, 3 ay…) değiştirmek için ayrıca \"Tahsilat yöneticisi (tüm firmalar ve genel ayarlar)\" de gerekir",
  },
  "receivables:import": {
    label: "Tahsilat: DİA Excel'i yükle",
    group: "Tahsilat",
    note: "Cari Borçlar'da DİA bakiye Excel'ini yükleme. Sayfayı açmak için \"Cari borçları görüntüle\" de verilmeli",
  },
  "receivables:contact-delete-approve": {
    label: "Tahsilat: firma kişisi silme onayı",
    group: "Tahsilat",
    note: "Cari Borçlar → İletişim'de firma kaydındaki bir kişi (DİA cari kartı, ziyaret, Check-Up) için açılan silme taleplerini onaylar ya da reddeder; talep açılınca telefon bildirimi ve e-posta gelir. Onaylanınca kişi firma kaydından, ziyaret / Check-Up / teklif önerilerinden de silinir",
  },
  "receivables:view-all": {
    label: "Tahsilat yöneticisi (tüm firmalar ve genel ayarlar)",
    group: "Tahsilat",
    note: "Cari Borçlar'da bütün firmaları görür, Tahsilat Takibi'ni kişilere atar, firmaları başka tahsilata taşır. Genel durum'daki WhatsApp gönderim kartını görür; \"Firma ayarı\" yetkisiyle birlikte genel mesaj kurallarını da değiştirir. Bu yetki yoksa kişi yalnız kendisine atanan firmaları görür",
  },

  "assets:edit": {
    label: "Zimmet bilgilerini düzenle",
    group: "Demirbaş Yönetimi",
    note: "Bilgisayar zimmeti ekleme, düzenleme ve zimmet tutanağı yükleme",
  },
  "people:manage": {
    label: "Kişi ekle, düzenle, pasife al",
    group: "Kişiler",
    note: "Kişiler listesindeki yönetim işlemleri",
  },

  "people:profile:view": {
    label: "Kişi kartını görüntüle",
    group: "Kişi Kartı",
    note: "Kişi kartındaki bilgileri görüntüleme yetkisi (İzinler sekmesi dahil)",
  },

  "people:profile:edit": {
    label: "Kişi kartını düzenle",
    group: "Kişi Kartı",
    note: "Kişi kartı, aile, iletişim ve evrak bilgilerini düzenleme; İzinler sekmesinde devreden izin bakiyesini girme",
  },

  "people:profile:sensitive": {
    label: "Hassas bilgileri görüntüle",
    group: "Kişi Kartı",
    note: "TC kimlik numarası, IBAN ve Gmail şifresi; izin Excel'indeki mazeret izni sütunları",
  },

  "people:profile:logs": {
    label: "Erişim kaydını görüntüle",
    group: "Kişi Kartı",
    note: "Kişi kartındaki hassas bilgileri kimin, ne zaman görüntülediği veya değiştirdiği",
  },

  "signatures:edit": {
    label: "Mail imzası bilgilerini düzenle",
    group: "Mail İmzası",
    note: "Mail İmzaları sayfasında unvanı ve şirket cep numarasını doldurur, listede olmayan unvanı ekler; kaydedilenler kişi kartına da yazılır. Sayfayı görmek için \"Tüm çalışanların mail imzalarını görüntüle\" izni de gerekir",
  },

  "people:password:reset": {
    label: "Kullanıcı şifresini sıfırla",
    group: "Kullanıcı İşlemleri",
    note: "Kullanıcıların giriş şifrelerini sıfırlama yetkisi",
  },

  "vehicle-records:manage": {
    label: "Araç kayıtlarını yönet",
    group: "Araç Yönetimi",
    note: "Poliçe, vergi, bakım, muayene, HGS, yakıt ve lastik kayıtları",
  },

  "checkup:delete": {
    label: "Check-Up formlarını sil",
    group: "Teşvik Check-Up",
    note: "Check-Up sayfasındaki silme işlemleri",
  },
  "checkup:report-upload": {
    label: "Analiz raporunu yükle",
    group: "Teşvik Check-Up",
    note: "Hazırlanan Word raporunu yükleme",
  },
  "checkup:approve": {
    label: "Firma analiz raporunu onayla",
    group: "Teşvik Check-Up",
    note: "Onaylanan Word raporu PDF'e çevrilir",
  },

  "checkup:report-export": {
    label: "Check-Up raporunu Excel'e aktar",
    group: "Teşvik Check-Up",
    note: "Check-Up Raporu sayfasındaki Excel'e aktar butonu (firma iletişim bilgileri dahil)",
  },

  // "leaves:approve" (Tüm izinleri gör) "Tüm İzinler" sayfasının izni:
  // navigation.ts'ten gelir, açıklaması PAGE_NOTES'ta.

  "leaves:final-approve": {
    label: "Yöneticisi olmayanların izinlerini onayla",
    group: "İzinler",
    note: "Ekip yöneticilerinin ve hiçbir ekipte olmayan kişilerin izin taleplerini onaylar ya da reddeder, PDKS uyuşmazlıklarını çözer. İzin Talepleri sayfası kendiliğinden açılır. Ekipte olanların taleplerini yöneticisi onaylar; kimse kendi talebini onaylayamaz",
  },

  "permissions:manage": {
    label: "Yetki ver: rol, izin ve ekipleri değiştir",
    group: "Yönetim",
    note: "Yetkilendirme'de rol oluşturur, rollerin ve kişilerin izinlerini, ekipleri değiştirir. Sayfayı kendiliğinden açar. Kendinde olan rollerin izinlerini de değiştirebilir. Kendine rol ya da kişiye özel izin veremez, Admin rolüne dokunamaz",
  },

  "requests:manage": {
    label: "Talepleri yönet",
    group: "Yazılım Talepleri",
    note: "Tüm talepleri görür; kişiye atar, durumunu ve aciliyetini değiştirir, iç not yazar, Excel'e aktarır. Kimseye gönderilmeyen talepler bu kişilere düşer ve e-postayla bildirilir",
  },

  "projects:create": {
    label: "Proje oluştur",
    group: "Proje Yönetimi",
    note: "Projeler sayfasındaki “Yeni proje” butonu. Projeyi açan kişi projenin yöneticisi olur",
  },
  "projects:admin": {
    label: "Tüm projeleri yönet",
    group: "Proje Yönetimi",
    note: "Üyesi olmasa da bütün projeleri görür ve her projede yönetici yetkisiyle çalışır (üyeler, ekipler, etiketler, arşiv)",
  },

  "tasks:view-team": {
    label: "Görevlerim: ekibinin görevleri",
    group: "Görev Yönetimi",
    note: "Görevlerim'de \"Tüm görevler\" sekmesi açılır ve yönettiği ekiplerin üyelerine atanmış bütün görevler listelenir (kimin atadığı fark etmez). Ekip yöneticisi bu görevleri zaten düzenleyebilir; ekip yöneticisi olmayan kişide sekme boş kalır",
  },

  "tasks:view-all": {
    label: "Görevlerim: tüm görevler",
    group: "Görev Yönetimi",
    note: "Görevlerim'de \"Tüm görevler\" sekmesinde ekip ayırmadan herkesin görevleri listelenir (kimin atadığı fark etmez). Görevleri açıp okur; düzenleme \"Bütün görevleri yönet\" iznindedir",
  },

  "task-reports:team": {
    label: "Görev Dashboard: ekibinin işleri",
    group: "Görev Yönetimi",
    note: "Görev Dashboard sayfasını açar. Ekip yöneticisi yönettiği ekiplerin panosunu görür ve kart sürükleyerek görev aktarır; yönetici olmayan kişi üyesi olduğu ekiplerin panosunu görür, görevleri açıp okur ama aktaramaz ve yorum yazamaz",
  },

  "task-reports:all": {
    label: "Görev Dashboard: tüm ekipler",
    group: "Görev Yönetimi",
    note: "Görev Dashboard sayfasını açar ve panoda bütün ekipleri ve kişileri görür; görev aktaramaz, düzenleyemez",
  },

  "tasks:manage-all": {
    label: "Bütün görevleri yönet",
    group: "Görev Yönetimi",
    note: "Ekip ayırmadan bütün çalışanlara görev atar; her görevi düzenler ve siler; Görev Dashboard'da herkesi görür ve kart aktarır. \"Görevlerim: tüm görevler\" ve \"Görev Dashboard: tüm ekipler\" izinlerini de kendiliğinden açar",
  },

  "offers:view-all": {
    label: "Tüm teklifleri görüntüle",
    group: "Müşteri ziyaretleri",
    note: "Herkesin hazırladığı teklifleri ve sözleşmeleri görür; olmayan kişi sadece kendi tekliflerini görür",
  },
  "offers:manage-areas": {
    label: "Teklif alanlarını ve şablonlarını yönet",
    group: "Müşteri ziyaretleri",
    note: "Teklif alanı ve teklif türü ekler, Word şablonlarını yükler, teklif numarası ayarlarını değiştirir",
  },
  "offers:deactivate": {
    label: "Teklifleri pasife al",
    group: "Müşteri ziyaretleri",
    note: "Gönderilmiş ve başkalarının hazırladığı teklifleri pasife alır ya da tekrar aktif yapar. Bu izin olmadan kişi sadece kendi hazırladığı, henüz gönderilmemiş teklifi pasife alabilir. Sözleşmesi yapılmış teklif pasife alınamaz",
  },

  "companies:suggest": {
    label: "Firma adı önerilerini görüntüle",
    group: "Genel",
    note: "Firma adı yazılan formlarda (müşteri ziyareti, Check-Up, teklif) cari listesi ve yetkililerin eklediği firmalar önerilir; firma seçilince adres, çalışan sayısı ve görüşülen kişiler doldurulur. Listede olmayan firmayı yazıp kaydederse firma listeye eklenir. Bu izni olmayan kişi sadece kendi önceki kayıtlarındaki firmaları görür ve firma ekleyemez. Ziyaret notları ve Check-Up cevapları gelmez. Ekip rolünden gelmez: kişiye ya da kişinin kendi rolüne verilmelidir. Teklif hazırlama izni tek başına firma listesini açmaz",
  },

  "payroll:report-alerts": {
    label: "SGK rapor bildirimlerini al",
    group: "Bordro",
    note: "SGK Vizite'den yeni istirahat raporu geldiğinde ve her sabah bildirim son günü yaklaşan ya da geçen rapor varsa telefon bildirimi alır. Sayfa açmaz; raporları görmek için Bordrolama izni de gerekir.",
  },
} satisfies Record<string, PermissionInfo>;

export type Permission = PagePermission | keyof typeof ACTION_PERMISSIONS;

/** Bir iznin menüde açtığı sayfalar (menü listesinden okunur) */
export function pagesForPermission(permission: Permission): string[] {
  return navigationItems
    .filter((item) => item.permission === permission)
    .map((item) => item.label);
}

/**
 * Sekmeleri ayrı izinlere bağlı sayfalar: sayfa izni ekranda görünmez, sekme
 * izinlerinden biri verilince kendiliğinden açılır.
 * Backend'deki karşılığı: effective-permissions.ts → IMPLIED_PERMISSIONS.
 */
export const PAGE_OPENED_BY: Partial<Record<Permission, readonly Permission[]>> = {
  "legal:view": [
    "legal-cases:view",
    "legal-cases:manage",
    "legal-cases:manage-all",
    "legal-debts:view",
    "legal-debts:manage",
    "legal-private:view",
    "legal-private:manage",
    "legal-private:manage-all",
    "legal-lawyers:view",
    "legal-lawyers:manage",
  ],
};

const EVERY_PERMISSION: Permission[] = [
  ...new Set<Permission>([
    ...navigationItems.map((item) => item.permission),
    ...(Object.keys(ACTION_PERMISSIONS) as (keyof typeof ACTION_PERMISSIONS)[]),
  ]),
];

/** Ekranda verilebilen izinler: önce menüdeki sayfalar (menü sırasıyla), sonra butonlar */
export const ALL_PERMISSIONS: Permission[] = EVERY_PERMISSION.filter((permission) => !(permission in PAGE_OPENED_BY));

/**
 * Sayfa izinleri için açıklama (etiket navigation.ts'teki permissionLabel'dan gelir).
 * Kural sayfadan anlaşılmıyorsa buraya bir cümle yaz; Yetkilendirme ekranında görünür.
 */
const PAGE_NOTES: Partial<Record<PagePermission, string>> = {
  "permissions:view":
    "Yetkilendirme sayfasını yalnız görür: kimde hangi rol ve izin var, ekipler. Hiçbir şeyi değiştiremez. Değiştirebilmesi için \"Yetki ver\" izni gerekir",
  "companies:import":
    "Muhasebeden gelen cari listesini (Excel) yükler. Önce ne olacağı gösterilir: yeni firmalar, mevcut firmaya eklenecek birimler (OSGB, PATENT…), kontrol edilmesi gerekenler. Onaylanınca yazılır. Hiçbir firma silinmez ya da pasife alınmaz",
  "work-reports:view":
    "Sayfayı açar; kişi yalnızca kendisine gönderilen raporları görür (herkesin raporunu sadece Admin görür). Ekip yöneticileri ve kendisine rapor gönderilmiş kişiler bu izin olmadan da sayfayı görür",
  "leaves:view": "Kendi izin bakiyesini ve geçmişini görür, izin talep eder, bekleyen talebini geri çeker",
  "leaves:approve":
    "Herkesin izinlerini görür ve Excel'e aktarır; onaylanan izinler zilinde bilgi olarak görünür. İzin onaylamaz (onay ekip yöneticisinde, yöneticisi olmayanlarınki \"Yöneticisi olmayanların izinlerini onayla\" yetkisinde)",
  "requests:view":
    "Talep açar; kendi açtığı ve kendisine atanan talepleri görür. Tüm talepleri yönetmek için \"Talepleri yönet\" de verilmeli",
  "projects:report":
    "Proje Raporu sayfasını açar: bütün projelerde kişilerin açık, geciken ve tamamlanan iş paketleri, aylık iş paketi takvimi ve proje durumları. Bütün projeleri salt okunur görür; iş paketlerine girebilmesi için ayrıca Proje Yönetimi izni gerekir",
  "projects:view":
    "Projeler ve İş Paketlerim sayfalarını açar; yalnızca üyesi olduğu (tek tek ya da ekibi üzerinden eklendiği) projeleri görür. Proje içinde yönetici mi üye mi olacağı projenin Üyeler bölümünden seçilir",
  "tasks:view":
    "Kendisine atanan görevleri görür, durumunu değiştirir, yorum ve dosya ekler. Ekip yöneticisiyse buradan kendi ekibinin üyelerine görev de atar",
  "task-reports:view":
    "Görev Dashboard sayfasını açar ve panoda yalnız kendi işlerini (kendi sütununu) görür. Ekibinin işleri için \"Görev Dashboard: ekibinin işleri\", herkes için \"Görev Dashboard: tüm ekipler\" verilir; bunlar sayfayı kendiliğinden de açar",
  "my-vehicle-requests:view":
    "Araç talebi açar, talebinin sonucunu görür ve bekleyen talebini geri çeker",
  "leave-requests:view":
    "Yöneticisi olduğu ekiplerin üyelerinin taleplerini onaylar, PDKS uyuşmazlığını çözer, Excel'e aktarır. Kimin yöneticisi olduğu Ekipler'den gelir; kendi talebini onaylayamaz",
};

function pageInfo(permission: PagePermission): PermissionInfo {
  // Aynı izin birden fazla sayfada olabilir (ör. aynı modülün iki ekranı);
  // açıklama ve başlık ilk sayfadan alınır.
  const items = navigationItems.filter((item) => item.permission === permission);
  const first = items[0];

  const note = PAGE_NOTES[permission];

  return {
    label: first.permissionLabel,
    group: first.permissionGroup,
    personal: items.some((item) => "personal" in item && item.personal === true),
    ...(note ? { note } : {}),
  };
}

/** Her iznin ekranda görünen bilgisi */
export const PERMISSION_CATALOG = Object.fromEntries(
  EVERY_PERMISSION.map((permission) => [
    permission,
    permission in ACTION_PERMISSIONS
      ? ACTION_PERMISSIONS[permission as keyof typeof ACTION_PERMISSIONS]
      : pageInfo(permission as PagePermission),
  ]),
) as Record<Permission, PermissionInfo>;

/**
 * Çalışanın kendi sayfaları (menüde personal: true). Admin bunları görmez;
 * Yetkilendirme → Roller → Admin'den kendine açabilir.
 */
export const EMPLOYEE_ONLY_PERMISSIONS: readonly Permission[] = ALL_PERMISSIONS.filter(
  (permission) => PERMISSION_CATALOG[permission].personal === true,
);

/**
 * Kapatılamayan izinler. Admin kendi Yetkilendirme erişimini kapatırsa
 * kimse izinleri geri açamaz.
 */
export function isLockedPermission(
  role: UserRole,
  permission: Permission,
): boolean {
  return role === "ADMIN" && permission === "permissions:manage";
}

export type CatalogGroup = {
  title: PermissionGroup;
  permissions: Permission[];
};

/**
 * Grubun içindeki sıra (yazılmayan gruplarda: önce sayfalar menü sırasıyla,
 * sonra butonlar). Listede olmayan izin grubun sonuna eklenir.
 */
const GROUP_ORDER: Partial<Record<PermissionGroup, readonly Permission[]>> = {
  Yönetim: ["permissions:view", "permissions:manage"],
  "Görev Yönetimi": [
    "tasks:view",
    "tasks:view-team",
    "tasks:view-all",
    "task-reports:view",
    "task-reports:team",
    "task-reports:all",
    "tasks:manage-all",
  ],
};

/** İzinleri ekrandaki gruplara ayırır */
export function groupedPermissions(): CatalogGroup[] {
  return PERMISSION_GROUPS.map((title) => {
    const permissions = ALL_PERMISSIONS.filter((permission) => PERMISSION_CATALOG[permission].group === title);
    const order = GROUP_ORDER[title];
    if (order) {
      const rank = (permission: Permission) => {
        const index = order.indexOf(permission);
        return index === -1 ? order.length : index;
      };
      permissions.sort((a, b) => rank(a) - rank(b));
    }
    return { title, permissions };
  }).filter((group) => group.permissions.length > 0);
}

/**
 * Başka bir izinle kendiliğinden açılan izinler (Yetkilendirme'de soluk
 * işaretli görünür). Backend'deki karşılığı: effective-permissions.ts →
 * IMPLIED_PERMISSIONS.
 */
export const IMPLIED_BY: Partial<Record<Permission, readonly Permission[]>> = {
  "tasks:view": ["tasks:view-team", "tasks:view-all", "tasks:manage-all"],
  "tasks:view-all": ["tasks:manage-all"],
  "task-reports:view": ["task-reports:team", "task-reports:all", "tasks:manage-all"],
  "task-reports:all": ["tasks:manage-all"],
  "permissions:view": ["permissions:manage"],
};

/** Bu izin, verilmiş başka bir izinden kendiliğinden açılıyor mu (hangisinden) */
export function impliedFrom(granted: readonly string[], permission: Permission): Permission | null {
  return IMPLIED_BY[permission]?.find((source) => granted.includes(source)) ?? null;
}

/** Yeni eklenen izinler: Yetkilendirme'de "YENİ" işaretiyle görünür */
export const NEW_PERMISSIONS: readonly Permission[] = ["permissions:view", "tasks:view-team", "tasks:view-all", "task-reports:all"];
