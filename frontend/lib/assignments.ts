import { apiFetch } from "@/lib/api";
import { addDays } from "@/lib/daily-entries";
import type { VehicleUsage } from "@/lib/vehicles";

export type AssignmentStatus = "UPCOMING" | "ACTIVE" | "ENDED";

type PersonSummary = { id: number; firstName: string; lastName: string };

export type Assignment = {
  id: number;
  startedAt: string;
  endedAt: string | null;
  note: string | null;
  status: AssignmentStatus;
  vehicle: {
    id: number;
    plate: string;
    brandModel: string;
    usageType: VehicleUsage;
  };
  user: PersonSummary & { phone: string | null };
  assignedBy: PersonSummary;
  createdAt: string;
  updatedAt: string;
};

export type AssignmentInput = {
  vehicleId: number;
  userId: number;
  startedAt: string;
  endedAt: string | null;
  note: string | null;
};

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

export async function createAssignment(
  input: AssignmentInput,
): Promise<{ assignment: Assignment; released: Assignment[] }> {
  return apiFetch("/assignments", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updateAssignment(
  id: number,
  input: Partial<Omit<AssignmentInput, "vehicleId">>,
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

export async function removeAssignment(
  id: number,
): Promise<"deleted" | "ended"> {
  const result = await apiFetch<{ result: "deleted" | "ended" }>(
    `/assignments/${id}`,
    {
      method: "DELETE",
    },
  );
  return result.result;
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
