import type { CheckupReportStatus } from "../../types/checkup-report.js";

/** Son Word sürümü onaylanan sürümse APPROVED, değilse DRAFT */
export function reportStatusOf(
  latestFileId: number | null,
  approvedSourceFileId: number | null,
): CheckupReportStatus {
  if (latestFileId === null) return "NONE";
  return latestFileId === approvedSourceFileId ? "APPROVED" : "DRAFT";
}
