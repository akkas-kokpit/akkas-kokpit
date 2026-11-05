import { apiFetch } from "@/lib/api";

export type ReportStatus = "DRAFT" | "SUBMITTED";

export type ReportVehicle = {
  plate: string;
  brandModel: string;
};

export type PersonItem = {
  id: number;
  firstName: string;
  lastName: string;
};

export type ReportReader = {
  userId: number;
  fullName: string;
  readAt: string;
};

export type ReportAttachment = {
  id: number;
  fileName: string;
  size: number;
  mimeType: string;
  url: string;
  uploadedAt: string;
};

export type DailyReport = {
  id: number;
  reportDate: string;
  title: string;
  body: string;
  status: ReportStatus;
  submittedAt: string | null;
  updatedAt: string;
  vehicle: ReportVehicle | null;
  recipients: PersonItem[];
  readBy: ReportReader[];
  attachments: ReportAttachment[];
};

export type ReportDayEntry = {
  id: number;
  description: string;
  createdAt: string;
  vehiclePlate: string | null;
};

export type MyReportDay = {
  date: string;
  today: string;
  isLocked: boolean;
  vehicle: ReportVehicle | null;
  /** Henüz gönderilmemiş taslak (aynı anda en fazla bir tane) */
  draft: DailyReport | null;
  /** O gün gönderilen raporlar, yeniden eskiye */
  sent: DailyReport[];
  entries?: ReportDayEntry[];
  /** Taslak yoksa: en son gönderilen raporun alıcıları */
  suggestedRecipients: PersonItem[];
};

export type ReportInput = {
  reportDate: string;
  title: string;
  body: string;
  recipientIds: number[];
};

export function personName(person: PersonItem): string {
  return `${person.firstName} ${person.lastName}`;
}

/* ---------- Dosya kuralları ---------- */

export const ATTACHMENT_MAX_SIZE = 10 * 1024 * 1024;
export const ATTACHMENT_MAX_COUNT = 10;

/** Program gibi çalışabilen dosyalar. Bunların dışındaki her dosya eklenebilir. */
const BLOCKED_EXTENSIONS = new Set([
  "exe",
  "msi",
  "msp",
  "bat",
  "cmd",
  "com",
  "scr",
  "pif",
  "cpl",
  "ps1",
  "psm1",
  "vbs",
  "vbe",
  "js",
  "jse",
  "wsf",
  "wsh",
  "hta",
  "jar",
  "lnk",
  "reg",
  "dll",
  "sys",
  "inf",
  "gadget",
  "application",
  "sh",
  "app",
  "apk",
]);

export function fileExtension(fileName: string): string {
  const parts = fileName.toLowerCase().split(".");
  return parts.length > 1 ? (parts.pop() ?? "") : "";
}

/** Dosya eklenemiyorsa nedenini, eklenebiliyorsa null döner. */
export function validateAttachment(
  file: File,
  currentCount: number,
): string | null {
  if (BLOCKED_EXTENSIONS.has(fileExtension(file.name))) {
    return `"${file.name}" eklenemedi. Güvenlik nedeniyle program dosyaları (.exe, .bat, .js gibi) eklenemez.`;
  }
  if (file.size > ATTACHMENT_MAX_SIZE) {
    return `"${file.name}" eklenemedi. Dosya 10 MB'tan büyük.`;
  }
  if (currentCount >= ATTACHMENT_MAX_COUNT) {
    return `Bir rapora en fazla ${ATTACHMENT_MAX_COUNT} dosya eklenebilir.`;
  }
  return null;
}

/** "48 KB" ya da "2,4 MB" */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toLocaleString("tr-TR", {
    maximumFractionDigits: 1,
  })} MB`;
}

/** Biçimli rapor metnindeki düz yazı. Karakter sınırı ve boşluk kontrolü için. */
export function htmlToPlainText(html: string): string {
  if (!html) return "";
  if (typeof window === "undefined") return html.replace(/<[^>]*>/g, " ");
  return (
    new DOMParser().parseFromString(html, "text/html").body.textContent ?? ""
  );
}

/* ---------- Günlük raporum ---------- */

export async function fetchMyReport(date?: string): Promise<MyReportDay> {
  const query = date ? `?date=${date}` : "";
  return apiFetch<MyReportDay>(`/daily-reports/me${query}`);
}

/** Raporun gönderilebileceği kişiler */
export async function fetchRecipientOptions(): Promise<PersonItem[]> {
  const result = await apiFetch<{ people: PersonItem[] }>(
    "/daily-reports/me/recipient-options",
  );
  return result.people;
}

/** Taslak olarak kaydeder. Gönderilmiş rapor gönderilmiş olarak kalır. */
export async function saveMyReport(input: ReportInput): Promise<DailyReport> {
  const result = await apiFetch<{ report: DailyReport }>("/daily-reports/me", {
    method: "PUT",
    body: JSON.stringify(input),
  });
  return result.report;
}

/** Kaydeder ve seçilen kişilere gönderir. */
export async function submitMyReport(input: ReportInput): Promise<DailyReport> {
  const result = await apiFetch<{ report: DailyReport }>(
    "/daily-reports/me/submit",
    { method: "POST", body: JSON.stringify(input) },
  );
  return result.report;
}

/** Dosyayı ekler. Rapor henüz yoksa taslak olarak oluşturulur. */
export async function uploadReportAttachment(
  reportDate: string,
  file: File,
): Promise<DailyReport> {
  const form = new FormData();
  form.append("reportDate", reportDate);
  form.append("file", file);

  const result = await apiFetch<{ report: DailyReport }>(
    "/daily-reports/me/attachments",
    { method: "POST", body: form },
  );
  return result.report;
}

export async function deleteReportAttachment(id: number): Promise<DailyReport> {
  const result = await apiFetch<{ report: DailyReport }>(
    `/daily-reports/me/attachments/${id}`,
    { method: "DELETE" },
  );
  return result.report;
}

/* ---------- Geçmiş raporlarım ---------- */

export type MyReportSummary = {
  id: number;
  reportDate: string;
  title: string;
  status: ReportStatus;
  submittedAt: string | null;
  readCount: number;
  attachmentCount: number;
};

/** Son 30 günün raporları, yeniden eskiye. */
export async function fetchMyRecentReports(): Promise<MyReportSummary[]> {
  const result = await apiFetch<{ reports: MyReportSummary[] }>(
    "/daily-reports/me/recent",
  );
  return result.reports;
}

/* ---------- Gelen raporlar ---------- */

/** Kişinin üyesi olduğu ekip (Yetkilendirme > Ekipler) */
export type ReportTeam = {
  id: number;
  name: string;
};

export type ReportAuthor = PersonItem & {
  phone: string | null;
  /** Kişinin ekipleri. Bir kişi birden fazla ekipte olabilir; ekipsizse boş. */
  teams?: ReportTeam[];
};

export type TeamReport = DailyReport & {
  author: ReportAuthor;
  isReadByMe: boolean;
};

export type ReportsOverview = {
  date: string;
  today: string;
  /** Yalnızca gönderilmiş raporlar. Taslaklar görünmez. */
  reports: TeamReport[];
  /** O gün rapor göndermemiş kişiler. */
  missing: ReportAuthor[];
};

/** Admin o günün bütün raporlarını, diğerleri kendilerine gönderilenleri alır. */
export async function fetchReports(date?: string): Promise<ReportsOverview> {
  const query = date ? `?date=${date}` : "";
  return apiFetch<ReportsOverview>(`/daily-reports${query}`);
}

/** Raporu okundu olarak işaretler ve güncel halini döner. */
export async function markReportRead(id: number): Promise<TeamReport> {
  const result = await apiFetch<{ report: TeamReport }>(
    `/daily-reports/${id}/read`,
    { method: "POST" },
  );
  window.dispatchEvent(new Event("work-reports:changed"));
  return result.report;
}

/* ---------- Menüdeki okunmamış rapor sayısı ---------- */

/** Okunmamış sayısı değiştiğinde menüdeki rozete haber vermek için */
export const REPORTS_CHANGED_EVENT = "work-reports:changed";

/** Son 7 günün okunmamış rapor sayısı */
export async function fetchUnreadCount(): Promise<number> {
  const result = await apiFetch<{ count: number }>(
    "/daily-reports/unread-count",
  );
  return result.count;
}
/* ---------- Gelen raporlar menüsü ---------- */

/**
 * "Gelen raporlar" bu kişide görünsün mü? İzni olanlarda ve kendisine
 * en az bir rapor gönderilmiş olanlarda true döner.
 */
export async function fetchInboxAccess(): Promise<boolean> {
  const result = await apiFetch<{ canView: boolean }>(
    "/daily-reports/inbox-access",
  );
  return result.canView;
}

/* ---------- Rapor cevapları ---------- */

export type ReportComment = {
  id: number;
  body: string;
  createdAt: string;
  author: { id: number; fullName: string };
  /** Cevabı ekrana bakan kişi mi yazdı? */
  isMine: boolean;
  /** Cevabın yazıldığı kişi. Cevabı yalnızca yazan ve bu kişi görür. */
  toUser: { id: number; fullName: string } | null;
};

export type UnreadReplies = {
  /** Hepsinin toplamı */
  total: number;
  /** Kendi raporlarına gelen cevaplar ("Günlük raporum" rozeti) */
  mine: number;
  /** Sana gönderilen raporlardaki cevaplar ("Gelen raporlar" rozeti) */
  received: number;
  /** Hangi raporda kaç yeni cevap var */
  reports: { reportId: number; count: number; isMine: boolean }[];
};

/** Görülmemiş cevap sayısı değiştiğinde menüdeki rozete haber vermek için */
export const REPLIES_CHANGED_EVENT = "work-reports:replies-changed";

/** Raporun cevapları, eskiden yeniye. Açınca cevaplar "görüldü" sayılır. */
export async function fetchReportComments(
  reportId: number,
): Promise<ReportComment[]> {
  const result = await apiFetch<{ comments: ReportComment[] }>(
    `/daily-reports/${reportId}/comments`,
  );
  window.dispatchEvent(new Event(REPLIES_CHANGED_EVENT));
  return result.comments;
}

/**
 * Rapora cevap yazar ve güncel cevap listesini döner.
 * Cevabı yalnızca yazan ve toUserId'deki kişi görür.
 */
export async function addReportComment(
  reportId: number,
  body: string,
  toUserId: number,
): Promise<ReportComment[]> {
  const result = await apiFetch<{ comments: ReportComment[] }>(
    `/daily-reports/${reportId}/comments`,
    { method: "POST", body: JSON.stringify({ body, toUserId }) },
  );
  window.dispatchEvent(new Event(REPLIES_CHANGED_EVENT));
  return result.comments;
}

export async function fetchUnreadReplies(): Promise<UnreadReplies> {
  return apiFetch<UnreadReplies>("/daily-reports/me/replies/unread");
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Günlük kayıtları rapor editörü için madde listesine çevirir. */
export function entriesToHtml(entries: ReportDayEntry[]): string {
  const lines = entries.flatMap((entry) =>
    entry.description
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  );

  if (lines.length === 0) return "";

  return `<ul>${lines
    .map((line) => `<li><p>${escapeHtml(line)}</p></li>`)
    .join("")}</ul>`;
}