import {
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  Car,
  CarFront,
  ClipboardCheck,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  Handshake,
  House,
  Inbox,
  ListChecks,
  NotebookPen,
  ShieldCheck,
  Signature,
  Users,
  type LucideIcon,
} from "lucide-react";

/**
 * Yetkilendirme ekranındaki izin grupları, ekranda bu sırayla görünür.
 * (permission-catalog.ts de bunu kullanır.)
 */
export const PERMISSION_GROUPS = [
  "Genel",
  "Kişiler",
  "Kişi Kartı",
  "Kullanıcı İşlemleri",
  "Araç Yönetimi",
  "Günlük raporlar",
  "İzinler",
  "Teşvik Check-Up",
  "Müşteri ziyaretleri",
  "Yönetim",
] as const;

export type PermissionGroup = (typeof PERMISSION_GROUPS)[number];

/**
 * Menüdeki açılır/kapanır başlıklı gruplar. Bir gruba madde eklemek için
 * maddeye `group: "..."` yaz; aynı gruptaki maddeler listede art arda durmalı.
 * Gruplar ilk açılışta kapalı gelir (içindeki bir sayfadaysan açık gelir).
 */
export const NAVIGATION_GROUPS = {
  vehicles: { title: "Araç Yönetimi", icon: CarFront },
  reports: { title: "Günlük Raporlar", icon: FileText },
  leaves: { title: "İzinler", icon: CalendarCheck },
  visits: { title: "Müşteri Ziyaretleri", icon: Handshake },
} as const satisfies Record<string, { title: string; icon: LucideIcon }>;

export type NavigationGroup = keyof typeof NAVIGATION_GROUPS;

/**
 * Menü ve sayfa izinleri. YENİ SAYFA EKLERKEN SADECE BURAYA YAZ; her madde
 * aynı alanları taşır:
 * - label / href / icon: menüde görünen ad, adres ve ikon
 * - permission: sayfanın izni ("kaynak:işlem"). Yeni bir ad yazarsan izin
 *   kendiliğinden oluşur; backend `npm run dev` ile açılırken onu öğrenir.
 * - permissionLabel: Yetkilendirme ekranındaki açıklama ("... görüntüle")
 * - permissionGroup: Yetkilendirme ekranındaki başlık (PERMISSION_GROUPS)
 * - personal: true → çalışanın kendi sayfası. Admin görmez; isterse
 *   Yetkilendirme → Roller → Admin'den kendine açar. Değilse hiç yazma.
 * Backend'de sayfanın API'sine requirePermission("...") yazmayı unutma.
 */
export const navigationItems = [
  {
    label: "Ana sayfa",
    href: "/anasayfa",
    icon: House,
    permission: "home:view",
    permissionLabel: "Ana sayfayı görüntüle",
    permissionGroup: "Genel",
  },
  {
    // Ana sayfayla aynı izin: herkeste açık, yeni bir izin oluşturmaz
    label: "Mail İmzam",
    href: "/mail-imzam",
    icon: Signature,
    permission: "home:view",
    permissionLabel: "Ana sayfayı görüntüle",
    permissionGroup: "Genel",
  },
  {
    label: "Kişiler",
    href: "/kisiler",
    icon: Users,
    permission: "people:view",
    permissionLabel: "Kişi listesini görüntüle",
    permissionGroup: "Kişiler",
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
    label: "Yaklaşanlar",
    href: "/arac-yaklasanlar",
    icon: CalendarClock,
    permission: "vehicle-records:view",
    permissionLabel: "Araç kayıtlarını görüntüle",
    permissionGroup: "Araç Yönetimi",
    group: "vehicles",
  },
  {
    label: "Periyodikler",
    href: "/arac-kayitlari-onizleme",
    icon: Car,
    permission: "vehicle-records:view",
    permissionLabel: "Araç kayıtlarını görüntüle",
    permissionGroup: "Araç Yönetimi",
    group: "vehicles",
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
    label: "Günlük görünüm",
    href: "/admin",
    icon: CalendarDays,
    permission: "daily-overview:view",
    permissionLabel: "Günün araç görünümü",
    permissionGroup: "Araç Yönetimi",
    group: "vehicles",
  },
  {
    label: "Günlük araç raporu",
    href: "/car-reports/daily",
    icon: ClipboardList,
    permission: "reports:view",
    permissionLabel: "Araç raporlarını görüntüle",
    permissionGroup: "Araç Yönetimi",
    group: "vehicles",
  },
  {
    label: "Haftalık araç raporu",
    href: "/car-reports/weekly",
    icon: CalendarRange,
    permission: "reports:view",
    permissionLabel: "Araç raporlarını görüntüle",
    permissionGroup: "Araç Yönetimi",
    group: "vehicles",
  },
  {
    // Eski adı "Günlük kayıtlarım"; adres aynı kaldı (/panel)
    label: "Araç Planı",
    href: "/panel",
    icon: NotebookPen,
    permission: "my-entries:manage",
    permissionLabel: "Kendi günlük kayıtlarını gir",
    permissionGroup: "Araç Yönetimi",
    personal: true,
    group: "vehicles",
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

  /* ---------- Diğer Menüler ---------- */
  {
    label: "Teşvik Check-Up",
    href: "/checkup",
    icon: ClipboardCheck,
    permission: "checkup:manage",
    permissionLabel: "Check-Up formlarını doldur",
    permissionGroup: "Teşvik Check-Up",
  },
  {
    // Ayrı adres: "/checkup/..." altına konursa Check-Up izniyle açılırdı.
    // parent: menüde Teşvik Check-Up'ın altında girintili gösterilir.
    label: "Raporlar",
    href: "/checkup-raporu",
    icon: FileSpreadsheet,
    permission: "checkup:report",
    permissionLabel: "Check-Up raporlarını görüntüle",
    permissionGroup: "Teşvik Check-Up",
    parent: "/checkup",
  },
  {
    label: "Müşteri Ziyaret Raporum",
    href: "/satis-ziyaretlerim",
    icon: Handshake,
    permission: "sales-visits:write",
    permissionLabel: "Kendi ziyaretlerini gir",
    permissionGroup: "Müşteri ziyaretleri",
    personal: true,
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
  {
    label: "Yetkilendirme",
    href: "/yetkilendirme",
    icon: ShieldCheck,
    permission: "permissions:manage",
    permissionLabel: "Rol izinlerini değiştir",
    permissionGroup: "Yönetim",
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
  /** Doluysa bu öğe, href'i bu olan menü öğesinin altında alt başlık olarak görünür. */
  parent?: string;
  /** Çalışanın kendi sayfası: Admin görmez, isterse kendine açar */
  personal?: boolean;
}>;

/** Menüdeki sayfaların izinleri (navigationItems'tan üretilir) */
export type PagePermission = (typeof navigationItems)[number]["permission"];

export type NavigationItem = (typeof navigationItems)[number];

export type NavigationSection = {
  title: string | null;
  icon: LucideIcon | null;
  items: NavigationItem[];
};

/**
 * Maddeleri sırasını bozmadan bölümlere ayırır.
 * Art arda gelen aynı gruptaki maddeler tek bölüm oluşturur.
 * Yetkiye göre filtrelenmiş listeyle çağrılır. Kullanıcının bir gruptan
 * yalnızca tek sayfası açıksa o sayfa grup başlığı olmadan, düz görünür.
 */
export function groupNavigation(
  items: NavigationItem[],
): NavigationSection[] {
  const sections: (NavigationSection & {
    key: string | null;
  })[] = [];

  for (const item of items) {
    const key =
      ("group" in item ? item.group : undefined) ?? null;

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

  return sections.map(({ title, icon, items }) =>
    // Tek maddelik grup başlıksız gösterilir; tek sayfa için açılır menü gereksiz
    items.length > 1
      ? { title, icon, items }
      : { title: null, icon: null, items },
  );
}

export function isActivePath(
  pathname: string,
  href: string,
): boolean {
  return (
    pathname === href ||
    pathname.startsWith(`${href}/`)
  );
}

export function findNavigationItem(pathname: string) {
  return navigationItems.find((item) =>
    isActivePath(pathname, item.href),
  );
}