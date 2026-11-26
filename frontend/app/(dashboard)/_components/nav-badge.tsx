"use client";

import { useCallback, useEffect, useState } from "react";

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
import {
  fetchPendingVehicleRequestCount,
  fetchUnseenVehicleRequestCount,
  VEHICLE_REQUESTS_CHANGED_EVENT,
} from "@/lib/vehicle-requests";

/** Sayıların yeniden kontrol edilme aralığı */
const POLL_MS = 60_000;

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

/** Yönetici değilse 0 döner; hata olursa rozet görünmez */
async function loadPendingLeaves(): Promise<number> {
  return fetchPendingLeaveCount().catch(() => 0);
}

async function loadLeaveDecisions(): Promise<number> {
  return fetchUnseenLeaveDecisions().catch(() => 0);
}

/** Gelen araç talepleri: süresi geçmemiş bekleyen talepler (üst çubukta da kullanılır) */
export async function loadPendingVehicleRequests(): Promise<number> {
  return fetchPendingVehicleRequestCount().catch(() => 0);
}

/** Araç taleplerim: atanmış ya da reddedilmiş ama henüz görülmemiş talepler */
async function loadVehicleRequestDecisions(): Promise<number> {
  return fetchUnseenVehicleRequestCount().catch(() => 0);
}

async function loadNewVisits(): Promise<number> {
  return fetchUnreadVisitCount().catch(() => 0);
}

async function loadRequests(): Promise<number> {
  return fetchRequestBadgeCount().catch(() => 0);
}

export type BadgeDef = {
  load: () => Promise<number>;
  /** Bu olaylardan biri olunca sayı hemen yenilenir */
  events: string[];
  className: string;
  /** Ekran okuyucu için: "3 okunmamış rapor ve cevap" */
  label: string;
};

/**
 * Hangi menü bağlantısında hangi sayı gösterilir.
 * - Gelen raporlar: okunmamış raporlar + sana gönderilen raporlardaki yeni cevaplar
 * - Günlük raporum: kendi raporlarına gelen yeni cevaplar
 * - İzin talepleri: onayını bekleyen izin talepleri
 * - İzinlerim: sonuçlanmış ama henüz görülmemiş izinler
 * - Müşteri ziyaret raporları: yöneticinin henüz açmadığı ziyaretler
 * - Talepler: bana atanmış açık talepler (+ yöneticiye atanmamış yeni talepler)
 */
export const BADGES: Record<string, BadgeDef> = {
  "/reports": {
    load: loadInboxCount,
    events: [REPORTS_CHANGED_EVENT, REPLIES_CHANGED_EVENT],
    className: "bg-sky-500",
    label: "okunmamış rapor ve cevap",
  },
  "/my-report": {
    load: loadMyReplies,
    events: [REPLIES_CHANGED_EVENT],
    className: "bg-amber-500",
    label: "raporuna yeni cevap",
  },
  "/izin-talepleri": {
    load: loadPendingLeaves,
    events: [LEAVES_CHANGED_EVENT],
    className: "bg-amber-500",
    label: "onay bekleyen izin talebi",
  },
  "/arac-talepleri": {
    load: loadPendingVehicleRequests,
    events: [VEHICLE_REQUESTS_CHANGED_EVENT],
    className: "bg-sky-500",
    label: "bekleyen araç talebi",
  },
  "/arac-taleplerim": {
    load: loadVehicleRequestDecisions,
    events: [VEHICLE_REQUESTS_CHANGED_EVENT],
    className: "bg-emerald-500",
    label: "sonuçlanan araç talebi",
  },
  "/izinler": {
    load: loadLeaveDecisions,
    events: [LEAVES_CHANGED_EVENT, LEAVES_SEEN_EVENT],
    className: "bg-emerald-500",
    label: "sonuçlanan izin talebi",
  },
  "/satis-ziyaretleri": {
    load: loadNewVisits,
    events: [VISITS_CHANGED_EVENT],
    className: "bg-sky-500",
    label: "okunmamış müşteri ziyareti",
  },
  "/talepler": {
    load: loadRequests,
    events: [REQUESTS_CHANGED_EVENT],
    className: "bg-sky-500",
    label: "ilgilenmeniz gereken talep",
  },
};

/**
 * Menü bağlantısının yanındaki sayı rozeti. Sayısı olmayan bağlantılarda
 * hiçbir şey göstermez. compact: dar menüde simgenin köşesindeki nokta.
 */
export function NavBadge({
  href,
  compact = false,
}: {
  href: string;
  compact?: boolean;
}) {
  const def = BADGES[href];
  if (!def) return null;
  return <PolledBadge def={def} compact={compact} />;
}

function PolledBadge({ def, compact }: { def: BadgeDef; compact: boolean }) {
  const count = usePolledCount(def.load, def.events);

  return (
    <CountBadge
      count={count}
      className={def.className}
      label={def.label}
      compact={compact}
    />
  );
}

/**
 * Kapalı menü grubunun ("Günlük Raporlar", "İzinler") başlığındaki rozet:
 * içindeki sayfaların sayılarının toplamı. Böylece grup kapalıyken de
 * yeni bir şey olduğu görünür.
 */
export function NavGroupBadge({ hrefs }: { hrefs: string[] }) {
  const defs = hrefs.filter((href) => BADGES[href]);
  const [counts, setCounts] = useState<Record<string, number>>({});

  const total = defs.reduce((sum, href) => sum + (counts[href] ?? 0), 0);
  // Rozetin rengi: sayısı olan ilk sayfanın rengi
  const firstWithCount = defs.find((href) => (counts[href] ?? 0) > 0);

  // Sabit fonksiyon: her çizimde yeniden oluşmaz, böylece sonsuz döngü olmaz
  const report = useCallback((href: string, count: number) => {
    setCounts((current) =>
      current[href] === count ? current : { ...current, [href]: count },
    );
  }, []);

  return (
    <>
      {defs.map((href) => (
        <CountReporter
          key={href}
          href={href}
          def={BADGES[href]}
          onCount={report}
        />
      ))}
      <CountBadge
        count={total}
        className={
          firstWithCount ? BADGES[firstWithCount].className : "bg-amber-500"
        }
        label="yeni bildirim"
      />
    </>
  );
}

/** Ekrana bir şey çizmez; sayıyı üstteki gruba bildirir */
function CountReporter({
  href,
  def,
  onCount,
}: {
  href: string;
  def: BadgeDef;
  onCount: (href: string, count: number) => void;
}) {
  const count = usePolledCount(def.load, def.events);

  // Yalnızca sayı değişince bildirir
  useEffect(() => {
    onCount(href, count);
  }, [href, count, onCount]);

  return null;
}

/** Görünür sekmede belirli aralıklarla ve verilen olaylarda yenilenen sayı */
export function usePolledCount(
  load: () => Promise<number>,
  events: string[],
): number {
  return usePolledCountState(load, events) ?? 0;
}

/**
 * usePolledCount ile aynı; ilk sayı gelene kadar null döner.
 * Ana sayfa "yükleniyor" ile "bekleyen iş yok" durumunu ayırt etmek için kullanır.
 */
export function usePolledCountState(
  load: () => Promise<number>,
  events: string[],
): number | null {
  const [count, setCount] = useState<number | null>(null);
  const eventKey = events.join(",");

  useEffect(() => {
    let cancelled = false;

    async function refresh() {
      try {
        const value = await load();
        if (!cancelled) setCount(value);
      } catch {
        // Sayı alınamazsa rozet eski haliyle kalır, bir sonrakinde denenir.
        // İlk denemede hata olursa 0 sayılır; ekran "yükleniyor"da kalmaz.
        if (!cancelled) setCount((current) => current ?? 0);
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

function CountBadge({
  count,
  className,
  label,
  compact = false,
}: {
  count: number;
  className: string;
  label: string;
  compact?: boolean;
}) {
  if (count === 0) return null;

  if (compact) {
    return (
      <span
        className={`absolute top-1 right-1 size-2 rounded-full ring-2 ring-sidebar ${className}`}
      >
        <span className="sr-only">
          {" "}
          {count} {label}
        </span>
      </span>
    );
  }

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
