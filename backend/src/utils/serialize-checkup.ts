import type {
  CheckupDetailRow,
  CheckupListRow,
} from "../repositories/checkup.repository.js";
import { isCheckupDataChanged } from "./checkup-report/data-hash.js";
import { reportStatusOf } from "./checkup-report/status.js";
import type {
  CheckupDetail,
  CheckupListItem,
  CheckupPartner,
  CheckupContactPerson,
} from "../types/checkup.js";
import { getCheckupCompletionPercent } from "./checkup-completion.js";

/** @db.Date alanını YYYY-AA-GG biçimine çevirir */
function toDateOnly(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}
function toAnnualRevenue(value: string | null) {
  const allowed = [
    "1-10M",
    "10-50M",
    "50-100M",
    "100-250M",
    "250M-1B",
    "1B+",
  ] as const;

  return allowed.find((item) => item === value) ?? null;
}

export function serializeCheckupListItem(
  row: CheckupListRow,
): CheckupListItem {
  const latestFile = row.reportFiles[0] ?? null;
  const approval = row.reportApprovals[0] ?? null;
  // Rapor alanları firma bilgisi değildir; özete girerse her rapor "güncelleme gerekli" görünür
  const { reportFiles: _files, reportApprovals: _approvals, ...detailRow } = row;

  return {
    id: row.id,
    companyName: row.companyName,
    naceCode: row.naceCode,
    hazardClass: row.hazardClass,

    contactPersons: Array.isArray(row.contactPersons)
      ? (row.contactPersons as unknown as CheckupContactPerson[])
      : [],

    employeeCount: row.employeeCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    completionPercent: getCheckupCompletionPercent(row),
    report: {
      status: reportStatusOf(latestFile?.id ?? null, approval?.sourceFileId ?? null),
      approvedAt: approval?.approvedAt.toISOString() ?? null,
      isOutdated: isCheckupDataChanged(
        latestFile?.sourceDataHash,
        serializeCheckup(detailRow),
      ),
    },
  };
}

export function serializeCheckup(row: CheckupDetailRow): CheckupDetail {
  // Firma kaydı bağlantısı form bilgisi değildir: rapor "güncelleme gerekli" kontrolüne girmesin
  const {
    createdById: _c,
    updatedById: _u,
    customerId: _customerId,
    customerLink: _customerLink,
    ...rest
  } = row;

  return {
    ...rest,

    annualRevenue: toAnnualRevenue(row.annualRevenue),
    capacityReportExpiresAt: toDateOnly(row.capacityReportExpiresAt),
    investmentIncentiveStartDate: toDateOnly(row.investmentIncentiveStartDate),
    investmentIncentiveEndDate: toDateOnly(row.investmentIncentiveEndDate),
    partners: Array.isArray(row.partners)
      ? (row.partners as unknown as CheckupPartner[])
      : [],

    contactPersons: Array.isArray(row.contactPersons)
      ? (row.contactPersons as unknown as CheckupContactPerson[])
      : [],

    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
