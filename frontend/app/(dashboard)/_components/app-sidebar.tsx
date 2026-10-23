"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { logout } from "@/lib/auth";
import { cn } from "@/lib/utils";

import { isActivePath, navigationItems } from "../_lib/navigation";
import { hasPermission } from "../_lib/permissions";
import { BrandMark } from "./brand-mark";
import { NavBadge } from "./nav-badge";

function initialsOf(firstName: string, lastName: string) {
  return `${firstName.charAt(0)}${lastName.charAt(0)}`.toLocaleUpperCase(
    "tr-TR",
  );
}

export function AppSidebar() {
  const user = useSessionUser();
  const pathname = usePathname();
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const visibleItems = navigationItems.filter((item) =>
    hasPermission(user.role, item.permission),
  );

  async function handleLogout() {
    setIsLoggingOut(true);
    await logout();
    router.replace("/login");
  }

  return (
    <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-border bg-sidebar md:flex">
      <div className="flex h-24 items-center justify-center border-b border-border px-5">
        <BrandMark className="w-32" />
      </div>

      <nav
        aria-label="Ana menü"
        className="flex flex-1 flex-col gap-1 overflow-y-auto p-3"
      >
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const isActive = isActivePath(pathname, item.href);
          const isChild = Boolean(item.parent);

          // Alt başlık: üst öğenin altında girintili, ince bir çizgiyle bağlı
          if (isChild) {
            return (
              <div key={item.href} className="ml-[21px] border-l border-border pl-2">
                <Link
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition-colors",
                    isActive
                      ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                      : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
                  )}
                >
                  {item.label}
                  <NavBadge href={item.href} />
                </Link>
              </div>
            );
          }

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

      <div className="border-t border-border p-3">
        <button
          type="button"
          onClick={handleLogout}
          disabled={isLoggingOut}
          aria-label="Oturumu kapat"
          className="group flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60"
        >
          <span
            aria-hidden
            className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-sm font-semibold tracking-wide text-primary-foreground shadow-sm"
          >
            {initialsOf(user.firstName, user.lastName)}
          </span>

          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-semibold text-foreground">
              {user.firstName} {user.lastName}
            </span>
            <span className="truncate text-xs text-muted-foreground transition-colors group-hover:text-destructive">
              {isLoggingOut ? "Çıkılıyor..." : "Oturumu kapat"}
            </span>
          </span>

          <LogOut
            className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-destructive"
            aria-hidden
          />
        </button>
      </div>
    </aside>
  );
}