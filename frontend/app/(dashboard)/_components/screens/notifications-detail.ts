import {
  fetchLeaveInfo,
  fetchLeaves,
  type LeaveInfoScope,
  fetchMyLeaves,
  LEAVE_STATUS_LABELS,
  leaveDateRange,
  leaveDuration,
  leaveTypeFullName,
  type LeaveListItem,
} from "@/lib/my-teams";
import {
  dueInfo,
  fetchRequests,
  fetchUnreadRequestReplies,
  isOpenStatus,
  type RequestListItem,
} from "@/lib/requests";
import { fetchUnsentDays, fetchVisits, shiftDate } from "@/lib/sales-visits";
import { fetchVehicleAlerts } from "@/lib/vehicle-records";
import { fetchLateAlerts, formatLateMinutes, LATE_ALERTS_HREF } from "@/lib/pdks";
import {
  fetchMyVehicleRequests,
  fetchVehicleRequests,
  VEHICLE_REQUEST_STATUS_LABELS,
  vehicleRequestRange,
} from "@/lib/vehicle-requests";
import {
  fetchMyRecentReports,
  fetchReportHistory,
  fetchReports,
  fetchUnreadReplies,
  type TeamReport,
} from "@/lib/work-reports";

import { fetchConversations, formatListTime } from "@/lib/chat";

import { fetchDayVisits, fetchMyVisits, visitDateTime } from "@/lib/visitors";
import { fetchMyShipments, fetchOpenShipments, waitingLabel } from "@/lib/shipments";
import {
  CALL_REPORTS_HREF,
  callerTitle,
  fetchDayCalls,
  fetchMyCalls,
  fetchUnseenCallReports,
} from "@/lib/calls";

import { fetchPendingReplies, REPLY_ACTION_LABELS } from "@/lib/receivables";

import { ALERT_DAYS } from "./vehicles/vehicle-alerts-bell";

/** Bildirimler sayfasında bir kaynağın altındaki tek satır */
export type NotificationDetail = {
  key: string;
  title: string;
  /** Satırın başında kalın, eş aralıklı yazı (plaka, talep no) */
  mono?: string;
  /** İkinci satır: tarih, kişi, tutar… */
  meta: string;
  /** Sağdaki etiket: "3 gün geçti", "Bekliyor", "2 yeni cevap" */
  tag?: string;
  tone: DetailTone;
  href: string;
};

export type DetailTone = "danger" | "warn" | "info" | "ok";

type Loader = (ctx: { meId: number | null }) => Promise<NotificationDetail[]>;

const dateKey = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul",
});

/** Bugün, İstanbul saatiyle "YYYY-AA-GG" */
function todayKey() {
  return dateKey.format(new Date());
}

/** Bir anın İstanbul'a göre günü ("YYYY-AA-GG") */
function todayKeyOf(value: string) {
  return dateKey.format(new Date(value));
}

/** "2026-11-26" → "26.11.2026" */
function dateLabel(value: string) {
  const [y, m, d] = value.slice(0, 10).split("-");
  return y && m && d ? `${d}.${m}.${y}` : value;
}

function fullName(person: { firstName: string; lastName: string }) {
  return `${person.firstName} ${person.lastName}`;
}

function join(parts: (string | null | undefined | false)[]) {
  return parts.filter(Boolean).join(" · ");
}

/* ---------- Araç ---------- */

const vehicleAlerts: Loader = async () => {
  const list = await fetchVehicleAlerts(ALERT_DAYS);
  return [...list]
    .sort((a, b) => a.daysLeft - b.daysLeft)
    .map((alert) => ({
      key: String(alert.id),
      title: alert.title,
      mono: alert.plate,
      meta: join([dateLabel(alert.dueDate), alert.detail]),
      tag:
        alert.daysLeft < 0
          ? `${-alert.daysLeft} gün geçti`
          : alert.daysLeft === 0
            ? "Bugün"
            : `${alert.daysLeft} gün`,
      tone: alert.daysLeft < 0 ? "danger" : "warn",
      href: `/araclar/${alert.vehicleId}`,
    }));
};

const pendingVehicleRequests: Loader = async () => {
  const list = await fetchVehicleRequests("pending");
  return list
    .filter((request) => request.status === "PENDING" && !request.isExpired)
    .sort((a, b) => a.startAt.localeCompare(b.startAt))
    .map((request) => ({
      key: String(request.id),
      title: join([fullName(request.requester), request.destination]),
      meta: join([vehicleRequestRange(request), request.note]),
      tag: "Bekliyor",
      tone: "warn",
      href: "/arac-talepleri",
    }));
};

const myVehicleRequestDecisions: Loader = async () => {
  const { requests } = await fetchMyVehicleRequests();
  return requests
    .filter((request) => request.isUnseen)
    .map((request) => ({
      key: String(request.id),
      title: request.destination,
      mono: request.assignment?.vehicle.plate,
      meta: join([
        vehicleRequestRange(request),
        request.assignment?.vehicle.brandModel,
        request.status === "REJECTED" && request.rejectReason,
      ]),
      tag: VEHICLE_REQUEST_STATUS_LABELS[request.status],
      tone: request.status === "ASSIGNED" ? "ok" : "danger",
      href: "/arac-taleplerim",
    }));
};

/* ---------- Raporlar ---------- */

/** Okunmamış sayısı son 7 günü kapsar */
const REPORT_DAYS = 7;

/** Cevabı olan eski raporu bulmak için en fazla kaç geçmiş sayfası açılır */
const MAX_HISTORY_PAGES = 8;

/**
 * Son 7 günün raporları (bugün + geçmiş sayfaları). wantedIds verilirse,
 * yeni cevabı olan daha eski raporlar bulunana kadar geriye gidilir.
 */
async function teamReports(wantedIds: number[]): Promise<{
  recent: TeamReport[];
  all: TeamReport[];
}> {
  const cutoff = shiftDate(todayKey(), -(REPORT_DAYS - 1));
  const overview = await fetchReports();
  const all = [...overview.reports];
  const missing = () => wantedIds.some((id) => !all.some((r) => r.id === id));

  let before: string | null = overview.date;
  for (
    let page = 0;
    page < MAX_HISTORY_PAGES && before && (before > cutoff || missing());
    page++
  ) {
    const history = await fetchReportHistory({ before });
    all.push(...history.reports);
    before = history.nextBefore;
  }
  return {
    recent: all.filter((report) => report.reportDate.slice(0, 10) >= cutoff),
    all,
  };
}

const inboxReports: Loader = async () => {
  const replies = await fetchUnreadReplies();
  const replyIds = replies.reports
    .filter((item) => !item.isMine)
    .map((item) => item.reportId);
  const { recent: reports, all } = await teamReports(replyIds);
  const byId = new Map(all.map((report) => [report.id, report]));
  const details: NotificationDetail[] = [];

  // Okunmamış raporlar: menüdeki sayıyla aynı kural (son 7 gün, okumadıklarım).
  // Admin herkesin raporunu görür ve sayısı da hepsini kapsar; diğerleri
  // yalnızca kendilerine gönderilenleri zaten alır. "Önemli" olanlar en üstte.
  const unread = reports
    .filter((report) => !report.isReadByMe)
    .sort((a, b) => Number(Boolean(b.isImportant)) - Number(Boolean(a.isImportant)));
  for (const report of unread) {
    details.push({
      key: `r${report.id}`,
      title: join([fullName(report.author), report.title]),
      meta: join([
        dateLabel(report.reportDate),
        report.isImportant && "Önemli",
        report.attachments.length > 0 && `${report.attachments.length} ek`,
      ]),
      tag: report.isImportant ? "Önemli · Okunmadı" : "Okunmadı",
      tone: report.isImportant ? "danger" : "info",
      href: "/reports",
    });
  }

  // Sana gönderilen raporlardaki yeni cevaplar
  for (const item of replies.reports) {
    if (item.isMine) continue;
    const report = byId.get(item.reportId);
    details.push({
      key: `c${item.reportId}`,
      title: report
        ? join([fullName(report.author), report.title])
        : `Rapor #${item.reportId}`,
      meta: report
        ? join([dateLabel(report.reportDate), "Rapordaki yazışma"])
        : "Rapordaki yazışma",
      tag: `${item.count} yeni cevap`,
      tone: "info",
      href: "/reports",
    });
  }
  return details;
};

const myReportReplies: Loader = async () => {
  const [replies, mine] = await Promise.all([
    fetchUnreadReplies(),
    fetchMyRecentReports(),
  ]);
  const byId = new Map(mine.map((report) => [report.id, report]));
  return replies.reports
    .filter((item) => item.isMine)
    .map((item) => {
      const report = byId.get(item.reportId);
      return {
        key: String(item.reportId),
        title: report?.title || `Rapor #${item.reportId}`,
        meta: report ? dateLabel(report.reportDate) : "Raporundaki yazışma",
        tag: `${item.count} yeni cevap`,
        tone: "warn" as const,
        // Doğrudan o raporu ve yazışmasını açar
        href: report
          ? `/my-report?tarih=${report.reportDate.slice(0, 10)}&rapor=${item.reportId}`
          : "/my-report",
      };
    });
};

/* ---------- İzinler ---------- */

function leaveDetail(
  leave: LeaveListItem | Omit<LeaveListItem, "workDays">,
  workDays: number | null,
  withPerson: boolean,
): Omit<NotificationDetail, "tag" | "tone" | "href"> {
  return {
    key: String(leave.id),
    title: withPerson
      ? join([fullName(leave.person), leaveTypeFullName(leave)])
      : leaveTypeFullName(leave),
    meta: join([
      leaveDateRange(leave),
      leaveDuration({ ...leave, workDays }),
      leave.note,
    ]),
  };
}

const pendingLeaves: Loader = async () => {
  const today = todayKey();
  // Admin / İK bütün şirketi görür; yöneticiye kendi ekibi yeter
  const list = await fetchLeaves(today, today, "all").catch(() =>
    fetchLeaves(today, today, "team"),
  );
  return list.pending
    .filter(
      (leave) =>
        leave.status === "PENDING" || leave.status === "MANAGER_APPROVED",
    )
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .map((leave) => ({
      ...leaveDetail(leave, leave.workDays, true),
      tag: LEAVE_STATUS_LABELS[leave.status],
      tone: "warn" as const,
      href: "/izin-talepleri",
    }));
};

export const myLeaveDecisions: Loader = async () => {
  const { leaves } = await fetchMyLeaves();
  return leaves
    .filter((leave) => leave.isNew)
    .map((leave) => ({
      ...leaveDetail(leave, leave.workDays, false),
      meta: join([
        leaveDateRange(leave),
        leaveDuration(leave),
        leave.decidedBy?.fullName,
        leave.decisionNote,
      ]),
      tag: LEAVE_STATUS_LABELS[leave.status],
      tone: leave.status === "APPROVED" ? ("ok" as const) : ("danger" as const),
      href: "/izinler",
    }));
};

/** Yeni onaylanan izinler ("X izinli"). Listeyi çekmek görüldü saymaz. */
const leaveInfo = (scope: LeaveInfoScope): Loader => async () => {
  const leaves = await fetchLeaveInfo(scope);
  const range = (from: string, to: string) =>
    from === to ? dateLabel(from) : `${dateLabel(from)} – ${dateLabel(to)}`;
  return leaves.map((leave) => {
    const href = scope === "all" ? "/tum-izinler" : "/izin-talepleri";
    if (leave.change === "CANCELLED") {
      return {
        key: `info-${leave.id}-cancel`,
        title: join([fullName(leave.person), "iznini iptal etti"]),
        meta: join([leave.typeLabel, range(leave.startDate, leave.endDate), "İşe geliyor"]),
        tag: "İptal",
        tone: "warn" as const,
        href,
      };
    }
    if (leave.change === "RETURNED") {
      return {
        key: `info-${leave.id}-return`,
        title: join([fullName(leave.person), "işe erken dönüyor"]),
        meta: join([
          leave.typeLabel,
          `İzin ${dateLabel(leave.endDate)} tarihinde bitiyor`,
          leave.originalEndDate ? `önceden ${dateLabel(leave.originalEndDate)}` : null,
        ]),
        tag: "Erken dönüş",
        tone: "warn" as const,
        href,
      };
    }
    return {
      key: `info-${leave.id}`,
      title: join([fullName(leave.person), leave.typeLabel]),
      meta: join([
        range(leave.startDate, leave.endDate),
        leaveDuration(leave),
        leave.decidedBy ? `Onaylayan: ${leave.decidedBy}` : null,
        leave.note,
      ]),
      tag: "İzinli",
      tone: "info" as const,
      href,
    };
  });
};

/* ---------- Satış ---------- */

/** Okunmamış ziyaretler bu kadar gün geriye kadar aranır */
const VISIT_DAYS = 60;

const unreadVisits: Loader = async () => {
  const today = todayKey();
  const visits = await fetchVisits(shiftDate(today, -VISIT_DAYS), today);
  return visits
    .filter((visit) => !visit.isRead)
    .sort((a, b) => b.visitedAt.localeCompare(a.visitedAt))
    .map((visit) => ({
      key: String(visit.id),
      title: visit.firmName,
      meta: join([
        fullName(visit.rep),
        dateLabel(visit.date),
        visit.contactName,
      ]),
      tag: "Okunmadı",
      tone: "info" as const,
      href: "/satis-ziyaretleri",
    }));
};

/** Kendi ziyaretlerim: girilmiş ama "Günü kapat ve gönder" denmemiş günler */
const unsentVisitDays: Loader = async () => {
  const today = todayKey();
  const days = await fetchUnsentDays();
  return days.map((day) => {
    const daysAgo = Math.round(
      (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day.date}T00:00:00Z`)) /
      86_400_000,
    );
    return {
      key: day.date,
      title: "Ziyaretleriniz bize ulaşmadı",
      meta: join([
        `${dateLabel(day.date)} · ${day.visitCount} ziyaret`,
        "\"Günü kapat ve gönder\"e tıklayarak iletin",
      ]),
      tag: daysAgo <= 0 ? "Bugün" : daysAgo === 1 ? "Dün" : `${daysAgo} gün önce`,
      tone: daysAgo <= 0 ? ("warn" as const) : ("danger" as const),
      href: `/satis-ziyaretlerim?tarih=${day.date}`,
    };
  });
};

/* ---------- Yazılım talepleri ---------- */

function requestDetail(
  item: RequestListItem,
  tag?: string,
): NotificationDetail {
  const due = dueInfo(item);
  return {
    key: String(item.id),
    title: item.title,
    mono: item.number,
    meta: join([fullName(item.requester), item.assignee ? null : "Atanmamış"]),
    tag: tag ?? due.label,
    tone:
      due.tone === "overdue" ? "danger" : due.tone === "soon" ? "warn" : "info",
    href: "/talepler",
  };
}

const myRequests: Loader = async () => {
  // Yeni yanıtlar: talebe tıklanınca açılır ve okunmuş sayılır
  const replies = await fetchUnreadRequestReplies().catch(() => []);
  const replyDetails: NotificationDetail[] = replies.map((item) => ({
    key: `yanit-${item.requestId}`,
    title: item.title,
    mono: item.number,
    meta: join([item.lastAuthor ? `${item.lastAuthor}: ${item.preview}` : item.preview]),
    tag: item.count > 1 ? `${item.count} yeni yanıt` : "Yeni yanıt",
    tone: "info" as const,
    href: `/talepler/${item.requestId}`,
  }));

  const assigned = await fetchRequests("assigned");
  const details = assigned.requests
    .filter((item) => isOpenStatus(item.status))
    .map((item) => requestDetail(item));

  // Yönetici: kimseye atanmamış yeni talepler de sayılıyor
  if (assigned.canManage) {
    const all = await fetchRequests("all");
    const seen = new Set(details.map((d) => d.key));
    for (const item of all.requests) {
      if (
        item.status === "NEW" &&
        !item.assignee &&
        !seen.has(String(item.id))
      ) {
        details.push(requestDetail(item, "Atanmamış"));
      }
    }
  }
  const sorted = details.sort((a, b) =>
    a.tone === b.tone
      ? 0
      : a.tone === "danger"
        ? -1
        : b.tone === "danger"
          ? 1
          : 0,
  );
  return [...replyDetails, ...sorted];
};

/**
 * Hangi kaynağın ayrıntısı nasıl çekilir (nav-badge.tsx'teki BADGES ile aynı adresler).
 * Burada olmayan kaynak sayfada yalnızca özet satırıyla görünür.
 */
/** Geç kalma uyarıları: görülmemiş olanlar (listeyi çekmek görüldü saymaz) */
async function lateAlerts(): Promise<NotificationDetail[]> {
  const alerts = await fetchLateAlerts();
  return alerts
    .filter((alert) => !alert.seenAt)
    .map((alert) => {
      const name = `${alert.employee.firstName} ${alert.employee.lastName}`;
      const total = alert.days.reduce((sum, day) => sum + day.minutes, 0);
      return {
        key: String(alert.id),
        title: `${name} bu hafta ${alert.lateCount}. kez geç kaldı`,
        meta: [alert.employee.departments.join(", "), `Toplam gecikme ${formatLateMinutes(total)}`]
          .filter(Boolean)
          .join(" · "),
        tag: `${alert.lateCount} kez`,
        tone: alert.lateCount >= 4 ? "danger" : "warn",
        href: LATE_ALERTS_HREF,
      };
    });
}

/** KİS: okunmamış mesajı olan sohbetler; tıklayınca o sohbet açılır */
const unreadChats: Loader = async () => {
  const items = await fetchConversations();
  return items
    // Sessize alınan sohbetler bildirimde görünmez
    .filter((item) => item.unreadCount > 0 && !item.muted)
    .map((item) => ({
      key: String(item.id),
      title: item.name,
      meta: [
        item.lastMessage?.preview,
        item.lastMessageAt ? formatListTime(item.lastMessageAt) : null,
      ]
        .filter(Boolean)
        .join(" · "),
      tag: `${item.unreadCount} yeni`,
      tone: "info",
      href: `/kis?sohbet=${item.id}`,
    }));
};

/* ---------- Resepsiyon ---------- */

/** Ziyaretçiler (resepsiyon): bugün beklenen, henüz gelmemiş ön kayıtlar */
const expectedVisitors: Loader = async () => {
  const today = todayKey();
  const { visits } = await fetchDayVisits(today);
  return visits
    .filter(
      (visit) =>
        visit.status === "EXPECTED" &&
        visit.expectedAt !== null &&
        todayKeyOf(visit.expectedAt) === today,
    )
    .sort((a, b) => (a.expectedAt ?? "").localeCompare(b.expectedAt ?? ""))
    .map((visit) => ({
      key: String(visit.id),
      title: join([visit.visitorName, visit.company]),
      meta: join([
        visit.expectedAt && visitDateTime(visit.expectedAt),
        `Ziyaret edilen: ${fullName(visit.host)}`,
        visit.room?.name,
      ]),
      tag: "Bekleniyor",
      tone: "info" as const,
      href: "/ziyaretciler",
    }));
};

/** Ziyaretçilerim: gelmiş ama henüz görülmemiş ziyaretçiler (listeyi çekmek görüldü saymaz) */
const myVisitorArrivals: Loader = async () => {
  const { visits } = await fetchMyVisits();
  return visits
    .filter((visit) => visit.status === "CHECKED_IN" && visit.isUnseen)
    .map((visit) => ({
      key: String(visit.id),
      title: join([visit.visitorName, visit.company]),
      meta: join([
        visit.checkedInAt && `Geldi: ${visitDateTime(visit.checkedInAt)}`,
        visit.location.name,
        visit.room?.name,
      ]),
      tag: "Geldi",
      tone: "ok" as const,
      href: "/ziyaretcilerim",
    }));
};

/** Kargolar (resepsiyon): alıcısını bekleyen gelen kargolar, en uzun bekleyen üstte */
const waitingShipments: Loader = async () => {
  const list = await fetchOpenShipments();
  return list
    .filter((item) => item.direction === "INCOMING" && item.status === "WAITING")
    .sort((a, b) => a.registeredAt.localeCompare(b.registeredAt))
    .map((item) => ({
      key: String(item.id),
      title: item.employee ? fullName(item.employee) : item.recipientName || "Alıcı belirtilmedi",
      mono: item.trackingNo ?? undefined,
      meta: join([item.carrier?.name, item.packageType.name, item.senderName]),
      tag: waitingLabel(item.waitingWorkDays) || "Bekliyor",
      tone: item.isOverdue ? ("danger" as const) : ("warn" as const),
      href: "/kargolar",
    }));
};

/** Kargolarım: gelmiş ama henüz görülmemiş kargolar (listeyi çekmek görüldü saymaz) */
const myShipmentArrivals: Loader = async () => {
  const { shipments } = await fetchMyShipments();
  return shipments
    .filter(
      (item) =>
        item.direction === "INCOMING" && item.status === "WAITING" && item.isUnseen,
    )
    .map((item) => ({
      key: String(item.id),
      title: join([item.senderName || "Kargo", item.carrier?.name]),
      mono: item.trackingNo ?? undefined,
      meta: join([item.packageType.name, item.location?.name, "Resepsiyondan alabilirsin"]),
      tag: "Geldi",
      tone: "ok" as const,
      href: "/kargolarim",
    }));
};

/** Gelen aramalar (resepsiyon): geri dönüş bekleyen aramalar, en eski üstte */
const pendingCalls: Loader = async () => {
  const calls = await fetchDayCalls();
  return calls
    .filter((call) => call.isCallbackPending)
    .sort((a, b) => a.calledAt.localeCompare(b.calledAt))
    .map((call) => ({
      key: String(call.id),
      title: callerTitle(call),
      meta: join([
        visitDateTime(call.calledAt),
        call.employee ? `Arayacak: ${fullName(call.employee)}` : "Resepsiyon arayacak",
        call.note,
      ]),
      tag: "Geri aranacak",
      tone: "warn" as const,
      href: "/iletisim-merkezi",
    }));
};

/** Akşam raporu: görülmemiş günlük gelen arama raporları */
const callReports: Loader = async () => {
  const reports = await fetchUnseenCallReports();
  return reports.map((report) => ({
    key: String(report.id),
    title: "Günlük gelen arama raporu",
    meta: join([
      dateLabel(report.date),
      report.callCount > 0 ? `${report.callCount} arama` : "Arama yok",
      report.callbackCount > 0 && `${report.callbackCount} geri aranacak`,
    ]),
    tag: "Yeni",
    tone: "info" as const,
    href: CALL_REPORTS_HREF,
  }));
};

/** Aramalarım: bana düşen, geri dönülmemiş aramalar (listeyi çekmek görüldü saymaz) */
const myPendingCalls: Loader = async () => {
  const { calls } = await fetchMyCalls();
  return calls
    .filter((call) => call.isCallbackPending)
    .sort((a, b) => a.calledAt.localeCompare(b.calledAt))
    .map((call) => ({
      key: String(call.id),
      title: callerTitle(call),
      mono: call.callerPhone ?? undefined,
      meta: join([visitDateTime(call.calledAt), call.note]),
      tag: call.isUnseen ? "Yeni" : "Geri aranacak",
      tone: call.isUnseen ? ("danger" as const) : ("warn" as const),
      href: "/aramalarim",
    }));
};

const replyTime = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});

/** Cari Borçlar: işlenmemiş WhatsApp cevapları */
async function pendingReceivableReplies(): Promise<NotificationDetail[]> {
  const items = await fetchPendingReplies();
  return items.map((r) => {
    const text = r.text ? `“${r.text.length > 80 ? `${r.text.slice(0, 80)}…` : r.text}”` : null;
    return {
      key: String(r.id),
      title: r.title ?? `+${r.phone}`,
      meta: [text, replyTime.format(new Date(r.receivedAt))].filter(Boolean).join(" · "),
      tag: r.action ? REPLY_ACTION_LABELS[r.action] : "Cevap bekliyor",
      tone: r.action === "PAID_CLAIM" ? "ok" : "warn",
      href: "/cari-borclar",
    };
  });
}

export const DETAIL_LOADERS: Record<string, Loader> = {
  "/cari-borclar": pendingReceivableReplies,
  [LATE_ALERTS_HREF]: lateAlerts,
  "/arac-yaklasanlar": vehicleAlerts,
  "/arac-talepleri": pendingVehicleRequests,
  "/arac-taleplerim": myVehicleRequestDecisions,
  "/reports": inboxReports,
  "/my-report": myReportReplies,
  "/izin-talepleri": pendingLeaves,
  "/tum-izinler": leaveInfo("all"),
  "/izin-talepleri?izinli=1": leaveInfo("team"),
  // "/izinler": myLeaveDecisions — kapalı: İzinlerim listesini çekmek
  // (/daily-reports/leaves/mine) sonuçları "görüldü" sayıyor olabilir; o zaman
  // bu sayfayı açmak İzinlerim bildirimini silerdi. Backend'de GET isteği
  // görüldü işaretlemiyorsa bu satırı açmak yeterli.
  "/satis-ziyaretleri": unreadVisits,
  "/satis-ziyaretlerim": unsentVisitDays,
  "/talepler": myRequests,
  "/kis": unreadChats,
  "/ziyaretciler": expectedVisitors,
  "/ziyaretcilerim": myVisitorArrivals,
  "/kargolar": waitingShipments,
  "/kargolarim": myShipmentArrivals,
  "/iletisim-merkezi": pendingCalls,
  [CALL_REPORTS_HREF]: callReports,
  "/aramalarim": myPendingCalls,
};

