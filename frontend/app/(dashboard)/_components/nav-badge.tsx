"use client";

import { useEffect, useState } from "react";

import { fetchUnreadCount, REPORTS_CHANGED_EVENT } from "@/lib/work-reports";

/** Okunmamış sayısının yeniden kontrol edilme aralığı */
const POLL_MS = 60_000;

/**
 * Menü bağlantısının yanındaki sayı rozeti.
 * Şimdilik yalnızca "Gelen raporlar" için okunmamış rapor sayısını gösterir;
 * diğer menü öğelerinde hiçbir şey göstermez.
 */
export function NavBadge({ href }: { href: string }) {
  if (href !== "/reports") return null;
  return <UnreadReportsBadge />;
}

function UnreadReportsBadge() {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function refresh() {
      try {
        const value = await fetchUnreadCount();
        if (!cancelled) setCount(value);
      } catch {
        // Sayı alınamazsa rozet eski haliyle kalır, bir sonrakinde denenir.
      }
    }

    function refreshIfVisible() {
      if (document.visibilityState === "visible") void refresh();
    }

    void refresh();
    const timer = window.setInterval(refreshIfVisible, POLL_MS);
    document.addEventListener("visibilitychange", refreshIfVisible);
    window.addEventListener(REPORTS_CHANGED_EVENT, refreshIfVisible);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshIfVisible);
      window.removeEventListener(REPORTS_CHANGED_EVENT, refreshIfVisible);
    };
  }, []);

  if (count === 0) return null;

  return (
    <span className="ml-auto pl-1.5">
      <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-sky-500 px-1.5 text-[11px] leading-none font-semibold text-white tabular-nums">
        {count > 99 ? "99+" : count}
      </span>
      <span className="sr-only"> okunmamış rapor</span>
    </span>
  );
}