import type { PersonSummary } from "./vehicle.js";

/**
 * NONE: henüz rapor oluşturulmadı
 * DRAFT: son Word sürümü onay bekliyor
 * APPROVED: son Word sürümü onaylandı, PDF hazır
 */
export type CheckupReportStatus = "NONE" | "DRAFT" | "APPROVED";

export type CheckupReportFileItem = {
  id: number;
  kind: "GENERATED" | "UPLOADED";
  fileName: string;
  size: number;
  createdAt: string;
  createdBy: PersonSummary;
};

export type CheckupReportApprovalItem = {
  id: number;
  sourceFileId: number;
  pdfFileName: string;
  size: number;
  approvedAt: string;
  approvedBy: PersonSummary;
};

export type CheckupReportState = {
  status: CheckupReportStatus;
  /** Word sürümleri, en yeni önce. İlki geçerli taslaktır. */
  files: CheckupReportFileItem[];
  /** En son onay (yeni taslak varken de eski onaylı PDF indirilebilir) */
  approval: CheckupReportApprovalItem | null;
  /** Son rapor yüklendikten sonra firma bilgileri değişti mi */
  isOutdated: boolean;
  /** Kapaktaki firma logosu (yüklenmediyse null) */
  coverLogo: { updatedAt: string } | null;
};

/** Liste ekranındaki özet */
export type CheckupReportSummary = {
  status: CheckupReportStatus;
  /** Onaylı PDF varsa onay tarihi */
  approvedAt: string | null;
  /** Son rapor yüklendikten sonra firma bilgileri değişti mi */
  isOutdated: boolean;
};
