import {
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  Car,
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
  Timer,
  Users,
  Laptop,
  Package,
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
  "Demirbaş Yönetimi",
  "Araç Yönetimi",
  "Kayıtlar ve raporlar",
  "Teşvik Check-Up",
  "Müşteri ziyaretleri",
  "PDKS",
  "Yönetim",
] as const;

export type PermissionGroup = (typeof PERMISSION_GROUPS)[number];

/** Menüdeki başlıklı gruplar */
export const NAVIGATION_GROUPS = {
  assets: "Demirbaş Yönetimi",
  vehicles: "Araç Yönetimi",
  checkup: "Teşvik Check-Up",
} as const;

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
  /* ---------- Demirbaş Yönetimi ---------- */
  {
    label: "Zimmet",
    href: "/demirbas/zimmet",
    icon: Laptop,
    permission: "assets:view",
    permissionLabel: "Zimmet bilgilerini görüntüle",
    permissionGroup: "Demirbaş Yönetimi",
    group: "assets",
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
    permissionGroup: "Kayıtlar ve raporlar",
    personal: true,
    group: "vehicles",
  },

  /* ---------- Diğer Menüler ---------- */
  {
    label: "Günlük Raporum",
    href: "/my-report",
    icon: FileText,
    permission: "my-report:write",
    permissionLabel: "Günlük rapor yaz",
    permissionGroup: "Kayıtlar ve raporlar",
    personal: true,
  },
  {
    label: "İzinlerim",
    href: "/izinler",
    icon: CalendarCheck,
    permission: "leaves:view",
    permissionLabel: "İzinlerim (izin talep et)",
    permissionGroup: "Kayıtlar ve raporlar",
  },
  {
    label: "İzin Talepleri",
    href: "/izin-talepleri",
    icon: ListChecks,
    permission: "leave-requests:view",
    permissionLabel: "İzin talepleri (ekibin izinlerini onayla)",
    permissionGroup: "Kayıtlar ve raporlar",
  },
  {
    label: "Günlük Çalışma Raporları",
    href: "/reports",
    icon: Inbox,
    permission: "work-reports:view",
    permissionLabel: "Çalışanların raporlarını oku",
    permissionGroup: "Kayıtlar ve raporlar",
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
    label: "Müşteri Ziyaret Raporum",
    href: "/satis-ziyaretlerim",
    icon: Handshake,
    permission: "sales-visits:write",
    permissionLabel: "Kendi ziyaretlerini gir",
    permissionGroup: "Müşteri ziyaretleri",
    personal: true,
  },
  {
    label: "Müşteri Ziyaret Raporları",
    href: "/satis-ziyaretleri",
    icon: Handshake,
    permission: "sales-visits:view-all",
    permissionLabel: "Tüm ziyaret raporlarını görüntüle",
    permissionGroup: "Müşteri ziyaretleri",
  },
  {
    label: "Yetkilendirme",
    href: "/yetkilendirme",
    icon: ShieldCheck,
    permission: "permissions:manage",
    permissionLabel: "Rol izinlerini değiştir",
    permissionGroup: "Yönetim",
  },
  {
  label: "PDKS",
  href: "/pdks",
  icon: Timer,
  permission: "pdks:manage",
  permissionLabel: "Kendi mesai ve mola kayıtlarını yönet",
  permissionGroup: "PDKS",
  personal: true,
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
  items: NavigationItem[];
};

/**
 * Maddeleri sırasını bozmadan bölümlere ayırır.
 * Art arda gelen aynı gruptaki maddeler tek bölüm oluşturur.
 * Yetkiye göre filtrelenmiş listeyle çağrılır.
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
        title: key ? NAVIGATION_GROUPS[key] : null,
        items: [item],
      });
    }
  }

  return sections.map(({ title, items }) => ({
    title,
    items,
  }));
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