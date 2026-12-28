import { API_URL, ApiError, apiFetch } from "@/lib/api";
import { clearSession, getAccessToken } from "@/lib/auth-storage";

export type LeaveType =
  | "ANNUAL"
  | "SICK"
  | "UNPAID"
  | "PART_TIME"
  | "MULTIPLE"
  | "OTHER_REASONS"
  | "ABSENCE"
  | "UNPAID_MATERNITY"
  | "OTHER_UNPAID"
  | "DISABLED_CHILD"
  | "EXCUSE"
  | "DUTY"
  | "OTHER";
export type LeavePeriod = "FULL_DAY" | "MORNING" | "AFTERNOON" | "HOURS";

/**
 * İzin türleri ve kodları (backend: constants/leave-codes.ts ile aynı).
 * halfDay: yarım gün girilebilir (yalnızca 00 ve 02).
 * legacy: eski tür; yeni izinde seçilemez, eski kayıtlarda adı görünür.
 */
export const LEAVE_TYPES: {
  value: LeaveType;
  code: string | null;
  label: string;
  halfDay?: boolean;
  legacy?: boolean;
}[] = [
  { value: "ANNUAL", code: "00", label: "00 – Senelik İzin", halfDay: true },
  { value: "SICK", code: "01", label: "01 – Rapor-İstirahat" },
  { value: "UNPAID", code: "02", label: "02 – Ücretsiz İzin", halfDay: true },
  { value: "PART_TIME", code: "06", label: "06 – Kısmi istihdam" },
  { value: "MULTIPLE", code: "12", label: "12 – Birden fazla" },
  { value: "OTHER_REASONS", code: "13", label: "13 – Diğer Nedenler" },
  { value: "ABSENCE", code: "15", label: "15 – Devamsızlık" },
  { value: "UNPAID_MATERNITY", code: "19", label: "19 – Ücretsiz Doğum İzni" },
  { value: "OTHER_UNPAID", code: "21", label: "21 – Diğer Ücretsiz İzin" },
  { value: "DISABLED_CHILD", code: null, label: "Engelli / Süreğen Hastalıklı Çocuk İzni (ücretli, yılda 10 gün)" },
  { value: "EXCUSE", code: null, label: "Mazeret izni (eski)", legacy: true },
  { value: "DUTY", code: null, label: "Görevli (eski)", legacy: true },
  { value: "OTHER", code: null, label: "Diğer (eski)", legacy: true },
];

/** Yeni izinde seçilebilen türler */
export const SELECTABLE_LEAVE_TYPES = LEAVE_TYPES.filter((item) => !item.legacy);

/** Açıklama yazmanın zorunlu olduğu türler */
export const NOTE_REQUIRED_TYPES: readonly LeaveType[] = [
  "UNPAID",
  "OTHER_REASONS",
  "OTHER_UNPAID",
];

/** Bu türde yarım gün girilebilir mi (00 Senelik, 02 Ücretsiz) */
export function allowsHalfDay(type: LeaveType | "" | null): boolean {
  return LEAVE_TYPES.find((item) => item.value === type)?.halfDay === true;
}

export const LEAVE_PERIODS: { value: LeavePeriod; label: string }[] = [
  { value: "FULL_DAY", label: "Tam gün" },
  { value: "MORNING", label: "Öğleden önce" },
  { value: "AFTERNOON", label: "Öğleden sonra" },
  { value: "HOURS", label: "Saat aralığı" },
];

/** Mazeret izninin nedeni */
export type ExcuseReason =
  | "MARRIAGE"
  | "DEATH"
  | "PATERNITY"
  | "ADOPTION"
  | "CHILD_CARE"
  | "OTHER";

/**
 * Mazeret izni nedenleri. days: kanundaki gün (4857 s. İş Kanunu Ek Madde 2).
 * "Diğer" dışındakiler ücretli izindir ve yıllık izinden düşülmez.
 */
export const EXCUSE_REASONS: {
  value: ExcuseReason;
  label: string;
  days: number | null;
  hint?: string;
  /** Artık seçilemez; yalnızca eski kayıtlarda adı görünsün diye duruyor */
  legacy?: boolean;
}[] = [
  { value: "MARRIAGE", label: "Evlilik", days: 3 },
  { value: "DEATH", label: "Yakın vefatı", days: 3, hint: "anne, baba, eş, kardeş, çocuk" },
  { value: "PATERNITY", label: "Babalık (eşin doğumu)", days: 10 },
  { value: "ADOPTION", label: "Evlat edinme", days: 3 },
  {
    value: "CHILD_CARE",
    label: "Engelli / süreğen hastalıklı çocuk",
    days: null,
    hint: "yılda toplam 10 güne kadar",
  },
  // Kanunda sayılmayan mazeret ücretli mazeret izni değildir: Ücretsiz izin / Diğer türü seçilir
  { value: "OTHER", label: "Diğer", days: null, legacy: true },
];

export function excuseReasonLabel(reason: ExcuseReason | null | undefined): string {
  return EXCUSE_REASONS.find((item) => item.value === reason)?.label ?? "";
}

/** PENDING: yöneticide, MANAGER_APPROVED: yöneticisi olmayanlarda Admin onayında */
export type LeaveStatus =
  | "PENDING"
  | "MANAGER_APPROVED"
  | "APPROVED"
  | "REJECTED"
  | "CANCELLED";

export const LEAVE_STATUS_LABELS: Record<LeaveStatus, string> = {
  PENDING: "Yönetici onayında",
  MANAGER_APPROVED: "Admin onayında",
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
  /** Doktor randevusu: hastane / muayene belgesi yüklenmesi beklenir */
  isDoctorVisit?: boolean;
  /** Mazeret izninin nedeni */
  excuseReason?: ExcuseReason | null;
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
  /** Doktor randevusu (raporlu hariç her izinde) */
  isDoctorVisit?: boolean;
  /** Mazeret izninin nedeni */
  excuseReason?: ExcuseReason;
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
  /** Ekibin yöneticisi (Yöneticiler ve Ekipsiz gruplarında yok) */
  manager: { id: number; fullName: string } | null;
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
  /** Çalışan onaylı iznini kendisi iptal etti ya da işe erken döndü (zaman) */
  ownerChangedAt?: string | null;
  /** Erken dönüşte iznin asıl bitiş tarihi (endDate artık dönüşten önceki gün) */
  originalEndDate?: string | null;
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
  /** Onay bekleyen mazeret izninde: bu talep hariç kullanılan ve kalan hak */
  excuseInfo?: ExcuseBalance | null;
  /** Gün sonu kontrolünden geçti, yıllık izinden düşüldü */
  realizedAt?: string | null;
  /** OK / CONFLICT / VALID / WORKED */
  attendanceStatus?: string | null;
  attendanceDetail?: string | null;
};

export type LeaveList = {
  from: string;
  to: string;
  today: string;
  canManage: boolean;
  /** Bütün şirketin izinlerini görebilir mi (Admin / İK) */
  canSeeAll?: boolean;
  /**
   * İzin iptal edebilir mi: ekip yöneticisi ya da yöneticisi olmayanların son
   * onaycısı. İK (yalnızca Tüm izinleri gör) iptal edemez. Eski backend
   * göndermezse canManage kullanılır.
   */
  canCancel?: boolean;
  /** Yönettiği bir ekip var mı ("Ekibim | Tüm şirket" anahtarı için) */
  hasTeam?: boolean;
  /** Aralığa denk gelen onaylı ve bekleyen izinler */
  leaves: LeaveListItem[];
  /** Tarihten bağımsız, onay bekleyen bütün talepler */
  pending: LeaveListItem[];
  /** İzinli günde PDKS kaydı çıkan, kararımı bekleyen izinler */
  attendanceConflicts?: LeaveListItem[];
};

/** Yıllık izin durumu (izin yılı işe giriş yıldönümünden başlar) */
export type AnnualBalance = {
  /** Kişi kartındaki işe başlama tarihi; yoksa hesap yapılamaz */
  startDate: string | null;
  serviceYears: number | null;
  entitled: number | null;
  used: number;
  pending: number;
  /** Onaylı ama günü henüz geçmemiş (kullanılan sayılmayan) */
  planned: number;
  /** Yeni talepte bakılan: kalan − planlanan */
  available: number | null;
  remaining: number | null;
  periodStart: string | null;
  periodEnd: string | null;
  /** Excel'den devir; varsa hak / kullanılan bu tarihten sonrası içindir */
  opening: { days: number; date: string; note: string | null } | null;
};

/** Kişi kartı › İzinler */
/** İzin hareketi: devir, eklenen kanuni hak, düşülen izin */
export type LeaveLedgerEntry = {
  date: string;
  kind: "OPENING" | "PERIOD" | "GRANT" | "LEAVE";
  title: string;
  /** Nasıl hesaplandığı */
  detail: string;
  change: number;
  /** Bu satırdan sonraki bakiye */
  balance: number;
  /** İleri tarihli onaylı izin */
  upcoming: boolean;
};

/** Kanuni mazeret izni hakkı: kullanılan ve kalan */
export type ExcuseBalance = {
  reason: string;
  label: string;
  /** EVENT: olay başına (takvim günü) · YEARLY: yılda toplam (iş günü) */
  kind: "EVENT" | "YEARLY";
  limit: number;
  used: number;
  remaining: number;
  note: string;
};

export type PersonLeaves = {
  today: string;
  balance: AnnualBalance;
  leaves: LeaveListItem[];
  /** Eskiden yeniye; son bakiye = kalan izin */
  ledger: LeaveLedgerEntry[];
  nextGrant: { date: string; days: number; title: string; detail: string } | null;
  /** Kanuni mazeret izni hakları */
  excuseBalances: ExcuseBalance[];
};

/** İzinlerim'de bir satır: gün bilgisi gizlenmiş olabilir (workDays null) */
export type MyLeaveItem = Omit<LeaveListItem, "workDays"> & { workDays: number | null };

/**
 * İzinlerim. Çalışan gün bilgilerini görmez (showDays false): o zaman
 * usedAnnualDays, balance, nextGrant null; ledger ve excuseBalances boş;
 * izinlerde workDays null gelir.
 */
export type MyLeaves = {
  today: string;
  year: number;
  /** Gün bilgileri (kalan / kullanılan / iş günü) gösterilsin mi */
  showDays: boolean;
  /** Bu yıl onaylanan ve yıllık izinden düşülen iş günü toplamı */
  usedAnnualDays: number | null;
  balance: AnnualBalance | null;
  leaves: MyLeaveItem[];
  /** Kalan iznin hareket dökümü (eskiden yeniye) */
  ledger: LeaveLedgerEntry[];
  nextGrant: PersonLeaves["nextGrant"];
  /** Kanuni mazeret izni hakları */
  excuseBalances: ExcuseBalance[];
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
export async function fetchLeaves(
  from: string,
  to: string,
  scope: "team" | "all" = "all",
): Promise<LeaveList> {
  return apiFetch<LeaveList>(
    `/daily-reports/leaves?from=${from}&to=${to}${scope === "team" ? "&scope=team" : ""}`,
  );
}

/** "10 Kas – 14 Kas" ya da "6 Kas" */
export function leaveDateRange(leave: Omit<LeaveItem, "workDays">): string {
  return leave.startDate === leave.endDate
    ? shortDate(leave.startDate)
    : `${shortDate(leave.startDate)} – ${shortDate(leave.endDate)}`;
}

/** "Tam gün", "Öğleden sonra", "14:00–16:00" */
export function leavePeriodLabel(leave: Omit<LeaveItem, "workDays">): string {
  if (leave.period === "HOURS") return `${leave.startTime}–${leave.endTime}`;
  return LEAVE_PERIODS.find((item) => item.value === leave.period)?.label ?? "";
}

export function leaveTypeLabel(type: LeaveType | null): string {
  if (!type) return "İzin";
  return LEAVE_TYPES.find((item) => item.value === type)?.label ?? "İzin";
}

/** "Mazeret izni · Evlilik" gibi; nedeni yoksa yalnızca tür */
export function leaveTypeFullLabel(leave: Omit<LeaveItem, "workDays">): string {
  const reason =
    leave.type === "EXCUSE" ? excuseReasonLabel(leave.excuseReason) : "";
  return reason ? `${leaveTypeLabel(leave.type)} · ${reason}` : leaveTypeLabel(leave.type);
}

/**
 * Kodsuz ad: "00 – Senelik İzin" → "Senelik İzin". Çalışanın gördüğü
 * yerlerde (talep formu, İzinlerim) kullanılır; kodlar yalnızca İK tarafında.
 */
export function leaveTypeName(type: LeaveType | null): string {
  return stripLeaveCode(leaveTypeLabel(type));
}

/** leaveTypeFullLabel'ın kodsuz hali */
export function leaveTypeFullName(leave: Omit<LeaveItem, "workDays">): string {
  return stripLeaveCode(leaveTypeFullLabel(leave));
}

function stripLeaveCode(label: string): string {
  return label.replace(/^\d{2} – /, "");
}

/** "3 iş günü", "Yarım gün", "14:00–16:00"; gün bilgisi gizliyse "Tam gün" */
export function leaveDuration(
  leave: Pick<LeaveItem, "period" | "startTime" | "endTime"> & { workDays: number | null },
): string {
  if (leave.period === "HOURS") return `${leave.startTime}–${leave.endTime}`;
  if (leave.period !== "FULL_DAY") return "Yarım gün";
  if (leave.workDays === null) return "Tam gün";
  return `${leave.workDays.toLocaleString("tr-TR")} iş günü`;
}

/** İzin talebinin en az kaç gün önceden yapılması beklenir (yalnızca uyarı) */
export const LEAVE_ADVANCE_DAYS = 2;

/**
 * Beklenen ama henüz yüklenmemiş belge: raporlu izinde istirahat raporu,
 * doktor randevusunda hastane / muayene belgesi. Beklenen bir şey yoksa null.
 */
export function missingDocument(leave: Omit<LeaveListItem, "workDays">): "Rapor" | "Belge" | null {
  if (leave.status === "CANCELLED" || leave.status === "REJECTED") return null;
  if ((leave.attachments?.length ?? 0) > 0) return null;
  if (leave.type === "SICK") return "Rapor";
  if (leave.isDoctorVisit) return "Belge";
  return null;
}

/** Belge bekleniyor mu? */
export function needsDoctorReport(leave: Omit<LeaveListItem, "workDays">): boolean {
  return missingDocument(leave) !== null;
}

/* ---------- İzinlerim (çalışan) ---------- */

export async function fetchMyLeaves(): Promise<MyLeaves> {
  return apiFetch<MyLeaves>("/daily-reports/leaves/mine");
}

/* ---------- Kişi kartı › İzinler ---------- */

export async function fetchPersonLeaves(userId: number): Promise<PersonLeaves> {
  return apiFetch<PersonLeaves>(`/daily-reports/leaves/person/${userId}`);
}

/** Excel'den devir; days null → devir kaldırılır */
export async function saveLeaveOpening(
  userId: number,
  input: { days: number | null; date: string | null; note: string | null },
): Promise<AnnualBalance> {
  const result = await apiFetch<{ balance: AnnualBalance }>(
    `/daily-reports/leaves/person/${userId}/opening`,
    { method: "PUT", body: JSON.stringify(input) },
  );
  return result.balance;
}

/** Kendin için izin talep et: yöneticin onaylayınca geçerli olur */
export async function requestLeave(
  input: LeaveRequestInput,
): Promise<Omit<LeaveItem, "workDays"> & { workDays: number | null }> {
  const result = await apiFetch<{
    leave: Omit<LeaveItem, "workDays"> & { workDays: number | null };
  }>(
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

/**
 * İşe erken dönüş: dönüş gününden itibaren kalan izin günleri iptal olur.
 * Dönüş iznin ilk günüyse izin tamamen iptal olur (cancelled: true).
 */
export async function returnToWork(
  id: number,
  returnDate: string,
): Promise<{ cancelled: boolean; endDate: string | null; workDays: number }> {
  const result = await apiFetch<{ cancelled: boolean; endDate: string | null; workDays: number }>(
    `/daily-reports/leaves/${id}/return`,
    { method: "POST", body: JSON.stringify({ returnDate }) },
  );
  notifyLeavesChanged();
  return result;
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

/** İzin durumu raporunu (.xlsx) indirir: Admin herkes, yönetici ekibi */
export async function downloadLeaveReport(): Promise<void> {
  let response: Response;
  try {
    const token = getAccessToken();
    response = await fetch(`${API_URL}/daily-reports/leaves/report.xlsx`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch {
    throw new ApiError(
      "Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.",
      0,
      "NETWORK_ERROR",
    );
  }

  if (response.status === 401) {
    clearSession();
    window.location.replace("/login");
    return;
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(data?.message ?? "Rapor indirilemedi.", response.status, data?.code);
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `izin-durumu-${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** İzinli günde PDKS kaydı: izin geçerli ya da çalıştı (izin iptal) */
export async function resolveAttendance(
  id: number,
  decision: "VALID" | "WORKED",
): Promise<void> {
  await apiFetch<{ ok: true }>(`/daily-reports/leaves/${id}/attendance`, {
    method: "POST",
    body: JSON.stringify({ decision }),
  });
  notifyLeavesChanged();
}

/**
 * Yıllık izinden ne zaman ve neden düşüldü (ya da ne zaman düşülecek).
 * Yıllık izinden düşmeyen izinler için null.
 */
export function annualDeductionNote(
  leave: LeaveListItem,
): { tone: "done" | "planned" | "check" | "returned"; text: string } | null {
  if (!leave.deductAnnual) return null;
  const days = `${leave.workDays.toLocaleString("tr-TR")} iş günü`;
  const date = (value: string) => {
    const [year, month, day] = value.slice(0, 10).split("-");
    return `${day}.${month}.${year}`;
  };

  if (leave.status === "CANCELLED" && leave.attendanceStatus === "WORKED") {
    return {
      tone: "returned",
      text: `PDKS kaydına göre o gün çalıştığın için izin iptal edildi; ${days} yıllık iznine iade edildi.`,
    };
  }
  if (leave.status !== "APPROVED") return null;

  if (leave.attendanceStatus === "CONFLICT") {
    return {
      tone: "check",
      text: "Kontrolde: izinli görünen günde PDKS kaydın var. Yöneticin karar verene kadar yıllık izninden düşülmedi.",
    };
  }

  if (leave.realizedAt) {
    const when = new Date(leave.realizedAt).toLocaleDateString("tr-TR");
    const why =
      leave.attendanceStatus === "VALID"
        ? "İzin günlerinde PDKS kaydın vardı; yöneticin izni geçerli saydı."
        : leave.attendanceDetail
          ? "İzin günü geçti (gün sonu kontrolü kurulmadan önceki izin)."
          : "İzin günü geçti ve o günlerde PDKS giriş kaydın bulunmadı.";
    return { tone: "done", text: `${when} tarihinde ${days} yıllık izninden düşüldü. ${why}` };
  }

  return {
    tone: "planned",
    text: `Planlı: ${date(leave.endDate)} geçip PDKS kontrolünden sonra ${days} yıllık izninden düşülecek. Şimdilik yalnızca kullanılabilir izninden ayrıldı.`,
  };
}

/** Durum yazısı: onaylı izinlerde planlı / kullanıldı / kontrolde ayrımı */
export function leaveStatusText(leave: Omit<LeaveListItem, "workDays">): string {
  if (leave.status !== "APPROVED") return LEAVE_STATUS_LABELS[leave.status];
  if (leave.attendanceStatus === "CONFLICT") return "Onaylandı · kontrolde";
  if (leave.realizedAt) return leave.deductAnnual ? "Kullanıldı" : "Gerçekleşti";
  return "Onaylandı · planlı";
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

/* ---------- Bildirim: yeni onaylanan izinler ("X izinli") ---------- */
// "all": İK (Tüm izinleri yönet) herkesi görür, Tüm İzinler açılınca görüldü.
// "team": yönetici kendi ekibini görür, İzin Talepleri açılınca görüldü.

export type LeaveInfoScope = "all" | "team";

/** Tüm İzinler açıldı: "X izinli" bildirimleri görüldü, rozet yenilensin */
export const LEAVE_INFO_SEEN_EVENT = "leaves:info-seen";

/** Yeni onaylanan bir izin (İK'nın ziline düşer) */
export type LeaveInfoItem = {
  id: number;
  person: { id: number; firstName: string; lastName: string };
  type: LeaveType | null;
  /** Kodsuz ad: "Senelik İzin" */
  typeLabel: string;
  period: LeavePeriod;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  workDays: number;
  note: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  /**
   * APPROVED: onaylandı · CANCELLED: çalışan iznini iptal etti ·
   * RETURNED: çalışan işe erken döndü (endDate yeni bitiş)
   */
  change?: "APPROVED" | "CANCELLED" | "RETURNED";
  /** Erken dönüşte iznin asıl bitiş tarihi */
  originalEndDate?: string | null;
  changedAt?: string | null;
};

/** Zil rozeti: görülmemiş yeni onaylı izin sayısı (yetkisi yoksa 0) */
export async function fetchLeaveInfoCount(scope: LeaveInfoScope): Promise<number> {
  const result = await apiFetch<{ count: number }>(
    `/daily-reports/leaves/info-count?scope=${scope}`,
  );
  return result.count;
}

/** Bildirimler sayfası: görülmemiş yeni onaylı izinler */
export async function fetchLeaveInfo(scope: LeaveInfoScope): Promise<LeaveInfoItem[]> {
  const result = await apiFetch<{ leaves: LeaveInfoItem[] }>(
    `/daily-reports/leaves/info?scope=${scope}`,
  );
  return result.leaves;
}

/** Sayfa açıldı: "X izinli" bildirimlerini görüldü say */
export async function markLeaveInfoSeen(scope: LeaveInfoScope): Promise<void> {
  await apiFetch(`/daily-reports/leaves/info/seen?scope=${scope}`, { method: "POST" });
  window.dispatchEvent(new Event(LEAVE_INFO_SEEN_EVENT));
}

export async function fetchPendingLeaveCount(): Promise<number> {
  const result = await apiFetch<{ count: number }>(
    "/daily-reports/leaves/pending-count",
  );
  return result.count;
}

/* ---------- Rapor takvimi ---------- */

export type ReportCalendarReport = {
  id: number;
  userId: number;
  reportDate: string;
  title: string;
  isImportant: boolean;
  submittedAt: string | null;
  /** Admin ya da raporun alıcısıysa açabilir */
  canOpen: boolean;
  isReadByMe: boolean;
};

export type ReportCalendar = {
  from: string;
  to: string;
  today: string;
  holidays: { date: string; name: string; half: boolean }[];
  teams: {
    id: number;
    name: string;
    manager: { id: number; fullName: string } | null;
    memberIds: number[];
  }[];
  people: { id: number; firstName: string; lastName: string }[];
  reports: ReportCalendarReport[];
  /** Onaylanmış izinler */
  leaves: (LeaveItem & { userId: number })[];
};

/** Kişiler × günler: kim hangi gün rapor gönderdi (en fazla 62 gün) */
export function fetchReportCalendar(
  from: string,
  to: string,
): Promise<ReportCalendar> {
  const params = new URLSearchParams({ from, to });
  return apiFetch<ReportCalendar>(`/daily-reports/calendar?${params}`);
}
