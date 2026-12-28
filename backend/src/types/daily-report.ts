import type { VehicleSummary } from "./vehicle.js";

export type ReportStatusValue = "DRAFT" | "SUBMITTED" | "DELETED";

export type SaveReportInput = {
  reportDate: string;
  title: string;
  body: string;
  /** Raporun gönderileceği kişiler */
  recipientIds: number[];
  /** Yazan "Önemli" olarak işaretledi */
  isImportant?: boolean;
  /** Düzenlenen taslak; yoksa yeni rapor/taslak açılır */
  draftId?: number;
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

/** O günün müşteri ziyareti (günlük rapora otomatik eklenir) */
export type ReportSalesVisitItem = {
  id: number;
  visitedAt: string;
  /** Ziyaretin sisteme girildiği an (henüz rapora yazılmamış olanları bulmak için) */
  createdAt: string;
  firmName: string;
  meetingType: "IN_PERSON" | "ONLINE" | "PHONE" | null;
  contactName: string;
  contactTitle: string | null;
  /** Görüşülen kişinin telefonu */
  phone: string | null;
  services: string[];
  otherService: string | null;
  notes: string | null;
  potentialJobs: string | null;
};

/** O gün hazırlanan teklif (günlük rapora otomatik eklenir) */
export type ReportOfferItem = {
  id: number;
  /** Teklifin sisteme girildiği an (henüz rapora yazılmamış olanları bulmak için) */
  createdAt: string;
  customerName: string;
  areaName: string;
  typeName: string;
  /** Toplam varsa toplam (OSGB), yoksa fiyat */
  amount: number;
  priceUnit: "MONTHLY" | "ONE_TIME";
  /** ProKVK: "Aylık" ya da "Yıllık" */
  paymentPeriod: string | null;
  /** Teklif numarası */
  number: string;
  /** Teklifteki ilgili kişi ve telefonu */
  contactName: string | null;
  contactPhone: string | null;
};

/** Teşvik Akkaş'tan günlük rapora aktarılan firma notu */
export type ReportTesvikNoteItem = {
  id: number;
  sourceId: string;
  companyName: string;
  note: string;
  activityAt: string;
  createdAt: string;
  updatedAt: string;
  sourceUpdatedAt: string | null;
  reportDate: string;
};

/** OSGB Akkaş'tan günlük rapora aktarılan olay (ziyaret, not, iletişim) */
export type ReportOsgbActivityItem = {
  id: number;
  sourceId: string;
  companyName: string;
  /** VISIT_COMPLETED, NOTE_CREATED, CONTACT_DELETED... */
  activityType: string;
  note: string;
  activityAt: string;
  reportDate: string;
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
  /** Yazan "Önemli" olarak işaretledi */
  isImportant: boolean;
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
  /** Açık taslak (mail gibi birden fazla taslak olabilir) */
  draft: DailyReportItem | null;
  /** O gün gönderilen raporlar, yeniden eskiye */
  sent: DailyReportItem[];
  /** Günün ilk raporuysa: en son gönderilen raporun alıcıları */
  suggestedRecipients: PersonItem[];
  /** Günün ilk raporu (tarihli başlık ve alıcı önerisi yalnız buna gelir) */
  isFirstOfDay: boolean;
  /** O günün "Yapıldı" kayıtları. Yalnızca bugün için dolu gelir. */
  entries: ReportDayEntryItem[];
  /** O gün girilen müşteri ziyaretleri */
  salesVisits: ReportSalesVisitItem[];
  /** O gün hazırlanan teklifler */
  offers: ReportOfferItem[];
  /** Teşvik Akkaş'tan gelen, henüz raporlanmamış firma notları */
  tesvikNotes: ReportTesvikNoteItem[];
  /** OSGB Akkaş'tan gelen, henüz raporlanmamış olaylar */
  osgbActivities: ReportOsgbActivityItem[];
  /**
   * Gönderilince raporun sonuna eklenecek otomatik içerik (günün işleri,
   * müşteri görüşmeleri, teklifler ve Teşvik notları). Editöre girmez,
   * değiştirilemez; ekranda kilitli önizleme olarak gösterilir.
   * Geçmiş günlerde boş gelir.
   */
  autoHtml: string;
  /**
   * Seçilmese de raporu her zaman alan kişiler (Admin rolündekiler, yazan
   * hariç). Ekranda "otomatik" alıcı olarak gösterilir. Geçmiş günlerde boş.
   */
  autoRecipients: { id: number; fullName: string }[];
};

export type MyReportSummaryItem = {
  id: number;
  reportDate: string;
  title: string;
  status: ReportStatusValue;
  submittedAt: string | null;
  readCount: number;
  attachmentCount: number;
  isImportant: boolean;
};

/** Kendi raporlarında arama sonucu */
export type MyReportSearchItem = {
  id: number;
  reportDate: string;
  title: string;
  status: ReportStatusValue;
  submittedAt: string | null;
  isImportant: boolean;
  /** Aranan kelimenin geçtiği yerin çevresi (düz metin); yalnız başlıkta ya da ek adında geçiyorsa raporun başı */
  snippet: string;
  /** Kelimenin geçtiği ekler (dosya adları) */
  matchedAttachments: string[];
};

export type MyReportSearchResponse = {
  query: string;
  reports: MyReportSearchItem[];
  /** Sonuç sınırı aşıldı mı (yalnız en yeni sonuçlar döner) */
  hasMore: boolean;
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
  /** Yazanın rapor günündeki müşteri ziyaretleri */
  salesVisits?: ReportSalesVisitItem[];
};

export type ReportsInboxResponse = {
  date: string;
  today: string;
  /** Yalnızca gönderilmiş raporlar. Taslaklar görünmez. */
  reports: TeamReportItem[];
  /** O gün rapor göndermemiş kişiler */
  missing: ReportAuthorItem[];
};

/** Gelen raporlar ekranında seçili günden önceki günler (gün gün, günler bölünmeden) */
export type ReportsHistoryResponse = {
  /** Bu günden (hariç) önceki raporlar */
  before: string;
  /** Yeniden eskiye; içindeki her günün raporlarının tamamı */
  reports: TeamReportItem[];
  /** Devamı için bir sonraki istekte "before" olarak gönderilecek gün; devamı yoksa null */
  nextBefore: string | null;
};
