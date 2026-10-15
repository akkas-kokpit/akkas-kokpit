import type { VehicleSummary } from "./vehicle.js";

export type ReportStatusValue = "DRAFT" | "SUBMITTED";

export type SaveReportInput = {
  reportDate: string;
  title: string;
  body: string;
  /** Raporun gönderileceği kişiler */
  recipientIds: number[];
};

export type PersonItem = {
  id: number;
  firstName: string;
  lastName: string;
};

export type ReportReaderItem = {
  userId: number;
  fullName: string;
  readAt: string;
};

export type ReportAttachmentItem = {
  id: number;
  fileName: string;
  size: number;
  mimeType: string;
  url: string;
  uploadedAt: string;
};

export type DailyReportItem = {
  id: number;
  reportDate: string;
  title: string;
  body: string;
  status: ReportStatusValue;
  submittedAt: string | null;
  updatedAt: string;
  vehicle: VehicleSummary | null;
  recipients: PersonItem[];
  readBy: ReportReaderItem[];
  attachments: ReportAttachmentItem[];
};

export type MyReportDayResponse = {
  date: string;
  today: string;
  isLocked: boolean;
  vehicle: VehicleSummary | null;
  report: DailyReportItem | null;
  /** Bugünün raporu yoksa: en son gönderilen raporun alıcıları */
  suggestedRecipients: PersonItem[];
};

export type MyReportSummaryItem = {
  id: number;
  reportDate: string;
  title: string;
  status: ReportStatusValue;
  submittedAt: string | null;
  readCount: number;
  attachmentCount: number;
};