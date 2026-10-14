import { CalendarDays, Car, FileText, Inbox, NotebookPen } from "lucide-react";

import type { Permission } from "./permissions";

export const navigationItems = [
  {
    label: "Günlük görünüm",
    href: "/admin",
    icon: CalendarDays,
    permission: "daily-overview:view",
  },
  {
    label: "Araç atama",
    href: "/araclar",
    icon: Car,
    permission: "vehicles:manage",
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
    label: "Çalışan raporları",
    href: "/reports",
    icon: Inbox,
    permission: "work-reports:view",
  },
] satisfies Array<{
  label: string;
  href: string;
  icon: typeof CalendarDays;
  permission: Permission;
}>;

export function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function findNavigationItem(pathname: string) {
  return navigationItems.find((item) => isActivePath(pathname, item.href));
}
