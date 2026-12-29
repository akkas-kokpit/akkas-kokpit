import { apiFetch } from "@/lib/api";
import type { EntryPhoto } from "@/lib/entry-photos";
import type { VehicleSummary } from "@/lib/vehicles";

/** Sahaya nasıl çıkıldığı */
export type TransportMode =
  | "COMPANY_VEHICLE"
  | "PERSONAL_VEHICLE"
  | "PUBLIC_TRANSPORT";

/** Şirket aracı olmayan günde çalışanın seçebildikleri */
export type OwnTransportMode = Exclude<TransportMode, "COMPANY_VEHICLE">;

export const TRANSPORT_LABELS: Record<TransportMode, string> = {
  COMPANY_VEHICLE: "Şirket aracı",
  PERSONAL_VEHICLE: "Şahsi araç",
  PUBLIC_TRANSPORT: "Toplu taşıma",
};

export type PersonalVehicle = { plate: string; model: string | null };

export type DailyEntry = {
  id: number;
  entryDate: string;
  description: string;
  isLocked: boolean;
  createdAt: string;
  updatedAt: string;
  transportMode: TransportMode;
  /** Şirket aracıyla girilen kayıtta araç; diğerlerinde null */
  vehicle: VehicleSummary | null;
  /** Şahsi araçla girilen kayıtta plaka */
  personalPlate: string | null;
  photos: EntryPhoto[];
};

/** Kaydın yanında gösterilecek kısa ulaşım bilgisi: plaka ya da "Toplu taşıma" */
export function entryTransportText(entry: DailyEntry): string {
  if (entry.vehicle) return entry.vehicle.plate;
  if (entry.transportMode === "PERSONAL_VEHICLE") {
    return entry.personalPlate
      ? `Şahsi · ${entry.personalPlate}`
      : TRANSPORT_LABELS.PERSONAL_VEHICLE;
  }
  return TRANSPORT_LABELS[entry.transportMode];
}

export type MyDay = {
  date: string;
  today: string;
  isLocked: boolean;
  currentVehicle: VehicleSummary | null;
  /** Kişi profilindeki şahsi araç */
  personalVehicle: PersonalVehicle | null;
  entries: DailyEntry[];
};

export async function fetchMyDay(date?: string): Promise<MyDay> {
  const query = date ? `?date=${date}` : "";
  return apiFetch<MyDay>(`/daily-entries/me${query}`);
}

export async function fetchUpcoming(): Promise<DailyEntry[]> {
  const result = await apiFetch<{ entries: DailyEntry[] }>(
    "/daily-entries/me/upcoming",
  );
  return result.entries;
}

export async function createEntry(input: {
  entryDate: string;
  description: string;
  /** Gönderilmezse: atanmış araç varsa şirket aracı */
  transportMode?: TransportMode;
  personalPlate?: string | null;
}): Promise<DailyEntry> {
  const result = await apiFetch<{ entry: DailyEntry }>("/daily-entries", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return result.entry;
}

export async function updateEntry(
  id: number,
  input: { description: string },
): Promise<DailyEntry> {
  const result = await apiFetch<{ entry: DailyEntry }>(`/daily-entries/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return result.entry;
}

export async function deleteEntry(id: number): Promise<void> {
  await apiFetch<null>(`/daily-entries/${id}`, { method: "DELETE" });
}

/* ---------- "YYYY-MM-DD" tarih yardımcıları ---------- */

function toUtc(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

export function addDays(date: string, days: number): string {
  const value = toUtc(date);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** Haftanın pazartesisi */
export function startOfWeek(date: string): string {
  const weekday = toUtc(date).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}

function format(date: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: "UTC",
    ...options,
  }).format(toUtc(date));
}

/** "13 Ekim Salı" */
export function formatDayLong(date: string): string {
  return format(date, { day: "numeric", month: "long", weekday: "long" });
}

/** "Sal" */
export function formatWeekdayShort(date: string): string {
  return format(date, { weekday: "short" });
}

export function dayOfMonth(date: string): number {
  return toUtc(date).getUTCDate();
}

/** "12–18 Ekim 2026" ya da "29 Eylül – 5 Ekim 2026" */
export function formatWeekRange(weekStart: string): string {
  const weekEnd = addDays(weekStart, 6);
  const year = format(weekEnd, { year: "numeric" });
  const startMonth = format(weekStart, { month: "long" });
  const endMonth = format(weekEnd, { month: "long" });

  if (startMonth === endMonth) {
    return `${dayOfMonth(weekStart)}–${dayOfMonth(weekEnd)} ${endMonth} ${year}`;
  }

  return `${dayOfMonth(weekStart)} ${startMonth} – ${dayOfMonth(weekEnd)} ${endMonth} ${year}`;
}

export function relativeDayLabel(date: string, today: string): string | null {
  if (date === today) return "Bugün";
  if (date === addDays(today, 1)) return "Yarın";
  if (date === addDays(today, -1)) return "Dün";
  return null;
}

/** Kaydın girildiği saat, İstanbul saatine göre: "09:42" */
export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul",
  });
}