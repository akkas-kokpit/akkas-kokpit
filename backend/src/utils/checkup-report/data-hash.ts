import { createHash } from "node:crypto";

import type { CheckupDetail } from "../../types/checkup.js";

/** Kayıt bilgisi olan alanlar (formun içeriği değil) */
const META_KEYS = new Set([
  "id",
  "createdAt",
  "updatedAt",
  "createdBy",
  "updatedBy",
  "reportFiles",
  "reportApprovals",
  // Analiz raporunda kullanılmıyor; il / ilçe sonradan eklendi, eski raporları "güncelleme gerekli" yapmasın
  "city",
  "district",
]);

/** Anahtar sırasından bağımsız JSON */
function stableStringify(value: unknown, skipEmpty = false): string {
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item, skipEmpty)).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined && !(skipEmpty && isEmpty(item)))
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item, skipEmpty)}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * Firma bilgilerinin özeti. Rapor yüklendiğindeki özetle bugünkü özet farklıysa
 * firma bilgileri o tarihten sonra değişmiş demektir. Sadece "Kaydet"e basmak
 * (bilgi değişmeden) özeti değiştirmez.
 */
export function checkupDataHash(checkup: CheckupDetail): string {
  return hashOf(checkup, true);
}

/**
 * Rapor yüklendiğinden beri firma bilgileri değişti mi?
 * Boş alanlar özete girmez; böylece forma ileride yeni (boş) bir alan eklenince
 * bütün raporlar "güncelleme gerekli" görünmez. İlk sürümün özetleri de tanınır.
 */
export function isCheckupDataChanged(
  storedHash: string | null | undefined,
  checkup: CheckupDetail,
): boolean {
  if (!storedHash) return false;
  return storedHash !== hashOf(checkup, true) && storedHash !== hashOf(checkup, false);
}

function isEmpty(value: unknown): boolean {
  return (
    value === null ||
    value === "" ||
    (Array.isArray(value) && value.length === 0)
  );
}

function hashOf(checkup: CheckupDetail, skipEmpty: boolean): string {
  const data = Object.fromEntries(
    Object.entries(checkup).filter(([key]) => !META_KEYS.has(key)),
  );
  return createHash("sha256").update(stableStringify(data, skipEmpty)).digest("hex");
}
