import { fromDateOnly } from "./istanbul-date.js";

const isLeapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/**
 * Verilen gün (YYYY-AA-GG) kişinin doğum günü mü; yalnız ay ve güne bakar.
 * 29 Şubat doğumlular, artık yıl olmayan yıllarda 28 Şubat'ta kutlanır.
 */
export function isBirthdayOn(birthDate: Date | null | undefined, day: string): boolean {
    if (!birthDate) return false;
    const born = fromDateOnly(birthDate).slice(5);
    const today = day.slice(5);
    if (born === today) return true;
    return born === "02-29" && today === "02-28" && !isLeapYear(Number(day.slice(0, 4)));
}
