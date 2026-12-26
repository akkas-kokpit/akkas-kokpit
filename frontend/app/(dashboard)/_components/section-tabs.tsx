"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { useLiveSessionUser } from "@/components/auth/live-session-user";
import { cn } from "@/lib/utils";

import {
  findNavigationItem,
  hasOwnTabs,
  isTabGroup,
  NAVIGATION_GROUPS,
  navigationItems,
} from "../_lib/navigation";
import { hasPermission } from "../_lib/permissions";
import { NavBadge } from "./nav-badge";

/**
 * Sekmeli grupların (navigation.ts'te `tabs: true`: Mail İmzası, İzinler) sayfa
 * üstündeki sekme çubuğu. Kişi yalnızca izni olan sekmeleri görür; tek sekmesi
 * varsa çubuk hiç çıkmaz. Her sekme kendi adresidir: izni olmayan adresi elle
 * yazsa da giremez (layout.tsx PermissionGate ve backend).
 */
export function SectionTabs() {
  const user = useLiveSessionUser();
  const pathname = usePathname();

  const current = findNavigationItem(pathname);
  const group = current && "group" in current ? current.group : undefined;
  if (!current || !group || !isTabGroup(group) || hasOwnTabs(group)) return null;

  const tabs = navigationItems.filter(
    (item) =>
      "group" in item &&
      item.group === group &&
      hasPermission(user, item.permission),
  );
  if (tabs.length < 2) return null;

  return (
    <nav
      aria-label={NAVIGATION_GROUPS[group].title}
      className="mb-4 flex w-full gap-1 overflow-x-auto rounded-lg bg-secondary/60 p-1 sm:w-fit print:hidden"
    >
      {tabs.map((item) => {
        const active = item.href === current.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:flex-none",
              active
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <item.icon className="hidden size-4 shrink-0 sm:block" aria-hidden />
            {item.label}
            <NavBadge href={item.href} />
          </Link>
        );
      })}
    </nav>
  );
}
