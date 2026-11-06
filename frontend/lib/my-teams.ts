import { apiFetch } from "@/lib/api";

export type LeaveType = "ANNUAL" | "SICK" | "EXCUSE" | "DUTY" | "UNPAID" | "OTHER";
export type LeavePeriod = "FULL_DAY" | "MORNING" | "AFTERNOON" | "HOURS";

export const LEAVE_TYPES: { value: LeaveType; label: string }[] = [
  { value: "ANNUAL", label: "Yıllık izin" },
  { value: "SICK", label: "Raporlu" },
  { value: "EXCUSE", label: "Mazeret izni" },
  { value: "DUTY", label: "Görevli" },
  { value: "UNPAID", label: "Ücretsiz izin" },
  { value: "OTHER", label: "Diğer" },
];

export const LEAVE_PERIODS: { value: LeavePeriod; label: string }[] = [
  { value: "FULL_DAY", label: "Tam gün" },
  { value: "MORNING", label: "Öğleden önce" },
  { value: "AFTERNOON", label: "Öğleden sonra" },
  { value: "HOURS", label: "Saat aralığı" },
];

/** PENDING: yöneticide, MANAGER_APPROVED: son onayda (Admin) */
export type LeaveStatus =
  | "PENDING"
  | "MANAGER_APPROVED"
  | "APPROVED"
  | "REJECTED"
  | "CANCELLED";

export const LEAVE_STATUS_LABELS: Record<LeaveStatus, string> = {
  PENDING: "Yönetici onayında",
  MANAGER_APPROVED: "Son onayda",
  APPROVED: "Onaylandı",
  REJECTED: "Reddedildi",
  CANCELLED: "İptal edildi",
};

export type LeaveItem = {
  id: number;
  /** Seçilmemiş olabilir */
  type: LeaveType | null;
  status: LeaveStatus;
  /** İşaretliyse iş günü sayısı yıllık izinden düşülür */
  deductAnnual: boolean;
  /** İş günü (hafta sonu hariç; yarım gün 0,5; saatlik 0) */
  workDays: number;
  period: LeavePeriod;
  /** YYYY-AA-GG */
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  note: string | null;
};

/** Çalışanın kendi izin talebi */
export type LeaveRequestInput = {
  type?: LeaveType;
  period: LeavePeriod;
  startDate: string;
  endDate: string;
  startTime?: string;
  endTime?: string;
  note?: string;
  deductAnnual?: boolean;
};

/** Yöneticinin doğrudan izin girmesi */
export type LeaveInput = LeaveRequestInput & { userId: number };

export type MyTeamMember = {
  id: number;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string;
  /** O gün gönderdiği rapor sayısı */
  reportCount: number;
  /** O günkü son raporunun gönderilme zamanı */
  lastSubmittedAt: string | null;
  /** O güne denk gelen izni */
  leave: LeaveItem | null;
};

export type MyTeam = {
  /** -1: Yöneticiler, -2: Ekipsiz (yalnızca Admin'de) */
  id: number;
  name: string;
  members: MyTeamMember[];
};

export type MyTeamsOverview = {
  date: string;
  today: string;
  /** Bu ekrandaki kişiler için izin girilebilir mi */
  canManageLeaves: boolean;
  /** Görülebilen ekipler. Yönetici değilse boş. */
  teams: MyTeam[];
};

/** "10 Kas" */
function shortDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "short",
  });
}

/** "Yıllık izin · 10 Kas – 14 Kas", "Raporlu · öğleden sonra", "Mazeret · 14:00–16:00" */
export function leaveLabel(leave: LeaveItem): string {
  const type = leave.type ? leaveTypeLabel(leave.type) : "İzinli";

  switch (leave.period) {
    case "MORNING":
      return `${type} · öğleden önce`;
    case "AFTERNOON":
      return `${type} · öğleden sonra`;
    case "HOURS":
      return `${type} · ${leave.startTime}–${leave.endTime}`;
    default:
      return leave.startDate === leave.endDate
        ? type
        : `${type} · ${shortDate(leave.startDate)} – ${shortDate(leave.endDate)}`;
  }
}

/** Görülebilen ekipler, üyeleri, o gün rapor gönderip göndermedikleri ve izinleri */
export async function fetchMyTeams(date?: string): Promise<MyTeamsOverview> {
  const query = date ? `?date=${date}` : "";
  return apiFetch<MyTeamsOverview>(`/daily-reports/my-teams${query}`);
}

export async function createLeave(input: LeaveInput): Promise<LeaveItem> {
  const result = await apiFetch<{ leave: LeaveItem }>("/daily-reports/leaves", {
    method: "POST",
    body: JSON.stringify(input),
  });
  notifyLeavesChanged();
  return result.leave;
}

export async function deleteLeave(id: number): Promise<void> {
  await apiFetch<{ ok: true }>(`/daily-reports/leaves/${id}`, {
    method: "DELETE",
  });
}

/* ---------- İzinler sekmesi ---------- */

export type LeaveListItem = LeaveItem & {
  person: { id: number; firstName: string; lastName: string };
  /** Kişinin bugünkü ekipleri */
  teams: { id: number; name: string }[];
  /** İzni giren / talep eden */
  createdBy: { id: number; fullName: string };
  /** Onaylayan / reddeden */
  decidedBy: { id: number; fullName: string } | null;
  /** İlk aşamada onaylayan yönetici */
  managerApprovedBy: { id: number; fullName: string } | null;
  decisionNote: string | null;
  /** Sonuçlanma (onay / red / iptal) zamanı */
  decidedAt: string | null;
  /** Eklenen belgeler (sağlık raporu vb.); bağlantılar kısa sürelidir */
  attachments?: { id: number; fileName: string; size: number; url: string }[];
  /** İzinlerim'de: sonucu henüz görülmemişti (bildirim) */
  isNew?: boolean;
  /** Onay bekleyenlerde: kişinin kalan yıllık izni (hesaplanamazsa null) */
  annualRemaining?: number | null;
};

export type LeaveList = {
  from: string;
  to: string;
  today: string;
  canManage: boolean;
  /** Aralığa denk gelen onaylı ve bekleyen izinler */
  leaves: LeaveListItem[];
  /** Tarihten bağımsız, onay bekleyen bütün talepler */
  pending: LeaveListItem[];
};

/** Yıllık izin durumu (izin yılı işe giriş yıldönümünden başlar) */
export type AnnualBalance = {
  /** Kişi kartındaki işe başlama tarihi; yoksa hesap yapılamaz */
  startDate: string | null;
  serviceYears: number | null;
  entitled: number | null;
  used: number;
  pending: number;
  remaining: number | null;
  periodStart: string | null;
  periodEnd: string | null;
};

export type MyLeaves = {
  today: string;
  year: number;
  /** Bu yıl onaylanan ve yıllık izinden düşülen iş günü toplamı */
  usedAnnualDays: number;
  balance: AnnualBalance;
  leaves: LeaveListItem[];
};

/* ---------- Resmi tatiller ---------- */

export type LeaveHoliday = { date: string; name: string; half?: boolean };

let holidayCache: Promise<LeaveHoliday[]> | null = null;

/** Resmi tatiller (bir kez yüklenir) */
export function fetchHolidays(): Promise<LeaveHoliday[]> {
  holidayCache ??= apiFetch<{ holidays: LeaveHoliday[] }>(
    "/daily-reports/leaves/holidays",
  )
    .then((result) => result.holidays)
    .catch(() => {
      holidayCache = null;
      return [];
    });
  return holidayCache;
}

/**
 * İki tarih arasındaki iş günü (backend ile aynı hesap): hafta sonu ve
 * resmi tatil 0, arife 0,5. Aralıktaki tatilleri de döner.
 */
export function countWorkDays(
  from: string,
  to: string,
  holidays: LeaveHoliday[],
): { days: number; holidaysInRange: LeaveHoliday[] } {
  if (!from || !to || to < from) return { days: 0, holidaysInRange: [] };
  const map = new Map(holidays.map((item) => [item.date, item]));
  const holidaysInRange: LeaveHoliday[] = [];
  let days = 0;
  const end = new Date(`${to}T00:00:00Z`).getTime();
  for (
    let time = new Date(`${from}T00:00:00Z`).getTime();
    time <= end;
    time += 24 * 60 * 60 * 1000
  ) {
    const date = new Date(time).toISOString().slice(0, 10);
    const weekday = new Date(time).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const holiday = map.get(date);
    if (holiday) {
      holidaysInRange.push(holiday);
      days += holiday.half ? 0.5 : 0;
    } else {
      days += 1;
    }
  }
  return { days, holidaysInRange };
}

/** İzin talepleri değişince (talep, onay, iptal) menü rozetine haber vermek için */
export const LEAVES_CHANGED_EVENT = "leaves:changed";

/** Çalışan İzinlerim sayfasını açıp sonuçları gördü: menü rozeti yenilensin */
export const LEAVES_SEEN_EVENT = "leaves:seen";

function notifyLeavesChanged() {
  window.dispatchEvent(new Event(LEAVES_CHANGED_EVENT));
}

/** Tarih aralığına denk gelen izinler (Admin herkesinki, yönetici ekibininki) */
export async function fetchLeaves(from: string, to: string): Promise<LeaveList> {
  return apiFetch<LeaveList>(`/daily-reports/leaves?from=${from}&to=${to}`);
}

/** "10 Kas – 14 Kas" ya da "6 Kas" */
export function leaveDateRange(leave: LeaveItem): string {
  return leave.startDate === leave.endDate
    ? shortDate(leave.startDate)
    : `${shortDate(leave.startDate)} – ${shortDate(leave.endDate)}`;
}

/** "Tam gün", "Öğleden sonra", "14:00–16:00" */
export function leavePeriodLabel(leave: LeaveItem): string {
  if (leave.period === "HOURS") return `${leave.startTime}–${leave.endTime}`;
  return LEAVE_PERIODS.find((item) => item.value === leave.period)?.label ?? "";
}

export function leaveTypeLabel(type: LeaveType | null): string {
  if (!type) return "İzin";
  return LEAVE_TYPES.find((item) => item.value === type)?.label ?? "İzin";
}

/** "3 iş günü", "Yarım gün", "14:00–16:00" */
export function leaveDuration(leave: LeaveItem): string {
  if (leave.period === "HOURS") return `${leave.startTime}–${leave.endTime}`;
  if (leave.period !== "FULL_DAY") return "Yarım gün";
  return `${leave.workDays.toLocaleString("tr-TR")} iş günü`;
}

/* ---------- İzinlerim (çalışan) ---------- */

export async function fetchMyLeaves(): Promise<MyLeaves> {
  return apiFetch<MyLeaves>("/daily-reports/leaves/mine");
}

/** Kendin için izin talep et: yöneticin onaylayınca geçerli olur */
export async function requestLeave(input: LeaveRequestInput): Promise<LeaveItem> {
  const result = await apiFetch<{ leave: LeaveItem }>(
    "/daily-reports/leaves/request",
    { method: "POST", body: JSON.stringify(input) },
  );
  notifyLeavesChanged();
  return result.leave;
}

export async function cancelLeave(id: number): Promise<void> {
  await apiFetch<{ ok: true }>(`/daily-reports/leaves/${id}/cancel`, {
    method: "POST",
  });
  notifyLeavesChanged();
}

/* ---------- Onay (yönetici / Admin) ---------- */

export async function decideLeave(
  id: number,
  approve: boolean,
  note?: string,
): Promise<void> {
  await apiFetch<{ ok: true }>(`/daily-reports/leaves/${id}/decide`, {
    method: "POST",
    body: JSON.stringify({ approve, ...(note ? { note } : {}) }),
  });
  notifyLeavesChanged();
}

/** Onayımı bekleyen izin talebi sayısı (menü rozeti) */
/** İzne belge ekle (sağlık raporu vb.); en fazla 10 MB */
export async function uploadLeaveAttachment(leaveId: number, file: File): Promise<void> {
  const form = new FormData();
  form.append("file", file);
  await apiFetch<{ ok: true }>(`/daily-reports/leaves/${leaveId}/attachments`, {
    method: "POST",
    body: form,
  });
  notifyLeavesChanged();
}

export async function deleteLeaveAttachment(id: number): Promise<void> {
  await apiFetch<{ ok: true }>(`/daily-reports/leaves/attachments/${id}`, {
    method: "DELETE",
  });
  notifyLeavesChanged();
}

/** Sonuçlanmış ama henüz görülmemiş izinlerim (menü bildirimi) */
export async function fetchUnseenLeaveDecisions(): Promise<number> {
  const result = await apiFetch<{ count: number }>(
    "/daily-reports/leaves/mine/unseen-count",
  );
  return result.count;
}

export async function fetchPendingLeaveCount(): Promise<number> {
  const result = await apiFetch<{ count: number }>(
    "/daily-reports/leaves/pending-count",
  );
  return result.count;
}
