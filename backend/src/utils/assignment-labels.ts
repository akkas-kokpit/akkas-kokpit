import type {
  AssignmentEndReasonValue,
  AssignmentKindValue,
} from "../types/assignment.js";
import type { VehicleUsageValue } from "../types/vehicle.js";

export const END_REASON_LABELS: Record<AssignmentEndReasonValue, string> = {
  ENDED_EARLY: "Erken bitirildi",
  HANDED_OVER: "Kalıcı olarak devredildi",
  LENT: "Geçici olarak verildi",
  TAKEN_FOR_DAY: "Bugünlük geri alındı",
  TAKEN_BACK: "Tamamen geri alındı",
};

export const KIND_LABELS: Record<AssignmentKindValue, string> = {
  REGULAR: "Normal",
  TEMPORARY: "Geçici",
};

export const USAGE_LABELS: Record<VehicleUsageValue, string> = {
  FIXED: "Sabit",
  POOL: "Değişken",
};

export function fullName(person: {
  firstName: string;
  lastName: string;
}): string {
  return `${person.firstName} ${person.lastName}`;
}

/** 135 → "2 sa 15 dk" */
export function formatMinutes(minutes: number): string {
  const total = Math.round(minutes);
  const hours = Math.floor(total / 60);
  const rest = total % 60;

  if (hours === 0) return `${rest} dk`;
  if (rest === 0) return `${hours} sa`;
  return `${hours} sa ${rest} dk`;
}
