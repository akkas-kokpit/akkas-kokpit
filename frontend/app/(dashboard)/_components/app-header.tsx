"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { useSessionUser } from "@/components/auth/route-guard";
import { Button } from "@/components/ui/button";
import { logout } from "@/lib/auth";
import type { UserRole } from "@/lib/auth-storage";
import { cn } from "@/lib/utils";

import { isActivePath, navigationItems } from "../_lib/navigation";
import { hasPermission } from "../_lib/permissions";
import { BrandMark } from "./brand-mark";
import { NavBadge } from "./nav-badge";

const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: "Admin",
  VEHICLE_MANAGER: "Araç yöneticisi",
  USER: "Çalışan",
};

interface AppHeaderProps {
  /** Şifre değiştirme sayfasında sidebar ve menü yok. */
  standalone?: boolean;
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

        <div className="ml-auto flex items-center gap-3.5">
          <div className="hidden flex-col items-end sm:flex">
            <span className="text-sm font-medium">
              {user.firstName} {user.lastName}
            </span>
            <span className="text-xs text-subtle">
              {ROLE_LABELS[user.role]}
            </span>
          </div>
          <Button
            variant="outline"
            onClick={handleLogout}
            disabled={isLoggingOut}
            className="h-10"
          >
            {isLoggingOut ? "Çıkılıyor..." : "Çıkış"}
          </Button>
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
