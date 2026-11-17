"use client";

import { useEffect, useState } from "react";

import {
  fetchUnreadCount,
  fetchUnreadReplies,
  REPLIES_CHANGED_EVENT,
  REPORTS_CHANGED_EVENT,
} from "@/lib/work-reports";
import {
  fetchPendingLeaveCount,
  fetchUnseenLeaveDecisions,
  LEAVES_CHANGED_EVENT,
  LEAVES_SEEN_EVENT,
} from "@/lib/my-teams";
import {
  fetchRequestBadgeCount,
  REQUESTS_CHANGED_EVENT,
} from "@/lib/requests";
import {
  fetchUnreadVisitCount,
  VISITS_CHANGED_EVENT,
} from "@/lib/sales-visits";
/** Sayıların yeniden kontrol edilme aralığı */
const POLL_MS = 60_000;

/**
 * Menü bağlantısının yanındaki sayı rozeti.
 * - Gelen raporlar: okunmamış raporlar + sana gönderilen raporlardaki yeni cevaplar
 * - İzinler: onayını bekleyen izin talepleri
 * - Günlük raporum: kendi raporlarına gelen yeni cevaplar
 * - Talepler: bana atanmış açık talepler (+ yöneticiye atanmamış yeni talepler)
 * Diğer menü öğelerinde hiçbir şey göstermez.
 */
export function NavBadge({ href }: { href: string }) {
  if (href === "/reports") return <InboxBadge />;
  if (href === "/my-report") return <MyRepliesBadge />;
  if (href === "/izin-talepleri") return <PendingLeavesBadge />;
  if (href === "/izinler") return <LeaveDecisionsBadge />;
  if (href === "/satis-ziyaretleri") return <NewVisitsBadge />;
  if (href === "/talepler") return <RequestsBadge />;
  return null;
}

/** Görünür sekmede belirli aralıklarla ve verilen olaylarda yenilenen sayı */
function usePolledCount(
  load: () => Promise<number>,
  events: string[],
): number {
  const [count, setCount] = useState(0);
  const eventKey = events.join(",");

  useEffect(() => {
    let cancelled = false;

    async function refresh() {
      try {
        const value = await load();
        if (!cancelled) setCount(value);
      } catch {
        // Sayı alınamazsa rozet eski haliyle kalır, bir sonrakinde denenir.
      }
    }

    function refreshIfVisible() {
      if (document.visibilityState === "visible") void refresh();
    }

    const names = eventKey.split(",");

    void refresh();
    const timer = window.setInterval(refreshIfVisible, POLL_MS);
    document.addEventListener("visibilitychange", refreshIfVisible);
    names.forEach((name) => window.addEventListener(name, refreshIfVisible));

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshIfVisible);
      names.forEach((name) =>
        window.removeEventListener(name, refreshIfVisible),
      );
    };
  }, [load, eventKey]);

  return count;
}

async function loadInboxCount(): Promise<number> {
  const [unreadReports, replies] = await Promise.all([
    fetchUnreadCount(),
    fetchUnreadReplies(),
  ]);
  return unreadReports + replies.received;
}

async function loadMyReplies(): Promise<number> {
  const replies = await fetchUnreadReplies();
  return replies.mine;
}

function InboxBadge() {
  const count = usePolledCount(loadInboxCount, [
    REPORTS_CHANGED_EVENT,
    REPLIES_CHANGED_EVENT,
  ]);

  return (
    <CountBadge
      count={count}
      className="bg-sky-500"
      label="okunmamış rapor ve cevap"
    />
  );
}

function MyRepliesBadge() {
  const count = usePolledCount(loadMyReplies, [REPLIES_CHANGED_EVENT]);

  return (
    <CountBadge
      count={count}
      className="bg-amber-500"
      label="raporuna yeni cevap"
    />
  );
}

async function loadPendingLeaves(): Promise<number> {
  // Yönetici değilse 0 döner; hata olursa rozet görünmez
  return fetchPendingLeaveCount().catch(() => 0);
}

async function loadLeaveDecisions(): Promise<number> {
  return fetchUnseenLeaveDecisions().catch(() => 0);
}

/** İzinlerim: onaylanan / reddedilen ama henüz görülmemiş izinler */
function LeaveDecisionsBadge() {
  const count = usePolledCount(loadLeaveDecisions, [
    LEAVES_CHANGED_EVENT,
    LEAVES_SEEN_EVENT,
  ]);

  return (
    <CountBadge
      count={count}
      className="bg-emerald-500"
      label="sonuçlanan izin talebi"
    />
  );
}

function PendingLeavesBadge() {
  const count = usePolledCount(loadPendingLeaves, [LEAVES_CHANGED_EVENT]);

  return (
    <CountBadge
      count={count}
      className="bg-amber-500"
      label="onay bekleyen izin talebi"
    />
  );
}
async function loadNewVisits(): Promise<number> {
  // Yönetici değilse ya da hata olursa rozet görünmez
  return fetchUnreadVisitCount().catch(() => 0);
}

/** Müşteri ziyaret raporları: yöneticinin henüz açmadığı ziyaretler */
function NewVisitsBadge() {
  const count = usePolledCount(loadNewVisits, [VISITS_CHANGED_EVENT]);

  return (
    <CountBadge
      count={count}
      className="bg-sky-500"
      label="okunmamış müşteri ziyareti"
    />
  );
}

async function loadRequests(): Promise<number> {
  return fetchRequestBadgeCount().catch(() => 0);
}

/** Talepler: bana atanmış açık talepler ve (yöneticiye) atanmamış yeni talepler */
function RequestsBadge() {
  const count = usePolledCount(loadRequests, [REQUESTS_CHANGED_EVENT]);

  return (
    <CountBadge
      count={count}
      className="bg-sky-500"
      label="ilgilenmeniz gereken talep"
    />
  );
}

function CountBadge({
  count,
  className,
  label,
}: {
  count: number;
  className: string;
  label: string;
}) {
  if (count === 0) return null;

  return (
    <span className="ml-auto pl-1.5">
      <span
        className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] leading-none font-semibold text-white tabular-nums ${className}`}
      >
        {count > 99 ? "99+" : count}
      </span>
      <span className="sr-only"> {label}</span>
    </span>
  );
}
