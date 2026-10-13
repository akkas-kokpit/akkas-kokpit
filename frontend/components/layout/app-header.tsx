"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";

import { useSessionUser } from "@/components/auth/route-guard";
import { Button } from "@/components/ui/button";
import { logout } from "@/lib/auth";
import type { UserRole } from "@/lib/auth-storage";
import { cn } from "@/lib/utils";

const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: "Admin",
  VEHICLE_MANAGER: "Araç yöneticisi",
  USER: "Çalışan",
};

const NAV_ITEMS: { href: string; label: string; roles: UserRole[] }[] = [
  { href: "/admin", label: "Günlük görünüm", roles: ["ADMIN"] },
  {
    href: "/araclar",
    label: "Araç atama",
    roles: ["ADMIN", "VEHICLE_MANAGER"],
  },
];

interface AppHeaderProps {
  showNav?: boolean;
}

export function AppHeader({ showNav = true }: AppHeaderProps) {
  const user = useSessionUser();
  const router = useRouter();
  const pathname = usePathname();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const navItems = NAV_ITEMS.filter((item) => item.roles.includes(user.role));

  async function handleLogout() {
    setIsLoggingOut(true);
    await logout();
    router.replace("/login");
  }

  return (
    <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border px-8 py-3.5">
      <div className="flex flex-wrap items-center gap-7">
        <div className="flex items-center gap-3">
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
            AK
          </div>
          <span className="font-mono text-[13px] tracking-[0.18em] text-muted-foreground">
            AKKAŞ KOKPİT
          </span>
        </div>

        {showNav && navItems.length > 1 && (
          <nav aria-label="Ana menü" className="flex flex-wrap gap-1">
            {navItems.map((item) => {
              const isActive = pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "rounded-lg px-3.5 py-2.5 text-sm transition-colors",
                    isActive
                      ? "bg-secondary font-medium text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        )}
      </div>

      <div className="flex items-center gap-3.5">
        <div className="flex flex-col items-end">
          <span className="text-sm font-medium">
            {user.firstName} {user.lastName}
          </span>
          <span className="text-xs text-subtle">{ROLE_LABELS[user.role]}</span>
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
    </header>
  );
}
