import type { SalesVisit } from "../generated/prisma/client.js";

export type SalesService =
  | "YTB"
  | "STS"
  | "OSGB"
  | "MARKA"
  | "YURT_DISI_MARKA"
  | "ISO"
  | "CE_TSE"
  | "KVKK"
  | "KOSGEB"
  | "KARBON"
  | "PROJE"
  | "PATENT"
  | "DIGER";

export type SalesVisitInput = {
  date: string;
  time: string;
  firmName: string;
  address: string | null;
  meetingType: SalesVisit["meetingType"];
  employeeCount: number | null;
  contactName: string;
  contactTitle: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  potentialJobs: string | null;
  services: SalesService[];
  /** "Diğer" seçildiyse ne olduğu */
  otherService?: string | null;
  /** Firma listeden seçildiyse firma numarası */
  customerId?: number | null;
};

export type PersonSummary = {
  id: number;
  firstName: string;
  lastName: string;
};

/** Ziyarete eklenen dosya (teklif vb.) */
export type SalesVisitAttachmentItem = {
  id: number;
  fileName: string;
  size: number;
  mimeType: string;
  /** Kısa süreli indirme adresi */
  url: string;
  uploadedAt: string;
};

export type SalesVisitItem = {
  id: number;
  date: string;
  visitedAt: string;
  rep: PersonSummary;
  firmName: string;
  address: string | null;
  meetingType: SalesVisit["meetingType"];
  employeeCount: number | null;
  contactName: string;
  contactTitle: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  potentialJobs: string | null;
  services: SalesService[];
  otherService: string | null;
  attachments: SalesVisitAttachmentItem[];
  isRead: boolean;
};

export type SalesVisitDayStatus = "DRAFT" | "SUBMITTED";

/** Ziyaret girilmiş ama "Günü kapat ve gönder" denmemiş gün */
export type UnsentVisitDay = {
  date: string;
  visitCount: number;
};

export type MySalesVisitDay = {
  date: string;
  status: SalesVisitDayStatus;
  submittedAt: string | null;
  visits: SalesVisitItem[];
};

export type TeamMemberDay = {
  user: PersonSummary;
  status: SalesVisitDayStatus | "NONE";
  visitCount: number;
  submittedAt: string | null;
  /** Aralık istendiyse: bu aralıkta gönderilmiş ziyaret sayısı */
  periodVisitCount?: number;
  /** Aralık istendiyse: bu aralıktaki son ziyaret günü */
  lastVisitDate?: string | null;
};

/** Kendi geçmiş görüşmeleri; dayStatus: o gün "Günü kapat ve gönder" denmiş mi */
export type MyPastSalesVisits = {
  total: number;
  visits: (SalesVisitItem & { dayStatus: "DRAFT" | "SUBMITTED" })[];
};
