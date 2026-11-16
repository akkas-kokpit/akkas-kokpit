import { LEAVE_HOLIDAYS } from "../constants/leave-holidays.js";
import type { RequestPriority } from "../generated/prisma/client.js";

/** Aciliyete göre hedef sonuçlanma süresi (iş günü) */
export const REQUEST_SLA_DAYS: Record<RequestPriority, number> = {
  HIGH: 1,
  NORMAL: 3,
  LOW: 7,
};

const DAY_MS = 24 * 60 * 60 * 1000;

const istanbulDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const istanbulWeekday = new Intl.DateTimeFormat("en-US", {
  timeZone: "Europe/Istanbul",
  weekday: "short",
});

/** Hafta sonu ya da tam gün resmi tatil değilse iş günüdür (arifeler iş günü sayılır). */
function isBusinessDay(moment: Date): boolean {
  const weekday = istanbulWeekday.format(moment);
  if (weekday === "Sat" || weekday === "Sun") return false;

  const holiday = LEAVE_HOLIDAYS.get(istanbulDate.format(moment));
  return !holiday || holiday.half === true;
}

/**
 * Başlangıç anına iş günü ekler. Saat aynı kalır: pazartesi 14:30'da açılan
 * 1 iş günlük talebin hedefi salı 14:30'dur. Cuma açılan talep pazartesiye düşer.
 */
export function addBusinessDays(start: Date, days: number): Date {
  let moment = new Date(start.getTime());
  let added = 0;

  while (added < days) {
    moment = new Date(moment.getTime() + DAY_MS);
    if (isBusinessDay(moment)) added += 1;
  }

  return moment;
}

/** Hedef zaman: başlangıçtan itibaren aciliyetin iş günü kadar sonrası */
export function computeDueAt(start: Date, priority: RequestPriority): Date {
  return addBusinessDays(start, REQUEST_SLA_DAYS[priority]);
}

/** Talep hâlâ açık mı (sonuçlanmamış)? */
export function isOpenStatus(status: string): boolean {
  return status === "NEW" || status === "IN_PROGRESS";
}

/** "TLP-2026-0147" */
export function requestNumber(id: number, createdAt: Date): string {
  const year = istanbulDate.format(createdAt).slice(0, 4);
  return `TLP-${year}-${String(id).padStart(4, "0")}`;
}
