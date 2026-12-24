import { API_URL, ApiError, apiFetch } from "@/lib/api";
import type {
  AssignmentEndReason,
  AssignmentKind,
  PersonSummary,
} from "@/lib/assignments";
import { clearSession, getAccessToken } from "@/lib/auth-storage";
import type { VehicleUsage } from "@/lib/vehicles";

type VehicleSummary = { id: number; plate: string; brandModel: string };

export type ReportVehicle = VehicleSummary & {
  usageType: VehicleUsage;
  isActive: boolean;
};

export type UsageSegment = {
  assignmentId: number;
  kind: AssignmentKind;
  user: PersonSummary;
  startedAt: string;
  endedAt: string | null;
  /** Rapor aralığına (gün / hafta) kırpılmış dönem */
  from: string;
  to: string;
  usedMinutes: number;
  isOngoing: boolean;
  isPlanned: boolean;
  endReason: AssignmentEndReason | null;
  endedBy: PersonSummary | null;
  owner: PersonSummary | null;
  /**
   * Araçla birlikte giden ilave kişiler (sabit araçta o güne ait olanlar dahil).
   * until doluysa kişi o ana kadar araçtaydı, sonra çıkarıldı.
   */
  passengers?: (PersonSummary & { until?: string | null })[];
  note: string | null;
  description: string | null;
};

export type CancelledItem = {
  assignmentId: number;
  kind: AssignmentKind;
  vehicle: VehicleSummary;
  user: PersonSummary;
  startedAt: string;
  endedAt: string | null;
  cancelledAt: string;
  cancelledBy: PersonSummary | null;
  reason: string | null;
};

export type ActivityItem = {
  id: number;
  at: string;
  actor: PersonSummary;
  type: "CREATED" | "UPDATED" | "ENDED" | "CANCELLED";
  vehicle: VehicleSummary;
  user: PersonSummary;
  description: string;
};

export type VehicleUsageRow = {
  vehicle: ReportVehicle;
  segments: UsageSegment[];
  usedMinutes: number;
  workMinutes: number;
  utilization: number | null;
};

/**
 * Kişinin bir gün şahsi araçla ya da toplu taşımayla girdiği kayıtlar.
 * Aynı gün aynı ulaşımla birden çok kayıt varsa açıklamalar birleştirilir.
 */
export type OwnTransportItem = {
  date: string;
  user: PersonSummary;
  mode: "PERSONAL_VEHICLE" | "PUBLIC_TRANSPORT";
  /** Şahsi aracın plakası (toplu taşımada boş) */
  plate: string | null;
  description: string | null;
  /** O gün atanmış ama kullanılmamış şirket aracının plakası */
  unusedPlate: string | null;
};

/**
 * Kişi o gün şirket aracıyla hiç kayıt girmeyip şahsi araç / toplu taşıma
 * seçtiyse aracı kullanmamıştır. Araçta not ya da ilave kişi varsa yine görünür.
 */
export function isUnusedSegment(
  segment: UsageSegment,
  own: OwnTransportItem[],
): boolean {
  return (
    own.some((item) => item.unusedPlate) &&
    !segment.description?.trim() &&
    !segment.note?.trim() &&
    (segment.passengers ?? []).length === 0
  );
}

export type DailyReport = {
  date: string;
  generatedAt: string;
  vehicles: VehicleUsageRow[];
  unusedVehicles: ReportVehicle[];
  /** Şahsi araç ve toplu taşımayla girilen kayıtlar */
  ownTransport: OwnTransportItem[];
  cancellations: CancelledItem[];
  activity: ActivityItem[];
  totals: {
    vehicles: number;
    used: number;
    unused: number;
    cancellations: number;
    changes: number;
  };
};

export type WeeklyReport = {
  start: string;
  end: string;
  days: string[];
  generatedAt: string;
  vehicles: (VehicleUsageRow & {
    days: { date: string; segments: UsageSegment[]; usedMinutes: number }[];
  })[];
  people: { user: PersonSummary; poolMinutes: number; vehicles: string[] }[];
  /** Şahsi araç ve toplu taşımayla girilen kayıtlar */
  ownTransport: OwnTransportItem[];
  cancellations: CancelledItem[];
  activity: ActivityItem[];
  totals: {
    vehicles: number;
    used: number;
    cancellations: number;
    changes: number;
  };
};

export async function fetchDailyReport(date: string): Promise<DailyReport> {
  const result = await apiFetch<{ report: DailyReport }>(
    `/reports/vehicles/daily?${new URLSearchParams({ date })}`,
  );
  return result.report;
}

/** Yönetici notunun kaydedilmiş hâli */
export type DailyManagerNote = {
  id: number;
  assignmentId: number;
  reportDate: string;
  note: string;
  createdById: number;
  updatedById: number;
  createdAt: string;
  updatedAt: string;
};

/** Aracın not geçmişindeki bir kayıt */
export type NoteHistoryItem = {
  id: number;
  /** Notun ait olduğu gün (YYYY-MM-DD) */
  reportDate: string;
  /** Notun yazıldığı an */
  at: string;
  action: "CREATED" | "UPDATED" | "CLEARED";
  note: string;
  /** Aracın şu an geçerli notu mu? */
  isCurrent: boolean;
  /** Notu yazan */
  actor: PersonSummary;
  /** Notun ait olduğu atama */
  assignment: {
    id: number;
    kind: AssignmentKind;
    user: PersonSummary;
    startedAt: string;
    endedAt: string | null;
  };
};

/** Aracın tüm yönetici notları, en yeni üstte */
export async function fetchVehicleNoteHistory(
  vehicleId: number,
): Promise<NoteHistoryItem[]> {
  const result = await apiFetch<{ items: NoteHistoryItem[] }>(
    `/reports/vehicles/${vehicleId}/note-history`,
  );
  return result.items;
}

/**
 * Yönetici notu ekler, günceller veya boşaltır.
 * Bugün ve gelecek tarihlerde kullanılabilir.
 */
export async function updateDailyManagerNote(
  assignmentId: number,
  date: string,
  note: string,
): Promise<DailyManagerNote> {
  const result = await apiFetch<{ managerNote: DailyManagerNote }>(
    `/reports/vehicles/daily/assignments/${assignmentId}/manager-note`,
    {
      method: "PATCH",
      body: JSON.stringify({ date, note }),
    },
  );

  return result.managerNote;
}

export async function fetchWeeklyReport(start: string): Promise<WeeklyReport> {
  const result = await apiFetch<{ report: WeeklyReport }>(
    `/reports/vehicles/weekly?${new URLSearchParams({ start })}`,
  );
  return result.report;
}

/**
 * Raporu Excel olarak indirir. Dosya isteği de giriş anahtarı (token) gerektirdiği için
 * düz bir bağlantı yerine fetch ile alınıp tarayıcıya indirtilir.
 */
export async function downloadReport(
  kind: "daily" | "weekly",
  value: string,
): Promise<void> {
  const params = new URLSearchParams(
    kind === "daily" ? { date: value } : { start: value },
  );
  const token = getAccessToken();

  let response: Response;
  try {
    response = await fetch(
      `${API_URL}/reports/vehicles/${kind}/export?${params}`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
    );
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
  }

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(
      data?.message ?? "Rapor indirilemedi.",
      response.status,
      data?.code,
    );
  }

  const fileName =
    kind === "daily"
      ? `gunluk-arac-raporu-${value}.xlsx`
      : `haftalik-arac-raporu-${value}.xlsx`;

  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/* ---------- Arama ---------- */

function toSearchText(value: string): string {
  return value.toLocaleLowerCase("tr-TR").replace(/\s+/g, "");
}

/** Araç raporunda arama: kişi adı, plaka ya da "toplu taşıma" */
export function matchesReportSearch(
  name: string,
  plates: string[],
  query: string,
): boolean {
  const text = toSearchText(query);
  return !text || [name, ...plates].some((v) => toSearchText(v).includes(text));
}

/* ---------- Biçimlendirme ---------- */

/** İlave kişi: "Ayşe Yılmaz", çıkarıldıysa "Ayşe Yılmaz (çıkış 11:30)" */
export function passengerLabel(person: {
  firstName: string;
  lastName: string;
  until?: string | null;
}): string {
  const name = `${person.firstName} ${person.lastName}`;
  return person.until ? `${name} (çıkış ${formatClock(person.until)})` : name;
}

const timeFormatter = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  hour: "2-digit",
  minute: "2-digit",
});

/** "2026-10-14" gününün İstanbul'a göre başladığı an (ms) */
function dayStartMs(date: string): number {
  return Date.parse(`${date}T00:00:00+03:00`);
}

/** Gün içindeki dönem: "13:00–18:00", "08:00–24:00", gün boyuysa "tüm gün" */
export function rangeInDay(
  segment: { from: string; to: string },
  date: string,
): string {
  const dayStart = dayStartMs(date);
  const dayEnd = dayStart + 24 * 60 * 60 * 1000;
  const from = Math.max(Date.parse(segment.from), dayStart);
  const to = Math.min(Date.parse(segment.to), dayEnd);

  if (from === dayStart && to === dayEnd) return "tüm gün";

  const start = from === dayStart ? "00:00" : timeFormatter.format(from);
  const end = to === dayEnd ? "24:00" : timeFormatter.format(to);
  return `${start}–${end}`;
}

export function formatClock(iso: string): string {
  return timeFormatter.format(new Date(iso));
}

/** 135 → "2 sa 15 dk" */
export function formatMinutes(minutes: number): string {
  const total = Math.round(minutes);
  const hours = Math.floor(total / 60);
  const rest = total % 60;

  if (total === 0) return "—";
  if (hours === 0) return `${rest} dk`;
  if (rest === 0) return `${hours} sa`;
  return `${hours} sa ${rest} dk`;
}

export function formatPercent(value: number | null): string {
  return value === null ? "—" : `%${Math.round(value * 100)}`;
}