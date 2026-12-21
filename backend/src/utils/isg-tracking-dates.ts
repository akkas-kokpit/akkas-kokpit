/*
 * İSG Takip tarih yardımcıları. Tarihler veritabanında DATE (UTC gece yarısı)
 * olarak durur, API'de "YYYY-MM-DD" metni olarak gider.
 * Frontend karşılığı: frontend/lib/isg-tracking.ts (aynı kurallar)
 */

/** Bitişine bu kadar gün (ya da daha az) kalan kayıt "Yaklaşıyor" sayılır */
export const ISG_WARNING_DAYS = 30;

export type IsgDueStatus = "NONE" | "OK" | "SOON" | "OVERDUE";

const DAY_MS = 24 * 60 * 60 * 1000;

/** "YYYY-MM-DD" → Date (UTC gece yarısı) */
export function toDbDate(value: string): Date {
    return new Date(`${value}T00:00:00.000Z`);
}

/** Date → "YYYY-MM-DD" */
export function toDateString(value: Date): string {
    return value.toISOString().slice(0, 10);
}

export function toDateStringOrNull(value: Date | null): string | null {
    return value ? toDateString(value) : null;
}

/** Bugün, İstanbul saatiyle "YYYY-MM-DD" */
export function todayString(): string {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
}

/**
 * Tarihe ay ekler; ayın son gününü aşarsa ayın son gününe çeker
 * (31 Ocak + 1 ay = 28/29 Şubat).
 */
export function addMonths(value: string, months: number): string {
    const [year, month, day] = value.split("-").map(Number) as [number, number, number];
    const targetMonthIndex = month - 1 + months;
    const lastDay = new Date(Date.UTC(year, targetMonthIndex + 1, 0)).getUTCDate();
    return toDateString(new Date(Date.UTC(year, targetMonthIndex, Math.min(day, lastDay))));
}

/** Bugünden verilen tarihe kalan gün (geçmişse eksi) */
export function daysUntil(value: string, today = todayString()): number {
    return Math.round((toDbDate(value).getTime() - toDbDate(today).getTime()) / DAY_MS);
}

/** Bitiş / sonraki tarih durumu: boşsa NONE */
export function dueStatus(value: string | null, today = todayString()): IsgDueStatus {
    if (!value) return "NONE";
    const days = daysUntil(value, today);
    if (days < 0) return "OVERDUE";
    if (days <= ISG_WARNING_DAYS) return "SOON";
    return "OK";
}
