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
/** Günlük kayıtlarım'daki "Yapıldı" kaydı (rapora otomatik eklenir) */
export type ReportDayEntryItem = {
  id: number;
  description: string;
  createdAt: string;
  vehiclePlate: string | null;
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
  /** Henüz gönderilmemiş taslak (aynı anda en fazla bir tane) */
  draft: DailyReportItem | null;
  /** O gün gönderilen raporlar, yeniden eskiye */
  sent: DailyReportItem[];
  /** Taslak yoksa: en son gönderilen raporun alıcıları */
  suggestedRecipients: PersonItem[];
  /** O günün "Yapıldı" kayıtları. Yalnızca bugün için dolu gelir. */
  entries: ReportDayEntryItem[];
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

/** Kişinin üyesi olduğu ekip (Yetkilendirme > Ekipler) */
export type TeamRef = {
  id: number;
  name: string;
};

/** Rapor yazan kişi (Gelen raporlar ekranında) */
export type ReportAuthorItem = PersonItem & {
  phone: string | null;
  /** Kişinin ekipleri. Bir kişi birden fazla ekipte olabilir; ekipsizse boş. */
  teams: TeamRef[];
};

/** Başkasının gönderdiği rapor: yazan kişi ve "ben okudum mu" bilgisiyle */
export type TeamReportItem = DailyReportItem & {
  author: ReportAuthorItem;
  isReadByMe: boolean;
};

export type ReportsInboxResponse = {
  date: string;
  today: string;
  /** Yalnızca gönderilmiş raporlar. Taslaklar görünmez. */
  reports: TeamReportItem[];
  /** O gün rapor göndermemiş kişiler */
  missing: ReportAuthorItem[];
};
