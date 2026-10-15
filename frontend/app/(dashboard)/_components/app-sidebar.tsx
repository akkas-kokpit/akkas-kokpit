"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { useSessionUser } from "@/components/auth/route-guard";
import { cn } from "@/lib/utils";

import { isActivePath, navigationItems } from "../_lib/navigation";
import { hasPermission } from "../_lib/permissions";
import { BrandMark } from "./brand-mark";
import { NavBadge } from "./nav-badge";

export function AppSidebar() {
  const user = useSessionUser();
  const pathname = usePathname();

  const visibleItems = navigationItems.filter((item) =>
    hasPermission(user.role, item.permission),
  );

  return (
    <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-border bg-sidebar md:flex">
      <div className="flex h-24 items-center justify-center border-b border-border px-5">
        <BrandMark className="w-32" />
      </div>

      <nav aria-label="Ana menü" className="flex flex-1 flex-col gap-1 p-3">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const isActive = isActivePath(pathname, item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors",
                isActive
                  ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                  : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
              )}
            >
              <Icon className="size-4" aria-hidden />
              {item.label}
              <NavBadge href={item.href} />
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-border px-5 py-4 font-mono text-[11px] tracking-[0.06em] text-subtle">
        AKKAŞ GROUP
      </div>
    </aside>
  );
}
