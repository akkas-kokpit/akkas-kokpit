/**
 * SGK istirahat raporu kuralları (çalışılmadığına dair bildirim):
 *
 * - Bildirim rapor bittikten sonra verilir: istirahatin son günü geçmeden
 *   "çalışmadı / çalıştı" onayı verilemez.
 * - Son gün: aylık beyan veren işverende raporun bittiği ayı izleyen ayın
 *   26'sı. Hafta sonuna ya da resmi tatile denk gelirse ilk iş gününe kayar.
 * - Hastalıkta 2 gün ve daha kısa raporlarda ödenek olmadığından bildirim
 *   aranmaz. İş kazası, meslek hastalığı ve analıkta 1 günlük rapor da onaylanır.
 *
 * Tarihler "YYYY-AA-GG" metni; saat dilimi derdi olmasın diye UTC gün olarak hesaplanır.
 */

import { LEAVE_HOLIDAYS } from "../../constants/leave-holidays.js";

const DAY = 86_400_000;

function parse(value: string) {
  return new Date(`${value}T00:00:00.000Z`);
}

function format(date: Date) {
  return date.toISOString().slice(0, 10);
}

/** Raporun gün sayısı (başlangıç ve bitiş dahil) */
export function reportDays(startDate: string, endDate: string) {
  return Math.round((parse(endDate).getTime() - parse(startDate).getTime()) / DAY) + 1;
}

/** Bu rapor için işverenin bildirim vermesi gerekir mi? */
export function approvalRequired(caseType: string, days: number) {
  return !(caseType === "HASTALIK" && days <= 2);
}

function isWorkDay(date: Date) {
  const weekday = date.getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  const holiday = LEAVE_HOLIDAYS.get(format(date));
  return !holiday || Boolean(holiday.half);
}

/** Bildirim için son gün: bitiş ayını izleyen ayın 26'sı, iş gününe kaydırılmış */
export function approvalDeadline(endDate: string) {
  const end = parse(endDate);
  let date = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 26));
  while (!isWorkDay(date)) date = new Date(date.getTime() + DAY);
  return format(date);
}

/** Onay verilebilir mi: istirahatin son günü geçti mi? */
export function canApproveOn(endDate: string, today: string) {
  return endDate < today;
}

/** İki gün arasındaki fark (b − a), gün olarak */
export function daysUntil(today: string, target: string) {
  return Math.round((parse(target).getTime() - parse(today).getTime()) / DAY);
}

/** Son güne bu kadar ya da daha az gün kala uyarılır */
export const DEADLINE_WARN_DAYS = 7;

export type DeadlineState = "NOT_REQUIRED" | "WAITING" | "OK" | "SOON" | "OVERDUE";

/**
 * Onaylanmamış raporun durumu:
 * WAITING: rapor sürüyor (henüz onaylanamaz), SOON: son güne ≤ 7 gün, OVERDUE: son gün geçti.
 */
export function deadlineState(input: { caseType: string; startDate: string; endDate: string; today: string }): DeadlineState {
  if (!approvalRequired(input.caseType, reportDays(input.startDate, input.endDate))) return "NOT_REQUIRED";
  const left = daysUntil(input.today, approvalDeadline(input.endDate));
  if (left < 0) return "OVERDUE";
  if (!canApproveOn(input.endDate, input.today)) return "WAITING";
  return left <= DEADLINE_WARN_DAYS ? "SOON" : "OK";
}
