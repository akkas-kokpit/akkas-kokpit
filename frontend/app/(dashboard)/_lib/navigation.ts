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
  Users,
} from "lucide-react";

import type { Permission } from "./permissions";

export const navigationItems = [
  {
    label: "Ana sayfa",
    href: "/anasayfa",
    icon: House,
    permission: "home:view",
  },
  {
    label: "Günlük görünüm",
    href: "/admin",
    icon: CalendarDays,
    permission: "daily-overview:view",
  },
  {
    label: "Kişiler",
    href: "/kisiler",
    icon: Users,
    permission: "people:view",
  },
  {
    label: "Araçlar",
    href: "/araclar",
    icon: Car,
    permission: "vehicles:manage",
  },
  {
    label: "Atamalar",
    href: "/atamalar",
    icon: CalendarClock,
    permission: "assignments:manage",
  },
  {
    label: "Günlük araç raporu",
    href: "/car-reports/daily",
    icon: ClipboardList,
    permission: "reports:view",
  },
  {
    label: "Haftalık araç raporu",
    href: "/car-reports/weekly",
    icon: CalendarRange,
    permission: "reports:view",
  },
  {
    label: "Günlük kayıtlarım",
    href: "/panel",
    icon: NotebookPen,
    permission: "my-entries:manage",
  },
  {
    label: "Günlük raporum",
    href: "/my-report",
    icon: FileText,
    permission: "my-report:write",
  },
  {
    label: "Gelen raporlar",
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
  },
  {
    label: "Müşteri ziyaret raporları",
    href: "/satis-ziyaretleri",
    icon: Handshake,
    permission: "sales-visits:view-all",
  },
] satisfies Array<{
  label: string;
  href: string;
  icon: typeof CalendarDays;
  permission: Permission;
  /** Doluysa bu öğe, href'i bu olan menü öğesinin altında alt başlık olarak görünür. */
  parent?: string;
}>;

export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function findNavigationItem(pathname: string) {
  return navigationItems.find((item) => isActivePath(pathname, item.href));
}