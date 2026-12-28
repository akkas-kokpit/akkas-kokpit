import type { LeavePeriod, LeaveType } from "../generated/prisma/client.js";

/**
 * İzin türleri ve kodları (SGK eksik gün kodları + 00 Senelik İzin).
 * Veritabanında enum adı (ANNUAL, SICK...) tutulur; kod ve ad buradan gelir.
 *
 * legacy: eski türler. Yeni izinde seçilemez; yalnızca eski kayıtlarda adı görünür.
 * halfDay: yarım gün (öğleden önce / sonra) girilebilir.
 */
export const LEAVE_CODES: Record<
  LeaveType,
  { code: string | null; label: string; halfDay: boolean; legacy?: boolean }
> = {
  ANNUAL: { code: "00", label: "Senelik İzin", halfDay: true },
  SICK: { code: "01", label: "Rapor-İstirahat", halfDay: false },
  UNPAID: { code: "02", label: "Ücretsiz İzin", halfDay: true },
  PART_TIME: { code: "06", label: "Kısmi istihdam", halfDay: false },
  MULTIPLE: { code: "12", label: "Birden fazla", halfDay: false },
  OTHER_REASONS: { code: "13", label: "Diğer Nedenler", halfDay: false },
  ABSENCE: { code: "15", label: "Devamsızlık", halfDay: false },
  UNPAID_MATERNITY: { code: "19", label: "Ücretsiz Doğum İzni", halfDay: false },
  OTHER_UNPAID: { code: "21", label: "Diğer Ücretsiz İzin", halfDay: false },
  // Ücretli (SGK eksik günü yok); yılda 10 iş gününe kadar (mazeret nedeni CHILD_CARE ile sınırlanır)
  DISABLED_CHILD: { code: null, label: "Engelli / Süreğen Hastalıklı Çocuk İzni", halfDay: false },

  // Eski türler: yeni izinde seçilemez
  EXCUSE: { code: null, label: "Mazeret izni (eski)", halfDay: false, legacy: true },
  DUTY: { code: null, label: "Görevli (eski)", halfDay: false, legacy: true },
  OTHER: { code: null, label: "Diğer (eski)", halfDay: false, legacy: true },
};

/** Açıklama yazmanın zorunlu olduğu türler (nedeni kendinden belli olmayanlar) */
export const NOTE_REQUIRED_TYPES: readonly LeaveType[] = [
  "UNPAID",
  "OTHER_REASONS",
  "OTHER_UNPAID",
];

/**
 * Çalışan kendi izin gün bilgilerini (kalan / kullanılan yıllık izin, iş günü
 * sayısı) görür mü? Görür. false yapılırsa bu bilgiler İzinlerim'de ve
 * çalışana giden e-postalarda gizlenir, yalnızca yetkililer (yönetici, İK,
 * Admin) görür.
 */
export const EMPLOYEE_SEES_LEAVE_DAYS = true;

/**
 * "00 – Senelik İzin"; withCode false ise "Senelik İzin" (çalışana giden
 * yerlerde kod gösterilmez). Tür seçilmemiş eski kayıtta "İzin".
 */
export function leaveTypeLabel(type: LeaveType | string | null, withCode = true): string {
  if (!type) return "İzin";
  const item = LEAVE_CODES[type as LeaveType];
  if (!item) return "İzin";
  return item.code && withCode ? `${item.code} – ${item.label}` : item.label;
}

/** Bu türde bu süre girilebilir mi? Tam gün ve saatlik her türde; yarım gün yalnızca 00 ve 02'de */
export function isPeriodAllowed(type: LeaveType, period: LeavePeriod): boolean {
  if (period === "MORNING" || period === "AFTERNOON") return LEAVE_CODES[type].halfDay;
  return true;
}
