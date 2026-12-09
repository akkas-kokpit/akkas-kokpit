import type { KpiPeriodType } from "../generated/prisma/client.js";

/**
 * Performans dönem tipleri ve dönem uzunluğuna göre hedef oranlama.
 *
 * - Haftalık: seçilen günün haftası (Pazartesi–Pazar)
 * - Aylık / 3 Aylık / 6 Aylık / Yıllık: seçilen günün içinde olduğu takvim
 *   ayı, çeyreği, yarıyılı, yılı
 * - Özel: başlangıç ve bitiş elle seçilir (en fazla 366 gün)
 *
 * Aylık tanımlanan hedefler (ziyaret, teklif, adet tipi departman KPI'ları)
 * dönemin kaç aylık olduğuyla çarpılır: 3 aylık dönemde 3 katı, haftalıkta
 * yaklaşık dörtte biri.
 */

export const PERIOD_TYPES = [
  "WEEKLY",
  "MONTHLY",
  "QUARTERLY",
  "HALF_YEARLY",
  "YEARLY",
  "CUSTOM",
] as const satisfies readonly KpiPeriodType[];

export const PERIOD_TYPE_LABELS: Record<KpiPeriodType, string> = {
  WEEKLY: "Haftalık",
  MONTHLY: "Aylık",
  QUARTERLY: "3 Aylık",
  HALF_YEARLY: "6 Aylık",
  YEARLY: "Yıllık",
  CUSTOM: "Özel",
};

export const MAX_PERIOD_DAYS = 366;

const TR_MONTHS = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];

const DAY_MS = 86_400_000;
/** Ortalama ay uzunluğu (gün) */
const AVERAGE_MONTH_DAYS = 365.25 / 12;

const utc = (year: number, monthIndex: number, day: number) =>
  new Date(Date.UTC(year, monthIndex, day));

/** "YYYY-MM-DD" → UTC gece yarısı; geçersizse null */
export function parseDay(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  return date;
}

export const dayCount = (start: Date, end: Date) =>
  Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1;

/** Tipe göre, verilen günü içeren dönemin başı ve sonu (Özel hariç) */
export function rangeFor(
  type: Exclude<KpiPeriodType, "CUSTOM">,
  anchor: Date,
): { startDate: Date; endDate: Date } {
  const year = anchor.getUTCFullYear();
  const month = anchor.getUTCMonth();
  switch (type) {
    case "WEEKLY": {
      // Pazartesi = 0
      const offset = (anchor.getUTCDay() + 6) % 7;
      const startDate = new Date(anchor.getTime() - offset * DAY_MS);
      return { startDate, endDate: new Date(startDate.getTime() + 6 * DAY_MS) };
    }
    case "MONTHLY":
      return { startDate: utc(year, month, 1), endDate: utc(year, month + 1, 0) };
    case "QUARTERLY": {
      const first = Math.floor(month / 3) * 3;
      return { startDate: utc(year, first, 1), endDate: utc(year, first + 3, 0) };
    }
    case "HALF_YEARLY": {
      const first = month < 6 ? 0 : 6;
      return { startDate: utc(year, first, 1), endDate: utc(year, first + 6, 0) };
    }
    case "YEARLY":
      return { startDate: utc(year, 0, 1), endDate: utc(year, 11, 31) };
  }
}

const short = (date: Date) =>
  `${date.getUTCDate()} ${TR_MONTHS[date.getUTCMonth()]}`;

/** ISO 8601 hafta numarası */
function isoWeek(date: Date) {
  const thursday = new Date(date.getTime() + (3 - ((date.getUTCDay() + 6) % 7)) * DAY_MS);
  const firstThursday = utc(thursday.getUTCFullYear(), 0, 4);
  return (
    1 +
    Math.round(
      ((thursday.getTime() - firstThursday.getTime()) / DAY_MS -
        3 +
        ((firstThursday.getUTCDay() + 6) % 7)) /
        7,
    )
  );
}

/** Dönemin ekranda görünen adı */
export function nameFor(type: KpiPeriodType, startDate: Date, endDate: Date): string {
  const year = startDate.getUTCFullYear();
  const month = startDate.getUTCMonth();
  switch (type) {
    case "WEEKLY": {
      const range =
        startDate.getUTCMonth() === endDate.getUTCMonth()
          ? `${startDate.getUTCDate()}–${short(endDate)}`
          : `${short(startDate)} – ${short(endDate)}`;
      return `${isoWeek(startDate)}. Hafta · ${range} ${endDate.getUTCFullYear()}`;
    }
    case "MONTHLY":
      return `${TR_MONTHS[month]} ${year}`;
    case "QUARTERLY":
      return `${year} ${Math.floor(month / 3) + 1}. Çeyrek (${TR_MONTHS[month]}–${TR_MONTHS[month + 2]})`;
    case "HALF_YEARLY":
      return `${year} ${month < 6 ? 1 : 2}. Yarıyıl (${TR_MONTHS[month]}–${TR_MONTHS[month + 5]})`;
    case "YEARLY":
      return `${year} Yılı`;
    case "CUSTOM": {
      const sameYear = year === endDate.getUTCFullYear();
      return `${sameYear ? short(startDate) : `${short(startDate)} ${year}`} – ${short(endDate)} ${endDate.getUTCFullYear()}`;
    }
  }
}

/**
 * Dönem kaç aylık? Tam takvim aylarını kapsıyorsa ay sayısı (3 aylık = 3),
 * değilse gün sayısı / ortalama ay uzunluğu (haftalık ≈ 0,23).
 */
export function monthFactor(period: { startDate: Date; endDate: Date }): number {
  const { startDate, endDate } = period;
  const nextDay = new Date(endDate.getTime() + DAY_MS);
  if (startDate.getUTCDate() === 1 && nextDay.getUTCDate() === 1) {
    return (
      (nextDay.getUTCFullYear() - startDate.getUTCFullYear()) * 12 +
      nextDay.getUTCMonth() -
      startDate.getUTCMonth()
    );
  }
  return Math.round((dayCount(startDate, endDate) / AVERAGE_MONTH_DAYS) * 1000) / 1000;
}

/** Aylık hedefi dönemin uzunluğuna çevirir (2 ondalık) */
export const scaleMonthly = (monthly: number, period: { startDate: Date; endDate: Date }) =>
  Math.round(monthly * monthFactor(period) * 100) / 100;
