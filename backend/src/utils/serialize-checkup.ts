import type { CheckupDetailRow } from "../repositories/checkup.repository.js";
import type {
  CheckupDetail,
  CheckupListItem,
  CheckupPartner,
} from "../types/checkup.js";
import { getCheckupCompletionPercent } from "./checkup-completion.js";

/** @db.Date alanını YYYY-AA-GG biçimine çevirir */
function toDateOnly(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

export function serializeCheckupListItem(
  row: CheckupDetailRow,
): CheckupListItem {
  return {
    id: row.id,
    companyName: row.companyName,
    naceCode: row.naceCode,
    hazardClass: row.hazardClass,
    contactPerson: row.contactPerson,
    phone: row.phone,
    employeeCount: row.employeeCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    completionPercent: getCheckupCompletionPercent(row),
  };
}

export function serializeCheckup(
  row: CheckupDetailRow,
): CheckupDetail {
  const { createdById: _c, updatedById: _u, ...rest } = row;

  return {
    ...rest,
    capacityReportExpiresAt: toDateOnly(row.capacityReportExpiresAt),
    partners: Array.isArray(row.partners)
      ? (row.partners as unknown as CheckupPartner[])
      : [],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
