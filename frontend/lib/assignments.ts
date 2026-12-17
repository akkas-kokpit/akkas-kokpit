import { apiFetch } from "@/lib/api";
import { addDays } from "@/lib/daily-entries";
import type { VehicleUsage } from "@/lib/vehicles";

/** Yaklaşan atamaları görmek için kaç gün ileriye bakılır */
export const LOOKAHEAD_DAYS = 60;

export type AssignmentStatus = "UPCOMING" | "ACTIVE" | "ENDED";

/** REGULAR: normal atama. TEMPORARY: sabit aracın geçici olarak başkasına verilmesi */
export type AssignmentKind = "REGULAR" | "TEMPORARY";

export type AssignmentEndReason =
  | "ENDED_EARLY"
  | "HANDED_OVER"
  | "LENT"
  | "TAKEN_FOR_DAY"
  | "TAKEN_BACK";

export const END_REASON_LABELS: Record<AssignmentEndReason, string> = {
  ENDED_EARLY: "Erken bitirildi",
  HANDED_OVER: "Kalıcı olarak devredildi",
  LENT: "Geçici olarak verildi",
  TAKEN_FOR_DAY: "Geçici geri alındı",
  TAKEN_BACK: "Tamamen geri alındı",
};

export type PersonSummary = { id: number; firstName: string; lastName: string };

export type Assignment = {
  id: number;
  kind: AssignmentKind;
  startedAt: string;
  endedAt: string | null;
  note: string | null;
  status: AssignmentStatus;
  endReason: AssignmentEndReason | null;
  vehicle: {
    id: number;
    plate: string;
    brandModel: string;
    usageType: VehicleUsage;
  };
  user: PersonSummary & { phone: string | null };
  assignedBy: PersonSummary;
  endedBy: PersonSummary | null;
  /** Geçici atamada aracın asıl sahibi (iadeden sonra araç ona döner) */
  owner: PersonSummary | null;
  /** Ne için gidildiği: ekipler (OSGB, KVK, Satış…). Seçilmediyse boş */
  teams?: { id: number; name: string }[];
  /** Araçla birlikte giden ilave kişiler */
  passengers?: PersonSummary[];
  /** Sabit araçta sadece seçili güne ait ilave kişiler (passengers içinde de var) */
  dayPassengerIds?: number[];
  /** Seçili günde araçta bulunmuş ama sonra çıkarılmış ilave kişiler ve çıkış anı */
  pastPassengers?: (PersonSummary & { until: string })[];
  /**
   * Sabit aracın sahibine dönüş kaydında: sahibin geri alınan önceki ataması.
   * Doluysa ve atama henüz başlamadıysa "Şimdi sahibine döndür" çıkar.
   */
  resumedFromId?: number | null;
  /** Dönüş kaydında: araç dönüşe kadar kullanılamaz (tamir, bakım, muayene) */
  vehicleUnavailable?: boolean;
  /** Atama bir araç talebi üzerine yapıldıysa talebin numarası */
  vehicleRequestId?: number | null;
  createdAt: string;
  updatedAt: string;
};

export type AssignmentInput = {
  vehicleId: number;
  userId: number;
  kind?: AssignmentKind;
  startedAt: string;
  endedAt: string | null;
  note: string | null;
  teamIds?: number[];
  /** İlave kişiler (aracı alan kişi dışında araçla gidenler) */
  passengerIds?: number[];
  vehicleRequestId?: number;
};

/**
 * Devam eden atamayı bitirme şekli:
 * "now" değişken araç ya da geçici atama, "for-day" / "permanent" sabit aracın sahibi.
 * "for-day" ekranda "Geçici geri al": araç seçilen dönüş gününün 08:00'inde sahibine döner.
 */
export type EndMode = "now" | "for-day" | "permanent";

export async function fetchAssignments(
  from: string,
  to: string,
): Promise<Assignment[]> {
  const params = new URLSearchParams({ from, to });
  const result = await apiFetch<{ assignments: Assignment[] }>(
    `/assignments?${params}`,
  );
  return result.assignments;
}

export type AssignmentManagerNote = {
  assignmentId: number;
  date: string;
  note: string | null;
};

/** Seçili güne ait güncel yönetici notunu getirir. */
export async function fetchAssignmentManagerNote(
  assignmentId: number,
  date: string,
): Promise<AssignmentManagerNote> {
  const params = new URLSearchParams({ date });

  const result = await apiFetch<{
    managerNote: AssignmentManagerNote;
  }>(`/assignments/${assignmentId}/manager-note?${params.toString()}`);

  return result.managerNote;
}

export async function createAssignment(
  input: AssignmentInput,
): Promise<{ assignment: Assignment; released: Assignment[] }> {
  return apiFetch("/assignments", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export type UpdateAssignmentInput = Partial<
  Omit<AssignmentInput, "vehicleId" | "kind">
> & {
  noteDate?: string;
  /** Sabit araçta: o güne ait ilave kişiler bu listeyle değiştirilir */
  dayPassengers?: { date: string; userIds: number[] };
};

export async function updateAssignment(
  id: number,
  input: UpdateAssignmentInput,
): Promise<Assignment> {
  const result = await apiFetch<{ assignment: Assignment }>(
    `/assignments/${id}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
    },
  );
  return result.assignment;
}

/**
 * Sahibine dönüş kaydını hemen başlatır ("Şimdi sahibine döndür"):
 * tamir erken biterse ya da kişi erken dönerse dönüş tarihini beklemeye gerek kalmaz.
 */
export async function returnToOwnerNow(id: number): Promise<Assignment> {
  const result = await apiFetch<{ assignment: Assignment }>(
    `/assignments/${id}/start-now`,
    { method: "POST" },
  );
  return result.assignment;
}

export type ReturnHoldInput = {
  /** Yeni dönüş günü "2026-12-22": araç o gün 08:00'de sahibine döner */
  returnDate?: string;
  /** Açıklama: "Tamirde", "İzinli" (null = sil) */
  reason?: string | null;
  /** Araç dönüşe kadar kimseye verilemez (tamir, bakım, muayene) */
  vehicleUnavailable?: boolean;
};

/** Bekleyen dönüş kaydını değiştirir: dönüş günü, açıklama, "araç kullanılamaz" */
export async function updateReturnHold(
  id: number,
  input: ReturnHoldInput,
): Promise<Assignment> {
  const result = await apiFetch<{ assignment: Assignment }>(
    `/assignments/${id}/return-hold`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
  return result.assignment;
}

/** Başlamamış atamayı iptal eder. Kayıt silinmez, raporda görünür. */
export async function cancelAssignment(
  id: number,
  reason: string | null,
): Promise<Assignment> {
  const result = await apiFetch<{ assignment: Assignment }>(
    `/assignments/${id}/cancel`,
    {
      method: "POST",
      body: JSON.stringify({ reason }),
    },
  );
  return result.assignment;
}

export type EndOptions = {
  /** Geçici geri almada dönüş günü ("2026-12-22"): araç o gün 08:00'de sahibine döner */
  returnDate?: string;
  /** Geçici geri almada kısa neden: "Tamirde", "İzinli" gibi */
  reason?: string | null;
  /** Geçici geri almada: araç dönüşe kadar kimseye verilemez (tamir, bakım, muayene) */
  vehicleUnavailable?: boolean;
};

/** Devam eden atamayı şimdi bitirir. Kullanılan süre kayıtlı kalır. */
export async function endAssignment(
  id: number,
  mode: EndMode = "now",
  options: EndOptions = {},
): Promise<Assignment> {
  const result = await apiFetch<{ assignment: Assignment }>(
    `/assignments/${id}/end`,
    {
      method: "POST",
      body: JSON.stringify({ mode, ...options }),
    },
  );
  return result.assignment;
}

/* ---------- Servis kayıtları (tamir, bakım, muayene) ---------- */

/** Araç serviste: bu sürede kimseye atanamaz. Atamadan bağımsızdır. */
export type ServiceHold = {
  id: number;
  vehicleId: number;
  startedAt: string;
  /** Planlanan dönüş; boşsa dönüş tarihi belli değil */
  expectedEndAt: string | null;
  /** "Servisten döndü" denince dolar */
  endedAt: string | null;
  reason: string | null;
  createdAt: string;
};

/** Servis kaydının bittiği an: dönüldüyse o an, yoksa planlanan dönüş (boşsa belli değil) */
export function serviceHoldEnd(hold: ServiceHold): string | null {
  return hold.endedAt ?? hold.expectedEndAt;
}

export async function fetchServiceHolds(
  from: string,
  to: string,
): Promise<ServiceHold[]> {
  const params = new URLSearchParams({ from, to });
  const result = await apiFetch<{ serviceHolds: ServiceHold[] }>(
    `/assignments/service-holds?${params}`,
  );
  return result.serviceHolds;
}

/** Aracı şimdiden itibaren servise alır. expectedReturnDate boşsa "belli değil". */
export async function createServiceHold(input: {
  vehicleId: number;
  expectedReturnDate: string | null;
  reason: string | null;
}): Promise<ServiceHold> {
  const result = await apiFetch<{ serviceHold: ServiceHold }>(
    "/assignments/service-holds",
    { method: "POST", body: JSON.stringify(input) },
  );
  return result.serviceHold;
}

/** "Servisten döndü": kilit hemen kalkar, kayıt silinmez */
export async function endServiceHold(id: number): Promise<ServiceHold> {
  const result = await apiFetch<{ serviceHold: ServiceHold }>(
    `/assignments/service-holds/${id}/end`,
    { method: "POST" },
  );
  return result.serviceHold;
}

/* ---------- Tarih ve saat (her zaman İstanbul saati) ---------- */

// Türkiye 2016'dan beri yaz saati uygulamıyor, fark sabit UTC+3.
const OFFSET = "+03:00";

const dateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const timeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Istanbul",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "2026-10-14" + "08:30" → "2026-10-14T08:30:00+03:00" */
export function toIso(date: string, time: string): string {
  return `${date}T${time}:00${OFFSET}`;
}

/** ISO zamanı İstanbul'a göre { date: "2026-10-14", time: "08:30" } olarak böler */
export function splitIso(value: string | Date): { date: string; time: string } {
  const instant = typeof value === "string" ? new Date(value) : value;
  return {
    date: dateFormatter.format(instant),
    time: timeFormatter.format(instant),
  };
}

export function todayInIstanbul(): string {
  return dateFormatter.format(new Date());
}

export function dayRange(date: string): { from: string; to: string } {
  return { from: toIso(date, "00:00"), to: toIso(addDays(date, 1), "00:00") };
}

/** "13.10 08:30" */
export function formatShort(value: string | Date): string {
  const instant = typeof value === "string" ? new Date(value) : value;
  return instant.toLocaleString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul",
  });
}

export function statusOf(
  assignment: { startedAt: string; endedAt: string | null },
  now: Date,
): AssignmentStatus {
  if (new Date(assignment.startedAt) > now) return "UPCOMING";
  if (assignment.endedAt && new Date(assignment.endedAt) <= now) return "ENDED";
  return "ACTIVE";
}

/** Seçili günde ise sadece saat, değilse tarih + saat */
export function rangeLabel(assignment: Assignment, date: string): string {
  const start = splitIso(assignment.startedAt);
  const startText =
    start.date === date ? start.time : formatShort(assignment.startedAt);

  if (!assignment.endedAt) {
    return `${startText} – süresiz`;
  }

  const end = splitIso(assignment.endedAt);
  const endText =
    end.date === date ? end.time : formatShort(assignment.endedAt);

  return `${startText} – ${endText}`;
}

export function fullName(person: { firstName: string; lastName: string }) {
  return `${person.firstName} ${person.lastName}`;
}