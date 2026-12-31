import {
  BriefcaseBusiness,
  MapPin,
  SlidersHorizontal,
  CalendarCheck,
  CalendarPlus,
  CalendarClock,
  CalendarDays,
  Car,
  CarFront,
  ClipboardCheck,
  ClipboardList,
  FileCheck,
  FileSignature,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  LibraryBig,
  MessageCircle,
  HandCoins,
  Handshake,
  House,
  Inbox,
  ListChecks,
  NotebookPen,
  ShieldCheck,
  Signature,
  SquareUserRound,
  Timer,
  AlarmClock,
  PhoneIncoming,
  PhoneCall,
  Users,
  UserRound,
  UsersRound,
  Laptop,
  MessageSquareText,
  Package,
  DoorOpen,
  UserCheck,
  UserCog,
  Settings2,
  FolderKanban,
  ListTodo,
  ChartGantt,
  Wallet,
  PackageOpen,
  PackageCheck,
  ConciergeBell,
  ClipboardPen,
  ChartColumnBig,
  type LucideIcon,
  Gauge,
  Calculator,
  Landmark,
  Gavel,
  Stethoscope,
  FileUp,
  LayoutGrid,
  IdCard,
  HardHat,
  Building2,
  ShieldPlus,
  Scale,
} from "lucide-react";

/**
 * Yetkilendirme ekranındaki izin grupları, ekranda bu sırayla görünür.
 * (permission-catalog.ts de bunu kullanır.)
 */
export const PERMISSION_GROUPS = [
  "Genel",
  "Kokpit İletişim Sistemi (KİS)",
  "Kişiler",
  "Kişi Kartı",
  "Kullanıcı İşlemleri",
  "Mail İmzası",
  "Demirbaş Yönetimi",
  "Araç Yönetimi",
  "Günlük raporlar",
  "İzinler",
  "Yazılım Talepleri",
  "Proje Yönetimi",
  "Görev Yönetimi",
  "Teşvik Check-Up",
  "Müşteri ziyaretleri",
  "İSG",
  "İSG Takip",
  "KVK",
  "Hukuk Takip",
  "Çalışma Süresi Yönetim Sistemi",
  "Ziyaretçi Takip",
  "İletişim Merkezi",
  "Tahsilat",
  "Kargo ve Evrak Takip",
  "Bilgi Merkezi",
  "KPI ve Performans",
  "Bordro",
  "Yönetim",
] as const;

export type PermissionGroup = (typeof PERMISSION_GROUPS)[number];

/**
 * Menüdeki açılır/kapanır başlıklı gruplar. Bir gruba madde eklemek için
 * maddeye `group: "..."` yaz; aynı gruptaki maddeler listede art arda durmalı.
 * Gruplar ilk açılışta kapalı gelir (içindeki bir sayfadaysan açık gelir).
 * `tabs: true`: grup menüde tek satırdır; sayfaları sayfanın üstünde sekme olur
 * (_components/section-tabs.tsx). Adresler ve izinler ayrı kalır.
 * `tabs: "own"`: menüde yine tek satır, ama sekmeleri sayfaların kendisi çizer
 * (Bordro: screens/payroll/payroll-shared.tsx → PayrollTabs).
 */
export const NAVIGATION_GROUPS = {
  // Başlığı menüde görünmez (untitledGroups); sayfaları doğrudan İK'nın altında durur.
  people: { title: "Kişiler", icon: Users, parent: "hr" },
  assets: { title: "Demirbaş Yönetimi", icon: Package },
  vehicles: { title: "Araç Yönetimi", icon: CarFront },
  reports: { title: "Günlük Raporlar", icon: FileText },
  leaves: { title: "İzinler", icon: CalendarCheck, parent: "hr", tabs: true },
  checkup: { title: "Teşvik Check-Up", icon: ClipboardCheck, parent: "akkas" },
  visits: { title: "Satış", icon: Handshake, parent: "akkas" },
  isg: { title: "Akkaş İSG", icon: HardHat, parent: "akkas" },
  kvk: { title: "Akkaş KVK", icon: ShieldCheck, parent: "akkas" },
  pdks: { title: "ÇSYS", icon: Timer },
  signatures: { title: "Mail İmzası", icon: Signature, parent: "hr", tabs: true },
  visitors: { title: "Ziyaretçi Takip", icon: DoorOpen, parent: "reception" },
  calls: { title: "İletişim Merkezi", icon: PhoneIncoming, parent: "reception" },
  shipments: { title: "Kargo ve Evrak Takip", icon: PackageOpen, parent: "reception" },
  collections: { title: "Tahsilat Yönetimi", icon: HandCoins, parent: "akkas" },
  payroll: { title: "Bordro", icon: Calculator, parent: "hr", tabs: "own" },
  account: { title: "Hesap Yönetimi", icon: UserCog },
  trainings: { title: "Bilgi Merkezi", icon: GraduationCap },
  performance: { title: "KPI ve Performans", icon: Gauge, parent: "hr" },
  projects: { title: "Proje Yönetimi", icon: FolderKanban },
  workTasks: { title: "Görev Yönetimi", icon: ClipboardPen },
} as const satisfies Record<
  string,
  { title: string; icon: LucideIcon; parent?: NavigationParent; tabs?: true | "own" }
>;

export type NavigationGroup = keyof typeof NAVIGATION_GROUPS;

/**
 * Bir grubun içinden yalnızca bazı sayfaları tek satırda toplar: maddelere
 * `tabSet: "..."` yaz; menüde tek satır, sayfanın üstünde sekme olurlar
 * (_components/section-tabs.tsx). Aynı kümenin maddeleri art arda durmalı.
 */
export const NAVIGATION_TAB_SETS = {
  vehicleRecords: { title: "Araç Kayıtları", icon: CalendarClock },
} as const satisfies Record<string, { title: string; icon: LucideIcon }>;

export type NavigationTabSet = keyof typeof NAVIGATION_TAB_SETS;

/**
 * Birden fazla grubu kapsayan üst başlıklar. Bir grubu üst başlığın altına
 * almak için NAVIGATION_GROUPS'ta gruba `parent: "..."` yaz; o gruplar
 * menüde art arda durmalı.
 */
export const NAVIGATION_PARENTS = {
  hr: { title: "İK - İnsan ve Kültür", icon: Users },
  akkas: { title: "Akkaş Özel", icon: BriefcaseBusiness },
  reception: { title: "Resepsiyon Hizmetleri", icon: ConciergeBell },
} as const satisfies Record<string, { title: string; icon: LucideIcon }>;

export type NavigationParent = keyof typeof NAVIGATION_PARENTS;

export const navigationItems = [
  {
    label: "Ana sayfa",
    href: "/anasayfa",
    icon: House,
    permission: "home:view",
    permissionLabel: "Ana sayfayı görüntüle",
    permissionGroup: "Genel",
  },

  /* ---------- KİS – Kokpit İletişim Sistemi (Duyurular'ın yerine) ---------- */
  {
    // Yetkilendirme'de "KİS'i görüntüle" işaretli olanlar görür ve yazışır.
    // Birebir ve grup mesajlaşma; okunmamış mesaj sayısı menüde rozet olarak görünür.
    label: "KİS",
    href: "/kis",
    icon: MessageCircle,
    permission: "chat:use",
    permissionLabel: "KİS'i görüntüle",
    permissionGroup: "Kokpit İletişim Sistemi (KİS)",
    newUntil: "2027-02-28",
  },

  /* ---------- ÇSYS ---------- */
  {
    label: "Mesai Takibim",
    href: "/csys/mesai-takibim",
    icon: Timer,
    permission: "pdks:manage",
    permissionLabel: "Kendi mesai ve mola kayıtlarını yönet",
    permissionGroup: "Çalışma Süresi Yönetim Sistemi",
    personal: true,
    group: "pdks",
  },
  {
    // Ekip yöneticisine otomatik açılır ve yalnız kendi ekibini görür;
    // herkesi görmek için "pdks:view-all" gerekir (Admin'de açık).
    // Giriş-çıkış hareketleri (eski Aktivite Takibi) bu tablonun son sütununda.
    label: "Tüm Personel Takibi",
    href: "/csys/personel-takibi",
    icon: Timer,
    permission: "pdks:admin",
    permissionLabel: "Tüm personellerin mesai ve mola kayıtlarını görüntüle",
    permissionGroup: "Çalışma Süresi Yönetim Sistemi",
    group: "pdks",
  },
  {
    // Rapor Takvimi gibi: kişi × gün; günlük hedef tamamlandı / tamamlanmadı.
    // Tüm Personel Takibi ile aynı kapsam (yönetici kendi ekibini görür).
    label: "Mesai Takvimi",
    href: "/csys/mesai-takvimi",
    icon: CalendarCheck,
    permission: "pdks:admin",
    permissionLabel: "Tüm personellerin mesai ve mola kayıtlarını görüntüle",
    permissionGroup: "Çalışma Süresi Yönetim Sistemi",
    group: "pdks",
  },
  {
    // Haftada 3'ten fazla geç kalan personel uyarıları. Kimin göreceği ve
    // uyarıyı kimin alacağı Yetkilendirme ekranından seçilir (rol ya da kişiye özel).
    label: "Geç Kalma Uyarıları",
    href: "/csys/gec-kalma-uyarilari",
    icon: AlarmClock,
    permission: "pdks:late-alerts",
    permissionLabel: "Geç kalma uyarılarını görüntüle ve uyarı al",
    permissionGroup: "Çalışma Süresi Yönetim Sistemi",
    group: "pdks",
  },
  {
    // Ayda 1-2 cumartesi gibi özel çalışma günleri: tüm şirket ya da seçilen
    // ekipler için o günün saati ve molası. Ekiplere uygulama bildirimi gider.
    label: "Özel Çalışma Günleri",
    href: "/csys/ozel-calisma-gunleri",
    icon: CalendarPlus,
    permission: "pdks:special-days",
    permissionLabel: "Özel çalışma günlerini (cumartesi mesaisi) yönet",
    permissionGroup: "Çalışma Süresi Yönetim Sistemi",
    group: "pdks",
  },
  {
    label: "Uzaktan Çalışma Takibi",
    href: "/csys/mesai-takip-raporu",
    icon: Timer,
    permission: "pdks:admin",
    permissionLabel: "Tüm personellerin mesai ve mola kayıtlarını görüntüle",
    permissionGroup: "Çalışma Süresi Yönetim Sistemi",
    group: "pdks",
  },

  /* ==========================================================
     İK - İnsan ve Kültür (üst başlık: NAVIGATION_PARENTS.hr)
     Kişiler, Mail İmzası, İzinler, KPI ve Performans, Bordro
     Bu beş grup art arda durmalı; araya başka grup girerse üst başlık bölünür.
     ========================================================== */

  /* ---------- Kişiler ---------- */
  {
    label: "Tüm Kişiler",
    href: "/kisiler",
    icon: Users,
    permission: "people:view",
    permissionLabel: "Kişi listesini görüntüle",
    permissionGroup: "Kişiler",
    group: "people",
  },
  {
    // Ekip yöneticisine kendiliğinden açılır (backend: utils/effective-permissions.ts).
    // Ekibinin bugünkü mesai durumu ve çalışma modeli. Yönetici yalnız kendi
    // ekiplerini, Admin bütün ekipleri ve "Ekipsiz"i görür.
    label: "Ekibim",
    href: "/ekibim",
    icon: UsersRound,
    permission: "my-teams:view",
    permissionLabel: "Ekibim (ekip yöneticisine kendiliğinden açılır)",
    permissionGroup: "Kişiler",
    group: "people",
    newUntil: "2026-12-31",
  },

  /* ---------- Mail İmzası ---------- */
  {
    // Kendi izni var: Yetkilendirme'den açılır
    label: "Mail İmzam",
    href: "/mail-imzam",
    icon: Signature,
    permission: "my-signature:view",
    permissionLabel: "Kendi mail imzasını görüntüle (Mail İmzam)",
    permissionGroup: "Mail İmzası",
    personal: true,
    group: "signatures",
  },
  {
    // Herkesin imzası, kişi kartlarından otomatik. Yalnızca izin verilenler görür.
    label: "Mail İmzaları",
    href: "/mail-imzalari",
    icon: SquareUserRound,
    permission: "signatures:view-all",
    permissionLabel: "Tüm çalışanların mail imzalarını görüntüle",
    permissionGroup: "Mail İmzası",
    group: "signatures",
  },

  /* ---------- İzinler ---------- */
  {
    label: "İzinlerim",
    href: "/izinler",
    icon: CalendarCheck,
    permission: "leaves:view",
    permissionLabel: "İzinlerim (izin talep et)",
    permissionGroup: "İzinler",
    group: "leaves",
  },
  {
    label: "İzin Talepleri",
    href: "/izin-talepleri",
    icon: ListChecks,
    permission: "leave-requests:view",
    permissionLabel: "İzin talepleri (ekibin izinlerini onayla)",
    permissionGroup: "İzinler",
    group: "leaves",
  },
  {
    // Yalnızca İK: "Tüm izinleri gör (İK)" yetkisiyle açılır, ayrı yetki kutusu yok.
    // Onay vermez; onaylanan izinler bilgi olarak zile düşer.
    label: "Tüm İzinler",
    href: "/tum-izinler",
    icon: CalendarDays,
    permission: "leaves:approve",
    permissionLabel: "Tüm izinleri gör (İK)",
    permissionGroup: "İzinler",
    group: "leaves",
  },

  /* ---------- Performans ---------- */
  {
    // Yetkilendirme'den verilir (otomatik açık değil). İzni olan kişi KPI
    // sistemine dahil olur: karnesi çıkar, form doldurur, departman puanlar.
    // Kurallar: backend/src/services/performance.service.ts
    label: "Performansım",
    href: "/performansim",
    icon: Gauge,
    permission: "my-performance:view",
    permissionLabel: "Kendi performansını görüntüle ve değerlendirmeleri doldur",
    permissionGroup: "KPI ve Performans",
    personal: true,
    group: "performance",
  },
  {
    // Yönetici ve İK: ekip karneleri, aylık değerlendirme, departman sonuçları.
    // Ekip yöneticisi kendi ekibini, "kpi:view-all" olan herkesi görür.
    label: "Performans Yönetimi",
    href: "/kpi-performans",
    icon: ClipboardList,
    permission: "kpi:view",
    permissionLabel: "Performans Yönetimi ekranını görüntüle (yönetici / İK)",
    permissionGroup: "KPI ve Performans",
    group: "performance",
  },

  /* ---------- Bordro ---------- */
  {
    // Bordrolama ana sayfası: dönem seçimi, durum, adımlar. Bordro sayfalarının
    // hepsi aynı izinle açılır ("payroll:manage"). Kurallar:
    // backend/src/services/payroll/payroll.service.ts
    label: "Bordrolama İşlemleri",
    href: "/bordrolama",
    icon: LayoutGrid,
    permission: "payroll:manage",
    permissionLabel: "Bordrolama (ücret kartı, puantaj, ek ödeme, bordro)",
    permissionGroup: "Bordro",
    group: "payroll",
    newUntil: "2027-02-28",
  },
  {
    label: "Personel Puantaj Listesi",
    href: "/bordrolama/puantaj",
    icon: CalendarDays,
    permission: "payroll:manage",
    permissionLabel: "Bordrolama (ücret kartı, puantaj, ek ödeme, bordro)",
    permissionGroup: "Bordro",
    group: "payroll",
  },
  {
    label: "Toplu Puantaj Hazırlama",
    href: "/bordrolama/toplu-puantaj",
    icon: CalendarDays,
    permission: "payroll:manage",
    permissionLabel: "Bordrolama (ücret kartı, puantaj, ek ödeme, bordro)",
    permissionGroup: "Bordro",
    group: "payroll",
  },
  {
    label: "Banka Maaş Ödeme Listesi",
    href: "/bordrolama/banka-maas",
    icon: Landmark,
    permission: "payroll:manage",
    permissionLabel: "Bordrolama (ücret kartı, puantaj, ek ödeme, bordro)",
    permissionGroup: "Bordro",
    group: "payroll",
  },
  {
    label: "Ek Ödeme ve Kesinti Fişleri",
    href: "/bordrolama/ek-odeme",
    icon: HandCoins,
    permission: "payroll:manage",
    permissionLabel: "Bordrolama (ücret kartı, puantaj, ek ödeme, bordro)",
    permissionGroup: "Bordro",
    group: "payroll",
  },
  {
    // Kıdem, İhbar Tazminatı Fişleri (DİA PER1030). Kurallar:
    // backend/src/services/payroll/payroll-severance.service.ts
    label: "Kıdem-İhbar Listesi",
    href: "/bordrolama/kidem-ihbar",
    icon: HandCoins,
    permission: "payroll:manage",
    permissionLabel: "Bordrolama (ücret kartı, puantaj, ek ödeme, bordro)",
    permissionGroup: "Bordro",
    group: "payroll",
  },
  {
    label: "Personel İcra/Nafaka Takibi",
    href: "/bordrolama/icra-nafaka",
    icon: Gavel,
    permission: "payroll:manage",
    permissionLabel: "Bordrolama (ücret kartı, puantaj, ek ödeme, bordro)",
    permissionGroup: "Bordro",
    group: "payroll",
  },
  {
    label: "E-Bildirge Hazırlama",
    href: "/bordrolama/e-bildirge",
    icon: FileUp,
    permission: "payroll:manage",
    permissionLabel: "Bordrolama (ücret kartı, puantaj, ek ödeme, bordro)",
    permissionGroup: "Bordro",
    group: "payroll",
  },
  {
    label: "Personel Rapor Sorgulama",
    href: "/bordrolama/rapor-sorgulama",
    icon: Stethoscope,
    permission: "payroll:manage",
    permissionLabel: "Bordrolama (ücret kartı, puantaj, ek ödeme, bordro)",
    permissionGroup: "Bordro",
    group: "payroll",
  },
  {
    label: "Ücret Kartları",
    href: "/bordrolama/ucret-kartlari",
    icon: IdCard,
    permission: "payroll:manage",
    permissionLabel: "Bordrolama (ücret kartı, puantaj, ek ödeme, bordro)",
    permissionGroup: "Bordro",
    group: "payroll",
  },
  {
    // Personel Parametreleri (DİA PER3000/PER3001): bordronun yasal rakamları, firma/şube/departman
    // bazında yıl yıl. Kurallar: backend/src/services/payroll/payroll-parameters.service.ts
    label: "Personel Parametreleri",
    href: "/bordrolama/parametreler",
    icon: SlidersHorizontal,
    permission: "payroll:manage",
    permissionLabel: "Bordrolama (ücret kartı, puantaj, ek ödeme, bordro)",
    permissionGroup: "Bordro",
    group: "payroll",
  },

  /* ---------- Araç Yönetimi ---------- */
  {
    label: "Araçlar",
    href: "/araclar",
    icon: Car,
    permission: "vehicles:manage",
    permissionLabel: "Araçları yönet",
    permissionGroup: "Araç Yönetimi",
    group: "vehicles",
  },
  {
    // Bütün araçların geciken ve yaklaşan kayıtları. Periyodikler ile aynı ekran
    // ve aynı izin; menüde "Araç Kayıtları" adıyla tek satırdır.
    label: "Yaklaşanlar",
    href: "/arac-yaklasanlar",
    icon: CalendarClock,
    permission: "vehicle-records:view",
    permissionLabel: "Araç kayıtlarını görüntüle",
    permissionGroup: "Araç Yönetimi",
    group: "vehicles",
    tabSet: "vehicleRecords",
  },
  {
    // Seçili aracın bütün kayıtları; ?arac=ID ile o araç açılır
    label: "Periyodikler",
    href: "/arac-kayitlari-onizleme",
    icon: Car,
    permission: "vehicle-records:view",
    permissionLabel: "Araç kayıtlarını görüntüle",
    permissionGroup: "Araç Yönetimi",
    group: "vehicles",
    tabSet: "vehicleRecords",
  },
  {
    label: "Araç Atama",
    href: "/atamalar",
    icon: CalendarClock,
    permission: "assignments:manage",
    permissionLabel: "Araç atamalarını yönet",
    permissionGroup: "Araç Yönetimi",
    group: "vehicles",
  },
  {
    // Çalışanların araç talepleri düşer; buradan araç atanır ya da reddedilir.
    // Atama yapabilmek için "assignments:manage" izni de gerekir.
    label: "Gelen Araç Talepleri",
    href: "/arac-talepleri",
    icon: Inbox,
    permission: "vehicle-requests:manage",
    permissionLabel: "Gelen araç taleplerini gör, ata ya da reddet",
    permissionGroup: "Araç Yönetimi",
    group: "vehicles",
  },
  {
    // Kendi izni var: Yetkilendirme'den açılır. Gelen talepleri yönetmek
    // ayrı izin: "vehicle-requests:manage"
    label: "Araç Taleplerim",
    href: "/arac-taleplerim",
    icon: CarFront,
    permission: "my-vehicle-requests:view",
    permissionLabel: "Araç talep et (Araç Taleplerim)",
    permissionGroup: "Araç Yönetimi",
    personal: true,
    group: "vehicles",
  },
  {
    label: "Günlük görünüm",
    href: "/admin",
    icon: CalendarDays,
    permission: "daily-overview:view",
    permissionLabel: "Günün araç görünümü",
    permissionGroup: "Araç Yönetimi",
    group: "vehicles",
  },
  {
    // Günlük ve haftalık rapor tek ekranda; eski adresler buraya yönlenir
    label: "Araç raporu",
    href: "/car-reports",
    icon: ClipboardList,
    permission: "reports:view",
    permissionLabel: "Araç raporlarını görüntüle",
    permissionGroup: "Araç Yönetimi",
    group: "vehicles",
  },
  {
    // Eski adı "Günlük kayıtlarım"; adres aynı kaldı (/panel)
    label: "Günlük Araç Planı",
    href: "/panel",
    icon: NotebookPen,
    permission: "my-entries:manage",
    permissionLabel: "Kendi günlük kayıtlarını gir",
    permissionGroup: "Araç Yönetimi",
    personal: true,
    group: "vehicles",
  },

  /* ---------- Proje Yönetimi ---------- */
  {
    // Üyesi olduğu projeleri görür. Proje açmak ("projects:create") ve bütün
    // projeleri yönetmek ("projects:admin") ayrı izin: permission-catalog.ts
    label: "Projeler",
    href: "/projeler",
    icon: FolderKanban,
    permission: "projects:view",
    permissionLabel: "Proje Yönetimi (üyesi olduğu projeler)",
    permissionGroup: "Proje Yönetimi",
    group: "projects",
  },
  {
    // Bütün projelerde kişiye atanmış iş paketleri; Projeler ile aynı izin.
    // Adres eski adından ("Görevlerim") kaldı.
    label: "İş Paketlerim",
    href: "/gorevlerim",
    icon: ListTodo,
    permission: "projects:view",
    permissionLabel: "Proje Yönetimi (üyesi olduğu projeler)",
    permissionGroup: "Proje Yönetimi",
    group: "projects",
  },
  {
    // Bütün projelerde kişilerin görev durumu ve görev takvimi. İzni olan
    // bütün projeleri salt okunur görür (görevlere girebilmesi için ayrıca
    // "Proje Yönetimi" izni de gerekir).
    label: "Proje Raporu",
    href: "/proje-raporu",
    icon: ChartGantt,
    permission: "projects:report",
    permissionLabel: "Proje raporu (bütün projeler, salt okunur)",
    permissionGroup: "Proje Yönetimi",
    group: "projects",
  },

  /* ---------- Görev Yönetimi ---------- */
  {
    // Kendisine atanan görevler. Yalnızca Yetkilendirme'den verilir. Bu izni
    // olan ekip yöneticisi buradan kendi ekibinin üyelerine görev atar.
    // Herkese atamak: "tasks:manage-all" (permission-catalog.ts)
    label: "Görevlerim",
    href: "/gorev-yonetimi/gorevlerim",
    icon: ListTodo,
    permission: "tasks:view",
    permissionLabel: "Görevlerim (kendisine atanan görevler)",
    permissionGroup: "Görev Yönetimi",
    group: "workTasks",
  },
  {
    // Kimin üstünde ne iş var. Yalnızca Yetkilendirme'den verilir. Ekip
    // yöneticisi yalnız kendi ekiplerini görür; bütün ekipler için "tasks:manage-all" gerekir.
    label: "Görev Dashboard",
    href: "/gorev-yonetimi/gorev-raporlari",
    icon: ChartColumnBig,
    permission: "task-reports:view",
    permissionLabel: "Görev Dashboard: kendi işleri",
    permissionGroup: "Görev Yönetimi",
    group: "workTasks",
  },

  /* ---------- Günlük Raporlar ---------- */
  {
    label: "Günlük Raporum",
    href: "/my-report",
    icon: FileText,
    permission: "my-report:write",
    permissionLabel: "Günlük rapor yaz",
    permissionGroup: "Günlük raporlar",
    personal: true,
    group: "reports",
  },
  {
    label: "Günlük Çalışma Raporları",
    href: "/reports",
    icon: Inbox,
    permission: "work-reports:view",
    permissionLabel: "Çalışanların raporlarını oku",
    permissionGroup: "Günlük raporlar",
    group: "reports",
  },
  {
    // Kişiler × günler: kim hangi gün rapor gönderdi. Ayrı yetki; Admin'de
    // açık, başkasına Yetkilendirme'den verilir. Yönetici kendi ekiplerini
    // görür; herkesi görmek için ayrıca "report-calendar:view-all" gerekir.
    // Rapor içeriği yine yalnız alıcıya / Admin'e açılır.
    label: "Rapor Takvimi",
    href: "/rapor-takvimi",
    icon: CalendarDays,
    permission: "report-calendar:view",
    permissionLabel: "Rapor takvimini görüntüle (ekibinin hangi gün rapor gönderdiği)",
    permissionGroup: "Günlük raporlar",
    group: "reports",
  },

  /* ==========================================================
     Akkaş Özel (üst başlık: NAVIGATION_PARENTS.akkas)
     Satış, Akkaş İSG, Akkaş KVK, Teşvik Check-Up, Tahsilat Yönetimi
     Bu beş grup art arda durmalı; araya başka grup girerse üst başlık bölünür.
     ========================================================== */

  /* ---------- Müşteri Ziyaretleri ---------- */
  {
    label: "Müşteri Görüşme Kaydı",
    href: "/satis-ziyaretlerim",
    icon: Handshake,
    permission: "sales-visits:write",
    permissionLabel: "Kendi ziyaretlerini gir",
    permissionGroup: "Müşteri ziyaretleri",
    personal: true,
    group: "visits",
  },
  {
    // Teklif hazırlama; tüm teklifleri görmek ve teklif alanlarını yönetmek
    // ayrı izinler (permission-catalog.ts). Adres ziyaretlerden bağımsız:
    // menüde yeri değişse de adres ve izin aynı kalır.
    label: "Teklifler",
    href: "/teklifler",
    icon: FileSignature,
    permission: "offers:create",
    permissionLabel: "Teklif hazırla ve gönder",
    permissionGroup: "Müşteri ziyaretleri",
    group: "visits",
  },
  {
    label: "Müşteri Ziyaret Raporları",
    href: "/satis-ziyaretleri",
    icon: Handshake,
    permission: "sales-visits:view-all",
    permissionLabel: "Tüm ziyaret raporlarını görüntüle",
    permissionGroup: "Müşteri ziyaretleri",
    group: "visits",
  },

  /* ---------- İSG: uzmanın firmaları ve aylık ziyaret takvimi ---------- */
  {
    // Yönetici: uzmanların gönderdiği aylık planlar tek tabloda. Bu izin aynı
    // zamanda Firmalar ve Takvim sayfalarında uzman seçmeyi, başka uzmanın
    // kayıtlarını düzenlemeyi ve firmayı başka uzmana aktarmayı açar.
    label: "Plan Takibi",
    href: "/isg/plan-takibi",
    icon: ClipboardList,
    permission: "isg:view-all",
    permissionLabel: "Bütün uzmanların planlarını ve takvimini yönet",
    permissionGroup: "İSG",
    group: "isg",
    newUntil: "2027-03-31",
  },
  {
    // Uzman kendi firmalarını ekler. Bütün uzmanları görmek ve firmayı başka
    // uzmana aktarmak için "isg:view-all" gerekir (permission-catalog.ts).
    label: "Firmalar",
    href: "/isg/firmalar",
    icon: Building2,
    permission: "isg-firms:manage",
    permissionLabel: "Kendi İSG firmalarını yönet",
    permissionGroup: "İSG",
    group: "isg",
    newUntil: "2027-03-31",
  },
  {
    // Firmalar sağda sabit durur, sürüklenip takvimde bir güne bırakılır.
    label: "Ziyaret Takvimi",
    href: "/isg/ziyaret-takvimi",
    icon: CalendarDays,
    permission: "isg-calendar:manage",
    permissionLabel: "Kendi İSG ziyaret takvimini kullan",
    permissionGroup: "İSG",
    group: "isg",
    newUntil: "2027-03-31",
  },

  /* ---------- Akkaş KVK ---------- */
  {
    // KVK firmaları, uzmanları ve sözleşme takibi. KVK uzmanları görmez,
    // yalnız izin verilen yöneticiler kullanır; tek izin sayfanın tamamını açar.
    label: "KVK Yönetim",
    href: "/kvk",
    icon: ShieldCheck,
    permission: "kvk:manage",
    permissionLabel: "KVK Yönetim Paneli'ni kullan",
    permissionGroup: "KVK",
    group: "kvk",
    newUntil: "2027-03-31",
  },
  {
    // KVK uzmanının kendi günlük programı: herkes yalnız kendi takvimini
    // görür; başkalarınınki için "kvk-calendar:view-all" gerekir (permission-catalog.ts).
    label: "Takvim",
    href: "/kvk-takvim",
    icon: CalendarDays,
    permission: "kvk-calendar:manage",
    permissionLabel: "Kendi KVK takvimini kullan",
    permissionGroup: "KVK",
    group: "kvk",
    newUntil: "2027-03-31",
  },

  /* ---------- Teşvik Check-Up ---------- */
  {
    label: "Check-Up Formu",
    href: "/checkup",
    icon: ClipboardCheck,
    permission: "checkup:manage",
    permissionLabel: "Check-Up formlarını doldur",
    permissionGroup: "Teşvik Check-Up",
    group: "checkup",
  },
  {
    // Ayrı adres: "/checkup/..." altına konursa Check-Up izniyle açılırdı.
    label: "Check-Up Raporu",
    href: "/checkup-raporu",
    icon: FileSpreadsheet,
    permission: "checkup:report",
    permissionLabel: "Check-Up raporlarını görüntüle",
    permissionGroup: "Teşvik Check-Up",
    group: "checkup",
  },
  {
    // Müşterinin önünde doldurulan form: liste ve "Yeni firma" adımı yok,
    // doğrudan boş Check-Up formu açılır. Firma adı elle yazılır, kayıtlı
    // firmalar önerilmez. Check-Up Formu ile aynı izin ("checkup:manage");
    // ayrı yetki gerekmez. Sayfa: app/musteri-arayuzu/staff-page.tsx
    label: "Özel Müşteri Arayüzü",
    href: "/musteri-arayuzu",
    icon: UserRound,
    permission: "checkup:manage",
    permissionLabel: "Check-Up formlarını doldur",
    permissionGroup: "Teşvik Check-Up",
    group: "checkup",
  },

  /* ---------- Tahsilat Yönetimi ---------- */
  {
    // DİA'dan alınan bakiye Excel'i: firmaların cari borçları. Excel yükleme ayrı
    // izin ("receivables:import", permission-catalog.ts). Kurallar:
    // backend/src/services/receivable-import.service.ts
    label: "Cari Borçlar",
    href: "/cari-borclar",
    icon: Wallet,
    permission: "receivables:view",
    permissionLabel: "Cari borçları görüntüle (kendine atananlar)",
    permissionGroup: "Tahsilat",
    group: "collections",
    newUntil: "2027-01-04",
  },
  {
    // Muhasebeden gelen yeni cari listesini (Excel) yükler. Kurallar:
    // backend/src/services/customer-import.service.ts
    label: "Cari Aktarımı",
    href: "/cari-aktarimi",
    icon: FileSpreadsheet,
    permission: "companies:import",
    permissionLabel: "Cari listesi yükle (Excel)",
    permissionGroup: "Yönetim",
    group: "collections",
  },

  /* ---------- İSG Takip ---------- */
  {
    // Personel eğitimleri ve sertifikaları, makineler, bakım ve kalibrasyon.
    // Kayıt girmek için "isg-tracking:manage" gerekir (permission-catalog.ts).
    label: "İSG Takip",
    href: "/isg-takip",
    icon: ShieldPlus,
    permission: "isg-tracking:view",
    permissionLabel: "İSG Takip sayfasını görüntüle",
    permissionGroup: "İSG Takip",
    newUntil: "2027-03-31",
  },

  /* ---------- Hukuk Takip ---------- */
  {
    // Grup firmalarının dava, icra, arabuluculuk ve ihtarnameleri. Her sekmenin
    // kendi izinleri var (permission-catalog.ts); bu izin Yetkilendirme'de görünmez,
    // sekme izinlerinden biri verilince kendiliğinden açılır (PAGE_OPENED_BY).
    label: "Hukuk Takip",
    href: "/hukuk",
    icon: Scale,
    permission: "legal:view",
    permissionLabel: "Hukuk Takip sayfasını aç",
    permissionGroup: "Hukuk Takip",
    newUntil: "2027-03-31",
  },

  /* ---------- Demirbaş Yönetimi ---------- */
  {
    label: "İş Envanterim",
    href: "/demirbas/zimmetlerim",
    icon: Package,
    permission: "my-assets:view",
    permissionLabel: "Kendi zimmetlerini görüntüle",
    permissionGroup: "Demirbaş Yönetimi",
    personal: true,
    group: "assets",
  },
  {
    label: "Zimmet",
    href: "/demirbas/zimmet",
    icon: Laptop,
    permission: "assets:view",
    permissionLabel: "Zimmet bilgilerini görüntüle",
    permissionGroup: "Demirbaş Yönetimi",
    group: "assets",
  },
  /* ---------- Ziyaretçi Takip ---------- */
  {
    // Resepsiyon: ziyaretçi kaydı, giriş-çıkış ve "şu an binada" listesi
    label: "Ziyaretçiler",
    href: "/ziyaretciler",
    icon: DoorOpen,
    permission: "visitors:manage",
    permissionLabel: "Ziyaretçileri kaydet, giriş ve çıkışlarını yap (resepsiyon)",
    permissionGroup: "Ziyaretçi Takip",
    group: "visitors",
  },
  {
    // Çalışan kendi misafirini önceden bildirir, geldiğinde rozet yanar
    label: "Ziyaretçilerim",
    href: "/ziyaretcilerim",
    icon: UserCheck,
    permission: "my-visitors:view",
    permissionLabel: "Ziyaretçi bekliyorum (Ziyaretçilerim)",
    permissionGroup: "Ziyaretçi Takip",
    personal: true,
    group: "visitors",
  },
  {
    // Lokasyon, toplantı yeri ve ziyaret amacı listeleri (firmaya özel)
    label: "Ziyaretçi Ayarları",
    href: "/ziyaretci-ayarlari",
    icon: Settings2,
    permission: "visitors:settings",
    permissionLabel: "Lokasyon, toplantı yeri ve ziyaret amaçlarını yönet",
    permissionGroup: "Ziyaretçi Takip",
    group: "visitors",
  },

  /* ---------- İletişim Merkezi ---------- */
  {
    // Resepsiyon: santrale gelen dış aramaları kaydeder (nereden, kim, kime aktarıldı, not)
    label: "Gelen Aramalar",
    href: "/iletisim-merkezi",
    icon: PhoneIncoming,
    permission: "calls:manage",
    permissionLabel: "Santrale gelen aramaları kaydet ve geçmişi görüntüle (resepsiyon)",
    permissionGroup: "İletişim Merkezi",
    group: "calls",
    newUntil: "2027-01-08",
  },
  {
    // Çalışan kendisine aktarılan aramaları görür; ulaşılamayınca "geri dön" rozeti yanar
    label: "Aramalarım",
    href: "/aramalarim",
    icon: PhoneCall,
    permission: "my-calls:view",
    permissionLabel: "Kendisine aktarılan santral aramalarını gör (Aramalarım)",
    permissionGroup: "İletişim Merkezi",
    personal: true,
    group: "calls",
    newUntil: "2027-01-08",
  },

  /* ---------- Kargo Takip ---------- */
  {
    // Resepsiyon: gelen kargoyu kaydedip alıcısına teslim eder, gideni takip numarasıyla kaydeder
    label: "Kargolar",
    href: "/kargolar",
    icon: PackageOpen,
    permission: "shipments:manage",
    permissionLabel: "Gelen ve giden kargoları kaydet, teslim et (resepsiyon)",
    permissionGroup: "Kargo ve Evrak Takip",
    group: "shipments",
  },
  {
    // Çalışan kendisine gelen ve adına gönderilen kargoları görür, kargo gelince rozet yanar
    label: "Kargolarım",
    href: "/kargolarim",
    icon: PackageCheck,
    permission: "my-shipments:view",
    permissionLabel: "Kendine gelen ve adına giden kargoları gör (Kargolarım)",
    permissionGroup: "Kargo ve Evrak Takip",
    personal: true,
    group: "shipments",
  },
  {
    // Kargo firmaları (takip adresleriyle), paket türleri ve hatırlatma süresi (firmaya özel)
    label: "Kargo Ayarları",
    href: "/kargo-ayarlari",
    icon: Settings2,
    permission: "shipments:settings",
    permissionLabel: "Kargo firmalarını, paket türlerini ve hatırlatma süresini yönet",
    permissionGroup: "Kargo ve Evrak Takip",
    group: "shipments",
  },

  /* ---------- Bilgi Merkezi ---------- */
  {
    // Yetkilendirme'den verilir. Kişi yalnızca yetkili olduğu sayfaların
    // eğitimlerini görür; yetkisi yoksa "Nasıl kullanılır?" düğmesi de çıkmaz.
    label: "Eğitimler",
    href: "/egitimler",
    icon: GraduationCap,
    permission: "trainings:view",
    permissionLabel: "Eğitimleri izle (yetkili olduğu sayfaların videoları ve kılavuzları, Nasıl kullanılır? düğmesi)",
    permissionGroup: "Bilgi Merkezi",
    group: "trainings",
    newUntil: "2027-01-04",
  },
  {
    label: "Eğitim İçerikleri",
    href: "/egitim-icerikleri",
    icon: LibraryBig,
    permission: "trainings:manage",
    permissionLabel: "Eğitim videolarını ve kılavuzlarını yükle, düzenle",
    permissionGroup: "Bilgi Merkezi",
    group: "trainings",
  },

  /* ---------- Yazılım Talepleri ---------- */
  {
    // Kendi izni var: Yetkilendirme'den açılır. Talep açar, kendi taleplerini
    // ve kendine gelenleri görür. Tüm talepleri görmek ve yönetmek ayrı izin:
    // "requests:manage" (permission-catalog.ts); o da bu izinle birlikte verilir.
    label: "Yazılım Talepleri",
    href: "/talepler",
    icon: MessageSquareText,
    permission: "requests:view",
    permissionLabel: "Yazılım talebi aç ve taleplerini gör",
    permissionGroup: "Yazılım Talepleri",
  },

  /* ---------- Hesap Yönetimi ---------- */
  {
    label: "Yetkilendirme",
    href: "/yetkilendirme",
    icon: ShieldCheck,
    permission: "permissions:view",
    permissionLabel: "Yetkilendirme sayfasını görüntüle",
    permissionGroup: "Yönetim",
    group: "account",
  },
  {
    // ÇSYS: QR kodları sabit; QR'ın geçerli olduğu konumlar buradan yönetilir
    label: "QR Lokasyonları",
    href: "/qr-lokasyonlari",
    icon: MapPin,
    permission: "pdks:locations",
    permissionLabel: "QR lokasyonlarını yönet",
    permissionGroup: "Yönetim",
    group: "account",
  },
  {
    // KVKK: kim güncel aydınlatma metnini okudu (metin: backend/src/content/disclosure.ts)
    label: "Aydınlatma Kayıtları",
    href: "/aydinlatma-kayitlari",
    icon: FileCheck,
    permission: "disclosure:view",
    permissionLabel: "Aydınlatma metni okuma kayıtlarını görüntüle",
    permissionGroup: "Yönetim",
    group: "account",
  },
] satisfies Array<{
  label: string;
  href: string;
  icon: typeof CalendarDays;
  /** Sayfanın izni; yeni bir ad yazmak izni oluşturur */
  permission: `${string}:${string}`;
  /** Yetkilendirme ekranında iznin açıklaması */
  permissionLabel: string;
  /** Yetkilendirme ekranındaki başlık */
  permissionGroup: PermissionGroup;
  group?: NavigationGroup;
  /** Aynı kümedeki sayfalar menüde tek satır, sayfada sekme olur */
  tabSet?: NavigationTabSet;
  /** Doluysa bu öğe, href'i bu olan menü öğesinin altında alt başlık olarak görünür. */
  parent?: string;
  /** Çalışanın kendi sayfası: Admin görmez, isterse kendine açar */
  personal?: boolean;
  /**
   * Menüde "Yeni" etiketi bu günün sonuna kadar görünür ("YYYY-MM-DD").
   * Kişi sayfayı bir kez açınca onda kaybolur. Ayrıntı: _components/nav-new.tsx
   */
  newUntil?: `${number}-${number}-${number}`;
}>;

/** Menüdeki sayfaların izinleri (navigationItems'tan üretilir) */
export type PagePermission = (typeof navigationItems)[number]["permission"];

export type NavigationItem = (typeof navigationItems)[number];

export type NavigationSection = {
  title: string | null;
  icon: LucideIcon | null;
  items: NavigationItem[];
  /** Bölümün grubu (başlıksız gösterilse de); üst başlığa yerleştirmek için */
  group?: NavigationGroup | null;
  /** Menüde tek satır; sayfaları sekme olarak açılır */
  tabs?: boolean;
};

/** Üst başlık: altında kendi başlıklı grupları olan bölüm (İK - İnsan ve Kültür, Resepsiyon Hizmetleri) */
export type NavigationParentSection = {
  title: string;
  icon: LucideIcon;
  children: NavigationSection[];
};

/** Menüde tek satır: ya tek sayfa ya da sekmeli küme (`tabs` dolu) */
export type NavigationEntry = { item: NavigationItem; tabs?: NavigationSection };

/** Bir bölümün maddelerini menü satırlarına çevirir (`tabSet` olanlar birleşir) */
export function navigationEntries(items: NavigationItem[]): NavigationEntry[] {
  const entries: NavigationEntry[] = [];
  const sets = new Map<NavigationTabSet, NavigationSection>();

  for (const item of items) {
    const key = "tabSet" in item ? item.tabSet : undefined;
    if (!key) {
      entries.push({ item });
      continue;
    }
    const known = sets.get(key);
    if (known) {
      known.items.push(item);
      continue;
    }
    const tabs: NavigationSection = { ...NAVIGATION_TAB_SETS[key], items: [item], tabs: true };
    sets.set(key, tabs);
    entries.push({ item, tabs });
  }
  return entries;
}

/** Grup menüde tek satır mı (sayfaları sekme olarak mı açılır) */
export function isTabGroup(group: NavigationGroup): boolean {
  const def = NAVIGATION_GROUPS[group];
  return "tabs" in def;
}

/** Sekme çubuğunu sayfaların kendisi mi çiziyor (Bordro) */
export function hasOwnTabs(group: NavigationGroup): boolean {
  const def = NAVIGATION_GROUPS[group];
  return "tabs" in def && def.tabs === "own";
}

/**
 * Maddeleri sırasını bozmadan bölümlere ayırır.
 * Art arda gelen aynı gruptaki maddeler tek bölüm oluşturur.
 * Yetkiye göre filtrelenmiş listeyle çağrılır. Kullanıcının çok sayfalı bir
 * gruptan yalnızca tek sayfası açıksa o sayfa grup başlığı olmadan, düz görünür.
 */
export function groupNavigation(items: NavigationItem[]): NavigationSection[] {
  const sections: (NavigationSection & {
    key: string | null;
  })[] = [];

  for (const item of items) {
    const key = ("group" in item ? item.group : undefined) ?? null;

    const last = sections.at(-1);

    if (last && last.key === key) {
      last.items.push(item);
    } else {
      sections.push({
        key,
        title: key ? NAVIGATION_GROUPS[key].title : null,
        icon: key ? NAVIGATION_GROUPS[key].icon : null,
        items: [item],
      });
    }
  }

  // Yetkisi yüzünden bir gruptan tek sayfası kalan kişide grup başlıksız gösterilir.
  // Grubun kendisi tek sayfalıysa (ör. şimdilik sadece Zimmet) grup olarak kalır.
  const groupSize = (key: string) =>
    navigationItems.filter((item) => "group" in item && item.group === key)
      .length;

  // Bu gruplar tek sayfa kalsa da başlıklarıyla görünür.
  const alwaysGrouped: string[] = ["checkup", "pdks", "assets", "collections", "account", "calls", "workTasks", "kvk"];

  // Bu grupların başlığı hiç görünmez; sayfaları üst başlığın altında düz durur.
  const untitledGroups: string[] = ["people"];

  return sections.map(({ key, title, icon, items }) => {
    const group = key as NavigationGroup | null;
    if (key && untitledGroups.includes(key)) {
      return { title: null, icon: null, items, group };
    }
    // Sekmeli grup tek sayfa kalsa da menüde aynı adla ("İzinler") görünür
    if (group && isTabGroup(group)) {
      return { title, icon, items, group, tabs: true };
    }
    // Gruptan yalnızca sekmeli küme kaldıysa grup başlığı yerine kümenin satırı
    const entries = navigationEntries(items);
    if (key && entries.length === 1 && entries[0].tabs && !alwaysGrouped.includes(key)) {
      return { ...entries[0].tabs, group };
    }
    return key &&
      items.length === 1 &&
      groupSize(key) > 1 &&
      !alwaysGrouped.includes(key)
      ? { title: null, icon: null, items, group }
      : { title, icon, items, group };
  });
}

/**
 * groupNavigation'ın bölümlerini üst başlıklar altında toplar: art arda gelen
 * ve aynı üst başlığa bağlı gruplar tek "üst başlık" olur.
 */
export function nestNavigation(
  sections: NavigationSection[],
): (NavigationSection | NavigationParentSection)[] {
  const result: (NavigationSection | NavigationParentSection)[] = [];
  let lastParent: { key: NavigationParent; section: NavigationParentSection } | null = null;

  for (const section of sections) {
    const groupDef = section.group ? NAVIGATION_GROUPS[section.group] : null;
    const parentKey =
      groupDef && "parent" in groupDef ? (groupDef.parent as NavigationParent) : null;

    if (!parentKey) {
      result.push(section);
      lastParent = null;
      continue;
    }

    if (lastParent && lastParent.key === parentKey) {
      lastParent.section.children.push(section);
    } else {
      const parent = NAVIGATION_PARENTS[parentKey];
      const created: NavigationParentSection = {
        title: parent.title,
        icon: parent.icon,
        children: [section],
      };
      result.push(created);
      lastParent = { key: parentKey, section: created };
    }
  }

  return result;
}

export function isParentSection(
  section: NavigationSection | NavigationParentSection,
): section is NavigationParentSection {
  return "children" in section;
}

export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function findNavigationItem(pathname: string) {
  return navigationItems
    .filter((item) => isActivePath(pathname, item.href))
    .sort((a, b) => b.href.length - a.href.length)[0];
}
