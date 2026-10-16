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

interface AppHeaderProps {
  /** Şifre değiştirme sayfasında sidebar ve menü yok. */
  standalone?: boolean;
}

function initialsOf(firstName: string, lastName: string) {
  return `${firstName.charAt(0)}${lastName.charAt(0)}`.toLocaleUpperCase(
    "tr-TR",
  );
}

export function AppHeader({ standalone = false }: AppHeaderProps) {
  const user = useSessionUser();
  const router = useRouter();
  const pathname = usePathname();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const visibleItems = standalone
    ? []
    : navigationItems.filter((item) =>
        hasPermission(user.role, item.permission),
      );

  async function handleLogout() {
    setIsLoggingOut(true);
    await logout();
    router.replace("/login");
  }

  return (
    <header className="sticky top-0 z-10 border-b border-border bg-background/95 backdrop-blur">
      <div className="flex h-16 items-center justify-between gap-4 px-4 sm:px-8 md:h-20">
        <div className={cn(!standalone && "md:hidden")}>
          <BrandMark />
        </div>

        <div className="ml-auto flex items-center gap-2">
          {/* Kullanıcı kartı */}
          <div className="flex items-center gap-2.5 rounded-xl border border-border bg-card py-1.5 pr-4 pl-1.5 shadow-sm">
            <span
              aria-hidden
              className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-[13px] font-semibold tracking-wide text-primary-foreground"
            >
              {initialsOf(user.firstName, user.lastName)}
            </span>
            <span className="max-w-[160px] truncate text-sm font-semibold sm:max-w-[220px]">
              {user.firstName} {user.lastName}
            </span>
          </div>

          {/* Masaüstünde çıkış sidebar'da; burada sadece mobilde ve şifre sayfasında */}
          <button
            type="button"
            onClick={handleLogout}
            disabled={isLoggingOut}
            aria-label="Çıkış yap"
            title="Çıkış yap"
            className={cn(
              "flex size-[50px] items-center justify-center rounded-xl border border-border bg-card text-muted-foreground shadow-sm transition-colors hover:border-destructive/30 hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60",
              !standalone && "md:hidden",
            )}
          >
            <LogOut className="size-4" aria-hidden />
          </button>
        </div>
      </div>

      {visibleItems.length > 1 && (
        <nav
          aria-label="Ana menü"
          className="flex gap-1 overflow-x-auto border-t border-border px-4 py-2 md:hidden"
        >
          {visibleItems.map((item) => {
            const isActive = isActivePath(pathname, item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "shrink-0 rounded-lg px-3 py-2 text-sm",
                  isActive
                    ? "bg-secondary font-medium text-foreground"
                    : "text-muted-foreground",
                )}
              >
                {item.label}
                <NavBadge href={item.href} />
              </Link>
            );
          })}
        </nav>
      )}
    </header>
  );
}
