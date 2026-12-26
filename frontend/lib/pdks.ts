
import { apiFetch } from "./api";

// PDKS hareket türleri
export type PdksEventType =
  | "CLOCK_IN"
  | "BREAK_START"
  | "BREAK_END"
  | "CLOCK_OUT";

// Mesai durumu
export type PdksStatus =
  | "NOT_WORKING"
  | "WORKING"
  | "ON_BREAK";

// Mesai oturumu durumu
export type PdksSessionStatus =
  | "ACTIVE"
  | "COMPLETED";

// Tek bir mesai veya mola hareketi
export type PdksEvent = {
  id: number;
  sessionId: number;
  type: PdksEventType;
  occurredAt: string;
  locationStatus?: PdksLocationStatus | null;
  /** Hareketin ait olduğu mesai uzaktan mı */
  isRemote?: boolean;
};

// Mesai oturumu
export type PdksSession = {
  id: number;
  userId: number;
  startedAt: string;
  endedAt: string | null;
  status: PdksSessionStatus;
  createdAt: string;
  updatedAt: string;
  events: PdksEvent[];
};

export type PdksShiftInfo = {
  name: string | null;
  startTime: string | null;
  endTime: string | null;
};

// Günlük PDKS özeti
export type PdksToday = {
  date: string;
  serverTime: string;
  status: PdksStatus;
  activeSessionId: number | null;
  activeSessionIsRemote: boolean;
  presence: PdksPresence | null;
  activeSessionIsOvertime?: boolean;
  approvedOvertimeSeconds?: number;
  dailyTargetMinutes: number;
  /** Kişi kartındaki mesai / vardiya bilgisi (girilmemişse alanlar null) */
  shift?: PdksShiftInfo;
  /** Çalışmanın sayılmaya başladığı an; mesai başlangıcından önceki giriş sayılmaz */
  countingStartsAt?: string;
  firstClockIn?: string | null;
  lastClockOut?: string | null;
  /** İlk girişin mesai başlangıcından kaç dk sonra olduğu (tolerans sonrası); 0 = geç değil */
  lateMinutes?: number;
  hasRemote?: boolean;
  holiday?: { date: string; name: string; half?: boolean } | null;
  /** Özel çalışma günü (ör. cumartesi mesaisi): o gün iş günü sayılır */
  specialDay?: { id: number; note: string | null; startTime: string | null; endTime: string | null; targetMinutes: number } | null;
  approvedLeaves?: { period: "FULL_DAY" | "MORNING" | "AFTERNOON" | "HOURS"; startTime: string | null; endTime: string | null }[];
  grossSeconds: number;
  breakSeconds: number;
  netSeconds: number;
  remainingSeconds: number;
  overtimeSeconds: number;
  events: PdksEvent[];
};

// Geçmiş mesai kaydı
export type PdksHistoryItem = PdksSession & {
  grossSeconds: number;
  breakSeconds: number;
  netSeconds: number;
};

// Sayfalı geçmiş kayıt yanıtı
export type PdksHistory = {
  items: PdksHistoryItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

// Backend yanıt formatı
type ApiResponse<T> = {
  data: T;
};

// Günlük PDKS bilgilerini getir
export async function getPdksToday(
  date?: string,
): Promise<PdksToday> {
  const query = date
    ? `?date=${encodeURIComponent(date)}`
    : "";

  const response = await apiFetch<ApiResponse<PdksToday>>(
    `/pdks/today${query}`,
  );

  return response.data;
}

export type PdksPresence = {
  requestedAt: string;
  expiresAt: string;
  confirmedAt: string | null;
  status: "PENDING" | "CONFIRMED" | "MISSED";
};

export async function recordPdksPresence(
  sessionId: number,
  requestedAt?: string,
): Promise<PdksPresence | null> {
  const response = await apiFetch<ApiResponse<PdksPresence | null>>("/pdks/presence", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId, requestedAt }),
  });
  return response.data;
}

// Mesai başlat
export async function pdksClockIn(): Promise<PdksSession> {
  // Aktivite takibi için konum alınmaz
  const response = await apiFetch<ApiResponse<PdksSession>>(
    "/pdks/clock-in",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    },
  );

  return response.data;
}

// Molaya çık
export async function pdksBreakStart(): Promise<PdksEvent> {
  const response = await apiFetch<ApiResponse<PdksEvent>>(
    "/pdks/break-start",
    {
      method: "POST",
    },
  );

  return response.data;
}

// Moladan dön
export async function pdksBreakEnd(): Promise<PdksEvent> {
  const response = await apiFetch<ApiResponse<PdksEvent>>(
    "/pdks/break-end",
    {
      method: "POST",
    },
  );

  return response.data;
}

// Mesai bitir
export async function pdksClockOut(): Promise<PdksSession> {
  // Aktivite takibi için konum alınmaz
  const response = await apiFetch<ApiResponse<PdksSession>>(
    "/pdks/clock-out",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    },
  );

  return response.data;
}

export type PdksLocationStatus = "INSIDE" | "OUTSIDE" | "UNVERIFIED";

export type PdksQrScanResult = {
  action: "CLOCK_IN" | "CLOCK_OUT";
  locationStatus: PdksLocationStatus;
  warning: string | null;
  session: PdksSession;
};

export async function pdksScanQr(input: {
  qrCode: string;
  expectedSessionId: number | null;
  latitude?: number;
  longitude?: number;
  accuracy?: number;
}): Promise<PdksQrScanResult> {
  const response = await apiFetch<ApiResponse<PdksQrScanResult>>(
    "/pdks/qr-scan",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );

  return response.data;
}

// Geçmiş mesai kayıtlarını getir
export async function getPdksHistory(
  page = 1,
  limit = 30,
): Promise<PdksHistory> {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });

  const response = await apiFetch<ApiResponse<PdksHistory>>(
    `/pdks/history?${params.toString()}`,
  );

  return response.data;
}

// Saniyeyi saat:dakika:saniye formatına çevir
export function formatPdksDuration(
  totalSeconds: number,
): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;

  return [
    hours,
    minutes,
    remainingSeconds,
  ]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
}

// ISO tarihini Türkiye saatine çevir
export function formatPdksTime(
  value: string | null | undefined,
): string {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return date.toLocaleTimeString("tr-TR", {
    timeZone: "Europe/Istanbul",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

// ISO tarihini Türkiye tarihine çevir
export function formatPdksDate(
  value: string | null | undefined,
): string {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return date.toLocaleDateString("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

// Bir personelin aylık mesai raporu (Tüm Personel Takibi > kişi)
export type PdksMonthDay = {
  date: string;
  /** 0 = Pazar … 6 = Cumartesi */
  weekday: number;
  holiday: { date: string; name: string; half?: boolean } | null;
  /** Özel çalışma günü (ör. cumartesi mesaisi): o gün iş günü; saat ve hedef buradan */
  special?: { startTime: string | null; endTime: string | null; targetMinutes: number; note: string | null } | null;
  /** Gelecek günler için null */
  report: PdksToday | null;
};

export type PdksMonthReport = {
  month: string;
  today: string;
  lateToleranceMinutes: number;
  /** Kişinin mesaisi (girilmemişse genel mesai) */
  shift: PdksShiftInfo;
  /** Kişinin günlük net hedefi (dk); gelecek iş günlerinin hesabında kullanılır */
  dailyTargetMinutes: number;
  employee: { id: number; firstName: string; lastName: string; departments: string[] };
  days: PdksMonthDay[];
};

export async function getPdksEmployeeMonth(userId: number, month: string): Promise<PdksMonthReport> {
  const response = await apiFetch<ApiResponse<PdksMonthReport>>(
    `/pdks/admin/employees/${userId}/month?month=${encodeURIComponent(month)}`,
  );
  return response.data;
}

/* ---------- Geç kalma uyarıları ("pdks:late-alerts" izni olanlar) ---------- */

export const LATE_ALERTS_HREF = "/csys/gec-kalma-uyarilari";
/** Uyarılar görülünce rozet hemen yenilensin */
export const LATE_ALERTS_CHANGED_EVENT = "pdks-late-alerts-changed";

export type PdksLateAlert = {
  id: number;
  weekStart: string;
  lateCount: number;
  days: { date: string; shiftStart: string; clockIn: string; minutes: number }[];
  createdAt: string;
  seenAt: string | null;
  employee: { id: number; firstName: string; lastName: string; departments: string[] };
};

export async function fetchUnseenLateAlertCount(): Promise<number> {
  const result = await apiFetch<{ count: number }>("/pdks/late-alerts/unseen-count");
  return result.count;
}

export async function fetchLateAlerts(): Promise<PdksLateAlert[]> {
  const result = await apiFetch<ApiResponse<PdksLateAlert[]>>("/pdks/late-alerts");
  return result.data;
}

/** Geç Kalma Uyarıları sayfası açılınca hepsi görüldü sayılır */
export async function markLateAlertsSeen(): Promise<void> {
  await apiFetch("/pdks/late-alerts/seen", { method: "POST" });
  if (typeof window !== "undefined") window.dispatchEvent(new Event(LATE_ALERTS_CHANGED_EVENT));
}

/** 80 → "1 sa 20 dk" */
export function formatLateMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h ? `${h} sa ` : ""}${m ? `${m} dk` : ""}`.trim() || "0 dk";
}

/* ---------- Mesai Takvimi (kişi × gün) ---------- */

export type PdksCalendarDayKind =
  | "COMPLETE" | "INCOMPLETE" | "ABSENT" | "LEAVE" | "OFF" | "EXTRA" | "IN_PROGRESS" | "NOT_STARTED";

export type PdksCalendarDay = {
  kind: PdksCalendarDayKind;
  netSeconds: number;
  /** O günün izin düşülmüş hedefi; hafta sonu / tatil / tam gün izinde 0 */
  targetSeconds: number;
  lateMinutes: number;
  remote: boolean;
  leave: string | null;
  /** Özel çalışma günü (ör. cumartesi mesaisi): o günün saati, ör. "09:00–14:00" */
  special?: string | null;
};

export type PdksCalendar = {
  month: string;
  today: string;
  lateToleranceMinutes: number;
  holidays: { date: string; name: string; half: boolean }[];
  /** ALL: herkes, TEAM: yalnız yönetilen ekipler */
  scope: "ALL" | "TEAM";
  people: {
    id: number;
    firstName: string;
    lastName: string;
    departments: string[];
    shift: PdksShiftInfo;
    /** Gelecek günler yok */
    days: Record<string, PdksCalendarDay>;
  }[];
};

export async function getPdksCalendar(month: string): Promise<PdksCalendar> {
  const response = await apiFetch<ApiResponse<PdksCalendar>>(
    `/pdks/admin/calendar?month=${encodeURIComponent(month)}`,
  );
  return response.data;
}

/** Bir personelin bir günü (Mesai Takvimi'nde hücreye basınca) */
export async function getPdksEmployeeDay(userId: number, date: string): Promise<PdksToday> {
  const response = await apiFetch<ApiResponse<PdksToday>>(
    `/pdks/admin/employees/${userId}/today?date=${encodeURIComponent(date)}`,
  );
  return response.data;
}

/** Geç kalan herkes: bir kişinin bir günü (Geç Kalma Uyarıları sayfası) */
export type PdksLateArrival = {
  date: string;
  weekStart: string;
  shiftStart: string;
  clockIn: string;
  minutes: number;
  employee: { id: number; firstName: string; lastName: string; departments: string[] };
};

/** from–to aralığında (en çok 70 gün) geç kalınan günler; weeklyLimit'i aşan hafta uyarı sayılır */
export async function fetchLateArrivals(from: string, to: string): Promise<{ weeklyLimit: number; items: PdksLateArrival[] }> {
  const response = await apiFetch<ApiResponse<{ weeklyLimit: number; items: PdksLateArrival[] }>>(
    `/pdks/late-alerts/arrivals?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );
  return response.data;
}
