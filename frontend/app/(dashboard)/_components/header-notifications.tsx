"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell } from "lucide-react";

import { cn } from "@/lib/utils";

import { NOTIFICATIONS_HREF, useNotificationCounts } from "./nav-badge";

/**
 * Üst çubukta tek bildirim zili: bütün kaynakların (araç talepleri, araç
 * uyarıları, raporlar, izinler, satış, talepler) toplamını gösterir.
 * Tıklayınca Bildirimler sayfası açılır. Menüdeki sayıyla aynı kaynaktan gelir.
 */
export function HeaderNotifications() {
  const { total } = useNotificationCounts();
  const pathname = usePathname();
  const isActive = pathname === NOTIFICATIONS_HREF;

  const label = total > 0 ? `Bildirimler: ${total} yeni` : "Bildirimler";

  return (
    <Link
      href={NOTIFICATIONS_HREF}
      aria-label={label}
      title={label}
      aria-current={isActive ? "page" : undefined}
      className={cn(
        "relative flex size-10 items-center justify-center rounded-xl border text-sidebar-foreground transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none sm:size-[50px]",
        isActive
          ? "border-white/30 bg-white/15"
          : "border-white/15 bg-white/5 hover:bg-white/10",
        total > 0 && !isActive && "border-rose-400/50",
      )}
    >
      <Bell className="size-[18px] sm:size-5" aria-hidden />
      {total > 0 && (
        <span
          aria-hidden
          className="absolute -top-1.5 -right-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] leading-none font-semibold text-white tabular-nums ring-2 ring-sidebar"
        >
          {total > 99 ? "99+" : total}
        </span>
      )}
    </Link>
  );
}
