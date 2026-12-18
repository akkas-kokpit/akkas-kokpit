"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, Flag } from "lucide-react";

import { cn } from "@/lib/utils";

import { useImportantReportCount } from "./important-reports";
import { NOTIFICATIONS_HREF, useNotificationCounts } from "./nav-badge";

/**
 * Üst çubukta tek bildirim zili: bütün kaynakların (araç talepleri, araç
 * uyarıları, raporlar, izinler, satış, talepler) toplamını gösterir.
 * Tıklayınca Bildirimler sayfası açılır. Menüdeki sayıyla aynı kaynaktan gelir.
 * Okunmamış "Önemli" rapor varsa zilin sol altında mor bayrak çıkar (raporlardaki
 * "Önemli" etiketiyle aynı renk).
 */
export function HeaderNotifications() {
  const { total } = useNotificationCounts();
  const important = useImportantReportCount();
  const pathname = usePathname();
  const isActive = pathname === NOTIFICATIONS_HREF;

  const label = [
    total > 0 ? `Bildirimler: ${total} yeni` : "Bildirimler",
    important > 0 && `${important} önemli rapor`,
  ]
    .filter(Boolean)
    .join(" · ");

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
      {important > 0 && (
        <span
          aria-hidden
          className="absolute -bottom-1.5 -left-1.5 inline-flex size-5 items-center justify-center rounded-full bg-violet-500 text-white ring-2 ring-sidebar"
        >
          <Flag className="size-3 fill-current" />
        </span>
      )}
    </Link>
  );
}
