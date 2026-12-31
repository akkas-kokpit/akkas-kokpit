"use client";

import {
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";

import {
  fetchUnreadCount,
  fetchUnreadReplies,
  REPLIES_CHANGED_EVENT,
  REPORTS_CHANGED_EVENT,
} from "@/lib/work-reports";
import {
  fetchLeaveInfoCount,
  fetchPendingLeaveCount,
  fetchUnseenLeaveDecisions,
  LEAVE_INFO_SEEN_EVENT,
  LEAVES_CHANGED_EVENT,
  LEAVES_SEEN_EVENT,
} from "@/lib/my-teams";
import {
  fetchRequestBadgeCount,
  REQUEST_SEEN_EVENT,
  REQUESTS_CHANGED_EVENT,
} from "@/lib/requests";
import {
  fetchProjectBadgeCount,
  PROJECTS_CHANGED_EVENT,
} from "@/lib/projects";
import {
  fetchWorkTaskBadgeCount,
  WORK_TASKS_CHANGED_EVENT,
} from "@/lib/work-tasks";
import {
  fetchUnreadVisitCount,
  fetchUnsentDays,
  VISITS_CHANGED_EVENT,
} from "@/lib/sales-visits";
import {
  fetchPendingVehicleRequestCount,
  fetchUnseenVehicleRequestCount,
  VEHICLE_REQUESTS_CHANGED_EVENT,
} from "@/lib/vehicle-requests";
import {
  fetchExpectedVisitCount,
  fetchUnseenArrivalCount,
  VISITORS_CHANGED_EVENT,
} from "@/lib/visitors";
import {
  fetchUnseenShipmentCount,
  fetchWaitingShipmentCount,
  SHIPMENTS_CHANGED_EVENT,
} from "@/lib/shipments";
import {
  CALL_REPORTS_HREF,
  CALLS_CHANGED_EVENT,
  fetchMyPendingCallCount,
  fetchPendingCallCount,
  fetchUnseenCallReports,
} from "@/lib/calls";
import {
  fetchVehicleAlerts,
  VEHICLE_RECORDS_CHANGED,
} from "@/lib/vehicle-records";
import { fetchPendingReplyCount, RECEIVABLES_CHANGED_EVENT } from "@/lib/receivables";
import {
  fetchUnseenLateAlertCount,
  LATE_ALERTS_CHANGED_EVENT,
  LATE_ALERTS_HREF,
} from "@/lib/pdks";

import { CHAT_CHANGED_EVENT, fetchChatUnreadCount } from "@/lib/chat";
import { fetchUnseenIsgPlanCount, ISG_PLANS_CHANGED_EVENT } from "@/lib/isg";
import {
  fetchUnseenKvkPlanCount,
  KVK_PLANS_CHANGED_EVENT,
} from "@/lib/kvk-calendar";
import { ALERT_DAYS } from "./screens/vehicles/vehicle-alerts-bell";

/** Sayıların yeniden kontrol edilme aralığı */
const POLL_MS = 60_000;
/** KİS okunmamış mesaj sayısının kontrol aralığı */
const CHAT_POLL_MS = 15_000;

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

/** İK: şirkette yeni onaylanan izinler ("X izinli"); yetkisi yoksa 0 */
async function loadLeaveInfo(): Promise<number> {
  return fetchLeaveInfoCount("all").catch(() => 0);
}

/** Yönetici: ekibinde yeni onaylanan izinler; İK'ya ve yönetici olmayana 0 */
async function loadTeamLeaveInfo(): Promise<number> {
  return fetchLeaveInfoCount("team").catch(() => 0);
}

/** Gelen araç talepleri: süresi geçmemiş bekleyen talepler (üst çubukta da kullanılır) */
export async function loadPendingVehicleRequests(): Promise<number> {
  return fetchPendingVehicleRequestCount().catch(() => 0);
}

/** Araç taleplerim: atanmış ya da reddedilmiş ama henüz görülmemiş talepler */
async function loadVehicleRequestDecisions(): Promise<number> {
  return fetchUnseenVehicleRequestCount().catch(() => 0);
}

/** Ziyaretçiler (resepsiyon): bugün beklenen, henüz gelmemiş ön kayıtlar */
async function loadExpectedVisitors(): Promise<number> {
  return fetchExpectedVisitCount().catch(() => 0);
}

/** Ziyaretçilerim: gelmiş ama henüz görülmemiş ziyaretçiler */
async function loadVisitorArrivals(): Promise<number> {
  return fetchUnseenArrivalCount().catch(() => 0);
}

/** Kargolar (resepsiyon): resepsiyonda alıcısını bekleyen gelen kargolar */
async function loadWaitingShipments(): Promise<number> {
  return fetchWaitingShipmentCount().catch(() => 0);
}

/** Kargolarım: gelmiş ama henüz görülmemiş kargolar */
async function loadShipmentArrivals(): Promise<number> {
  return fetchUnseenShipmentCount().catch(() => 0);
}
/** Gelen aramalar (resepsiyon): geri dönüş bekleyen aramalar */
async function loadPendingCalls(): Promise<number> {
  return fetchPendingCallCount().catch(() => 0);
}

/** Akşam raporu: raporun alıcısı sekmeyi açana kadar (alıcı değilse 0) */
async function loadCallReports(): Promise<number> {
  return fetchUnseenCallReports()
    .then((list) => list.length)
    .catch(() => 0);
}

/** Aramalarım: bana düşen, geri dönülmemiş aramalar */
async function loadMyPendingCalls(): Promise<number> {
  return fetchMyPendingCallCount().catch(() => 0);
}
async function loadNewVisits(): Promise<number> {
  return fetchUnreadVisitCount().catch(() => 0);
}

/** Müşteri Ziyaret Raporum: ziyaret girilip gönderilmemiş günler (yetkisi yoksa 0) */
async function loadUnsentVisitDays(): Promise<number> {
  return fetchUnsentDays()
    .then((days) => days.length)
    .catch(() => 0);
}

async function loadRequests(): Promise<number> {
  return fetchRequestBadgeCount().catch(() => 0);
}

/** İş Paketlerim: bana atanmış ya da açtığım açık iş paketlerinde görmediğim hareketler */
async function loadProjectTasks(): Promise<number> {
  return fetchProjectBadgeCount().catch(() => 0);
}

/** Görevlerim (Görev Yönetimi): atanan ya da atayan olduğum açık görevlerde görmediğim hareketler */
async function loadWorkTasks(): Promise<number> {
  return fetchWorkTaskBadgeCount().catch(() => 0);
}

/** 15 gün içinde biten poliçe, vergi, muayene (izni yoksa 0) */
async function loadVehicleAlerts(): Promise<number> {
  return fetchVehicleAlerts(ALERT_DAYS)
    .then((list) => list.length)
    .catch(() => 0);
}

/** Geç kalma uyarıları: adminlere gelen, görülmemiş (admin değilse backend 0 döner) */
async function loadLateAlerts(): Promise<number> {
  return fetchUnseenLateAlertCount().catch(() => 0);
}

/** KİS: okunmamış mesajlar */
async function loadUnreadChat(): Promise<number> {
  return fetchChatUnreadCount().catch(() => 0);
}

/** Cari Borçlar: işlenmemiş WhatsApp cevabı (yetkisi yoksa 0) */
async function loadPendingReceivableReplies(): Promise<number> {
  return fetchPendingReplyCount().catch(() => 0);
}

type BadgeDef = {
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
 * - Tüm izinler (İK): yeni onaylanan, henüz görülmemiş izinler ("X izinli")
 * - İzin Talepleri (yönetici): ekibinde yeni onaylanan izinler. Anahtardaki
 *   "?izinli=1" menüde rozet çıkmasın diye (menüde bekleyen talepler sayılır).
 * - Müşteri ziyaret raporları: yöneticinin henüz açmadığı ziyaretler
 * - Müşteri Ziyaret Raporum: ziyaret girilip "Günü kapat ve gönder" denmemiş
 *   günler (geçmiş günler hemen, bugün 18:30'dan sonra)
 * - Talepler: bana atanmış açık talepler (+ yöneticiye atanmamış yeni talepler)
 * - Görevlerim: bana atanmış ya da açtığım açık görevlerde görmediğim hareketler
 *   (yeni atama, yorum, durum değişikliği…)
 *   + ilgili olduğum taleplerdeki okunmamış yanıtlar
 * - Yaklaşanlar: 15 gün içinde biten poliçe, vergi, muayene
 * - KİS: okunmamış mesajlar
 * - Cari Borçlar: işlenmemiş WhatsApp cevabı olan numaralar (yetkisi olmayana 0)
 *
 * Bildirimler sayfası ve menüdeki "Bildirimler" toplamı da bu listeden beslenir:
 * buraya eklenen her kaynak orada kendiliğinden görünür.
 */
const BADGES: Record<string, BadgeDef> = {
  // İSG yöneticisi: uzmanların gönderip henüz açılmamış aylık planları
  "/isg/plan-takibi": {
    load: () => fetchUnseenIsgPlanCount().catch(() => 0),
    events: [ISG_PLANS_CHANGED_EVENT],
    className: "bg-teal-600",
    label: "yeni gönderilen ziyaret planı",
  },
  // KVK takvimlerini gören kişi: uzmanların gönderip henüz açılmamış aylık planları
  "/kvk-takvim": {
    load: () => fetchUnseenKvkPlanCount().catch(() => 0),
    events: [KVK_PLANS_CHANGED_EVENT],
    className: "bg-teal-600",
    label: "yeni gönderilen KVK planı",
  },
  "/kis": {
    load: loadUnreadChat,
    events: [CHAT_CHANGED_EVENT],
    className: "bg-emerald-500",
    label: "okunmamış mesaj",
  },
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
  "/tum-izinler": {
    load: loadLeaveInfo,
    events: [LEAVES_CHANGED_EVENT, LEAVE_INFO_SEEN_EVENT],
    className: "bg-sky-500",
    label: "izin bildirimi",
  },
  "/izin-talepleri?izinli=1": {
    load: loadTeamLeaveInfo,
    events: [LEAVES_CHANGED_EVENT, LEAVE_INFO_SEEN_EVENT],
    className: "bg-sky-500",
    label: "ekibinden izin bildirimi",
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
  "/satis-ziyaretlerim": {
    load: loadUnsentVisitDays,
    events: [VISITS_CHANGED_EVENT],
    className: "bg-rose-500",
    label: "günün ziyaretleri gönderilmedi",
  },
  "/talepler": {
    load: loadRequests,
    events: [REQUESTS_CHANGED_EVENT, REQUEST_SEEN_EVENT],
    className: "bg-sky-500",
    label: "ilgilenmeniz gereken talep ya da yeni yanıt",
  },
  "/gorevlerim": {
    load: loadProjectTasks,
    events: [PROJECTS_CHANGED_EVENT],
    className: "bg-sky-500",
    label: "iş paketinizde yeni hareket",
  },
  "/gorev-yonetimi/gorevlerim": {
    load: loadWorkTasks,
    events: [WORK_TASKS_CHANGED_EVENT],
    className: "bg-sky-500",
    label: "görevinizde yeni hareket",
  },
  "/ziyaretciler": {
    load: loadExpectedVisitors,
    events: [VISITORS_CHANGED_EVENT],
    className: "bg-sky-500",
    label: "bugün beklenen ziyaretçi",
  },
  "/ziyaretcilerim": {
    load: loadVisitorArrivals,
    events: [VISITORS_CHANGED_EVENT],
    className: "bg-emerald-500",
    label: "ziyaretçin geldi",
  },
  "/kargolar": {
    load: loadWaitingShipments,
    events: [SHIPMENTS_CHANGED_EVENT],
    className: "bg-sky-500",
    label: "resepsiyonda bekleyen kargo",
  },
  "/kargolarim": {
    load: loadShipmentArrivals,
    events: [SHIPMENTS_CHANGED_EVENT],
    className: "bg-emerald-500",
    label: "kargon geldi",
  },
  "/iletisim-merkezi": {
    load: loadPendingCalls,
    events: [CALLS_CHANGED_EVENT],
    className: "bg-amber-500",
    label: "geri dönüş bekleyen arama",
  },
  // Anahtardaki "?sekme=raporlar" menüde rozet çıkmasın diye; yalnız zil ve Bildirimler
  [CALL_REPORTS_HREF]: {
    load: loadCallReports,
    events: [CALLS_CHANGED_EVENT],
    className: "bg-sky-500",
    label: "yeni gelen arama raporu",
  },
  "/aramalarim": {
    load: loadMyPendingCalls,
    events: [CALLS_CHANGED_EVENT],
    className: "bg-amber-500",
    label: "geri dönmen gereken arama",
  },
  [LATE_ALERTS_HREF]: {
    load: loadLateAlerts,
    events: [LATE_ALERTS_CHANGED_EVENT],
    className: "bg-amber-500",
    label: "geç kalma uyarısı",
  },
  "/cari-borclar": {
    load: loadPendingReceivableReplies,
    events: [RECEIVABLES_CHANGED_EVENT],
    className: "bg-rose-500",
    label: "bekleyen WhatsApp cevabı",
  },
  "/arac-yaklasanlar": {
    load: loadVehicleAlerts,
    events: [VEHICLE_RECORDS_CHANGED],
    className: "bg-orange-500",
    label: "yaklaşan poliçe, vergi, muayene",
  },
};

/* ---------- Bildirimler: bütün kaynakların toplamı ---------- */

/** Bütün bildirimlerin toplandığı sayfa */
export const NOTIFICATIONS_HREF = "/bildirimler";

/** Bildirim kaynakları, BADGES'taki sırayla */
export const NOTIFICATION_SOURCES = Object.entries(BADGES).map(
  ([href, def]) => ({ href, label: def.label, className: def.className }),
);

type CountsSnapshot = {
  counts: Record<string, number>;
  total: number;
  /** İlk yükleme bitti mi */
  loaded: boolean;
};

const EMPTY_SNAPSHOT: CountsSnapshot = { counts: {}, total: 0, loaded: false };

/**
 * Bütün kaynakların sayıları tek yerde tutulur. Menü, üst çubuk ve Bildirimler
 * sayfası aynı anda açık olsa da istekler bir kez atılır.
 */
let countsSnapshot = EMPTY_SNAPSHOT;
const countsListeners = new Set<() => void>();
let stopCountsPolling: (() => void) | null = null;

async function refreshAllCounts() {
  const entries = await Promise.all(
    Object.entries(BADGES).map(async ([href, def]) => {
      // Biri hata verirse o kaynağın eski sayısı kalır, diğerleri etkilenmez
      const count = await def
        .load()
        .catch(() => countsSnapshot.counts[href] ?? 0);
      return [href, count] as const;
    }),
  );
  const counts = Object.fromEntries(entries);
  const total = entries.reduce((sum, [, count]) => sum + count, 0);
  countsSnapshot = { counts, total, loaded: true };
  countsListeners.forEach((listener) => listener());
}

function startCountsPolling() {
  function refreshIfVisible() {
    if (document.visibilityState === "visible") void refreshAllCounts();
  }
  const names = [...new Set(Object.values(BADGES).flatMap((d) => d.events))];

  void refreshAllCounts();
  const timer = window.setInterval(refreshIfVisible, POLL_MS);
  document.addEventListener("visibilitychange", refreshIfVisible);
  names.forEach((name) => window.addEventListener(name, refreshIfVisible));

  // KİS mesajları daha sık kontrol edilir; sayı değişince bütün rozetler yenilenir
  const chatTimer = window.setInterval(async () => {
    if (document.visibilityState !== "visible") return;
    const count = await fetchChatUnreadCount().catch(() => null);
    if (count !== null && count !== (countsSnapshot.counts["/kis"] ?? 0)) {
      void refreshAllCounts();
    }
  }, CHAT_POLL_MS);

  return () => {
    window.clearInterval(timer);
    window.clearInterval(chatTimer);
    document.removeEventListener("visibilitychange", refreshIfVisible);
    names.forEach((name) => window.removeEventListener(name, refreshIfVisible));
  };
}

function subscribeCounts(listener: () => void) {
  countsListeners.add(listener);
  if (countsListeners.size === 1) stopCountsPolling = startCountsPolling();
  return () => {
    countsListeners.delete(listener);
    if (countsListeners.size === 0) {
      stopCountsPolling?.();
      stopCountsPolling = null;
    }
  };
}

/** Bütün bildirim kaynaklarının sayıları ve toplamı */
export function useNotificationCounts(): CountsSnapshot {
  return useSyncExternalStore(
    subscribeCounts,
    () => countsSnapshot,
    () => EMPTY_SNAPSHOT,
  );
}

/** Menüdeki "Bildirimler" satırının rozeti: bütün bildirimlerin toplamı */
function TotalBadge({ compact }: { compact: boolean }) {
  const { total } = useNotificationCounts();
  return (
    <CountBadge
      count={total}
      className="bg-rose-500"
      label="bildirim"
      compact={compact}
    />
  );
}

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
  if (href === NOTIFICATIONS_HREF) return <TotalBadge compact={compact} />;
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
export function NavGroupBadge({
  hrefs,
  compact = false,
}: {
  hrefs: string[];
  compact?: boolean;
}) {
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
        compact={compact}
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

