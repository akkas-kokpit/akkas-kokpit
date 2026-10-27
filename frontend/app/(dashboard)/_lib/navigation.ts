import {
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
  NotebookPen,
  ShieldCheck,
  Users,
} from "lucide-react";

/**
 * Yetkilendirme ekranındaki izin grupları, ekranda bu sırayla görünür.
 * (permission-catalog.ts de bunu kullanır.)
 */
export const PERMISSION_GROUPS = [
  "Genel",
  "Kişiler ve araçlar",
  "Kayıtlar ve raporlar",
  "Teşvik Check-Up",
  "Müşteri ziyaretleri",
  "Yönetim",
  "Diğer sayfalar",
] as const;

export type PermissionGroup = (typeof PERMISSION_GROUPS)[number];

/** Menüdeki başlıklı gruplar */
export const NAVIGATION_GROUPS = {
  vehicles: "Araç Yönetimi",
} as const;

export type NavigationGroup = keyof typeof NAVIGATION_GROUPS;

/**
 * Menü ve sayfa izinleri. YENİ SAYFA EKLERKEN SADECE BURAYA YAZ:
 * - permission: sayfanın izni ("kaynak:işlem"). Yeni bir ad yazarsan izin
 *   kendiliğinden oluşur, Yetkilendirme ekranında sayfanın adıyla görünür ve
 *   backend `npm run dev` ile açılırken onu öğrenir.
 * - permissionGroup: Yetkilendirme ekranında hangi başlık altında görüneceği
 *   (yazılmazsa "Diğer sayfalar").
 * - personal: true → çalışanın kendi sayfası. Admin görmez; isterse
 *   Yetkilendirme → Roller → Admin'den kendine açar.
 * Backend'de sayfanın API'sine requirePermission("...") yazmayı unutma.
 */
export const navigationItems = [
  {
    label: "Ana sayfa",
    href: "/anasayfa",
    icon: House,
    permission: "home:view",
  },
  {
    label: "Kişiler",
    href: "/kisiler",
    icon: Users,
    permission: "people:view",
  },
  {
    label: "Atamalar",
    href: "/atamalar",
    icon: CalendarClock,
    permission: "assignments:manage",
  },

  /* ---------- Araç Yönetimi ---------- */
  {
    label: "Günlük görünüm",
    href: "/admin",
    icon: CalendarDays,
    permission: "daily-overview:view",
    group: "vehicles",
  },
  {
    label: "Araçlar",
    href: "/araclar",
    icon: Car,
    permission: "vehicles:manage",
    group: "vehicles",
  },
  {
    label: "Günlük araç raporu",
    href: "/car-reports/daily",
    icon: ClipboardList,
    permission: "reports:view",
    group: "vehicles",
  },
  {
    label: "Haftalık araç raporu",
    href: "/car-reports/weekly",
    icon: CalendarRange,
    permission: "reports:view",
    group: "vehicles",
  },

  {
    label: "Günlük kayıtlarım",
    href: "/panel",
    icon: NotebookPen,
    permission: "my-entries:manage",
    personal: true,
  },
  {
    label: "Günlük raporum",
    href: "/my-report",
    icon: FileText,
    permission: "my-report:write",
    personal: true,
  },
  {
    label: "Günlük Çalışma Raporları",
    href: "/reports",
    icon: Inbox,
    permission: "work-reports:view",
  },
  {
    label: "Teşvik Check-Up",
    href: "/checkup",
    icon: ClipboardCheck,
    permission: "checkup:manage",
  },
  {
    // Ayrı adres: "/checkup/..." altına konursa Check-Up izniyle açılırdı.
    // parent: menüde Teşvik Check-Up'ın altında girintili gösterilir.
    label: "Raporlar",
    href: "/checkup-raporu",
    icon: FileSpreadsheet,
    permission: "checkup:report",
    parent: "/checkup",
  },
  {
    label: "Müşteri ziyaret raporum",
    href: "/satis-ziyaretlerim",
    icon: Handshake,
    permission: "sales-visits:write",
    personal: true,
  },
  {
    label: "Müşteri ziyaret raporları",
    href: "/satis-ziyaretleri",
    icon: Handshake,
    permission: "sales-visits:view-all",
  },
  {
    label: "Yetkilendirme",
    href: "/yetkilendirme",
    icon: ShieldCheck,
    permission: "permissions:manage",
  },
] satisfies Array<{
  label: string;
  href: string;
  icon: typeof CalendarDays;
  /** Sayfanın izni; yeni bir ad yazmak izni oluşturur */
  permission: `${string}:${string}`;
  group?: NavigationGroup;
  /** Doluysa bu öğe, href'i bu olan menü öğesinin altında alt başlık olarak görünür. */
  parent?: string;
  /** Yetkilendirme ekranındaki başlık (yazılmazsa "Diğer sayfalar") */
  permissionGroup?: PermissionGroup;
  /** Çalışanın kendi sayfası: Admin görmez, isterse kendine açar */
  personal?: boolean;
}>;

/** Menüdeki sayfaların izinleri (navigationItems'tan üretilir) */
export type PagePermission = (typeof navigationItems)[number]["permission"];

export type NavigationItem = (typeof navigationItems)[number];

export type NavigationSection = {
  /** Grup başlığı; grupsuz maddelerde null */
  title: string | null;
  items: NavigationItem[];
};

/**
 * Maddeleri sırasını bozmadan bölümlere ayırır: art arda gelen aynı gruptaki
 * maddeler başlıklı tek bölüm, grupsuz maddeler başlıksız bölüm olur.
 * Yetkiye göre süzülmüş listeyle çağrılır; boş kalan grup hiç görünmez.
 */
export function groupNavigation(items: NavigationItem[]): NavigationSection[] {
  const sections: (NavigationSection & { key: string | null })[] = [];

  for (const item of items) {
    const key = ("group" in item ? item.group : undefined) ?? null;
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

  return sections.map(({ title, items }) => ({ title, items }));
}

export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function findNavigationItem(pathname: string) {
  return navigationItems.find((item) => isActivePath(pathname, item.href));
}