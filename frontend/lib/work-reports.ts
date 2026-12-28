import { apiFetch } from "@/lib/api";
import { formatPhone } from "@/lib/phone";
import {
  SERVICE_LABELS,
  type MeetingType,
  type SalesService,
} from "@/lib/sales-visits";

export type ReportStatus = "DRAFT" | "SUBMITTED" | "DELETED";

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

/** O günün müşteri ziyareti (günlük rapora otomatik eklenir) */
export type ReportSalesVisit = {
  id: number;
  visitedAt: string;
  /** Ziyaretin sisteme girildiği an */
  createdAt: string;
  firmName: string;
  meetingType: MeetingType | null;
  contactName: string;
  contactTitle: string | null;
  services: SalesService[];
  otherService: string | null;
  notes: string | null;
  potentialJobs: string | null;
};

/** O gün hazırlanan teklif (günlük rapora otomatik eklenir) */
export type ReportOffer = {
  id: number;
  /** Teklifin sisteme girildiği an */
  createdAt: string;
  customerName: string;
  areaName: string;
  typeName: string;
  /** Toplam varsa toplam, yoksa fiyat */
  amount: number;
  priceUnit: "MONTHLY" | "ONE_TIME";
  /** ProKVK: "Aylık" ya da "Yıllık" */
  paymentPeriod: string | null;
  /** Teklif numarası */
  number?: string | null;
  /** Teklifteki ilgili kişi ve telefonu */
  contactName?: string | null;
  contactPhone?: string | null;
};

export type DailyReport = {
  id: number;
  reportDate: string;
  title: string;
  body: string;
  status: ReportStatus;
  /** Yazan "Önemli" olarak işaretledi */
  isImportant?: boolean;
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

export type ReportTesvikNote = {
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
  /** O gün girilen müşteri ziyaretleri */
  salesVisits?: ReportSalesVisit[];
  /** O gün hazırlanan teklifler */
  offers?: ReportOffer[];
  tesvikNotes?: ReportTesvikNote[];
  /**
   * Gönderilince raporun sonuna eklenecek otomatik içerik (günün işleri,
   * müşteri görüşmeleri, teklifler, Teşvik notları). Sunucu üretir;
   * editöre girmez, ekranda kilitli önizleme olarak gösterilir.
   */
  autoHtml?: string;
  /**
   * Seçilmese de raporu her zaman alan kişiler (Admin, ör. Erkan Bey).
   * Yazanın kendisi listede olmaz.
   */
  autoRecipients?: { id: number; fullName: string }[];
  /** Günün ilk raporuysa: en son gönderilen raporun alıcıları */
  suggestedRecipients: PersonItem[];
  /** Günün ilk raporu (tarihli başlık ve alıcı önerisi yalnız buna gelir) */
  isFirstOfDay?: boolean;
};

export type ReportInput = {
  reportDate: string;
  title: string;
  body: string;
  recipientIds: number[];
  /** "Önemli" olarak işaretle */
  isImportant?: boolean;
  /** Düzenlenen taslak; yoksa yeni rapor/taslak açılır */
  draftId?: number;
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
  const body = new DOMParser().parseFromString(html, "text/html").body;

  // Paragraflar ve maddeler ayrı satırda kalsın (önizleme raporun düzenine benzesin)
  body.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
  body.querySelectorAll("li").forEach((li) => {
    const list = li.parentElement;
    const marker =
      list?.tagName === "OL"
        ? `${Array.from(list.children).indexOf(li) + 1}. `
        : "• ";
    li.insertAdjacentText("afterbegin", marker);
  });
  body
    .querySelectorAll("p, li")
    .forEach((element) => element.insertAdjacentText("beforeend", "\n"));

  return (body.textContent ?? "").replace(/\n{2,}/g, "\n");
}

/* ---------- Günlük raporum ---------- */

/**
 * Günün taslağı ve gönderilenleri. draftId: o taslağı aç (birden fazla
 * taslak olabilir). fresh: taslak açmadan boş "Yeni rapor".
 */
export async function fetchMyReport(
  date?: string,
  options: { draftId?: number; fresh?: boolean } = {},
): Promise<MyReportDay> {
  const params = new URLSearchParams();
  if (date) params.set("date", date);
  if (options.draftId) params.set("draftId", String(options.draftId));
  if (options.fresh) params.set("fresh", "1");
  const query = params.toString();
  return apiFetch<MyReportDay>(`/daily-reports/me${query ? `?${query}` : ""}`);
}

/** Raporun gönderilebileceği kişiler */
export async function fetchRecipientOptions(): Promise<PersonItem[]> {
  const result = await apiFetch<{ people: PersonItem[] }>(
    "/daily-reports/me/recipient-options",
  );
  return result.people;
}

/** Taslak olarak kaydeder. Gönderilmiş rapor gönderilmiş olarak kalır. */
/**
 * Taslağı kaydeder. keepalive: sekme kapanırken gönderilen istek,
 * sayfa kapansa da tamamlansın (otomatik taslak kaydı için).
 */
export async function saveMyReport(
  input: ReportInput,
  options: { keepalive?: boolean } = {},
): Promise<DailyReport> {
  const result = await apiFetch<{ report: DailyReport }>("/daily-reports/me", {
    method: "PUT",
    body: JSON.stringify(input),
    ...(options.keepalive ? { keepalive: true } : {}),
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
  draftId?: number,
): Promise<DailyReport> {
  const form = new FormData();
  form.append("reportDate", reportDate);
  if (draftId) form.append("draftId", String(draftId));
  form.append("file", file);

  const result = await apiFetch<{ report: DailyReport }>(
    "/daily-reports/me/attachments",
    { method: "POST", body: form },
  );
  return result.report;
}

/**
 * Rapora yapıştırılan resim linki: sunucu resmi indirir, dosya olarak ekler.
 * Link resim değilse ApiError (code: NOT_AN_IMAGE) atar.
 */
export async function attachReportImageFromUrl(
  reportDate: string,
  url: string,
  draftId?: number,
): Promise<DailyReport> {
  const result = await apiFetch<{ report: DailyReport }>(
    "/daily-reports/me/attachments/from-url",
    {
      method: "POST",
      body: JSON.stringify({ url, reportDate, draftId: draftId ?? null }),
    },
  );
  return result.report;
}

/** Yapıştırılan metin tek başına bir http(s) linki mi? */
export function pastedLink(text: string | undefined | null): string | null {
  const value = (text ?? "").trim();
  if (!value || value.length > 2000 || /\s/.test(value)) return null;
  return /^https?:\/\/[^\s]+$/i.test(value) ? value : null;
}

/** Silinenler: silinen taslaklar, en son silinen üstte */
export async function fetchMyTrash(): Promise<DailyReport[]> {
  const result = await apiFetch<{ reports: DailyReport[] }>(
    "/daily-reports/me/trash",
  );
  return result.reports;
}

/** Silinen taslağı geri alır (Taslaklar'a döner). */
export async function restoreMyDraft(
  id: number,
): Promise<{ id: number; date: string }> {
  return apiFetch<{ id: number; date: string }>(
    `/daily-reports/me/trash/${id}/restore`,
    { method: "POST" },
  );
}

/** Silinenlerdeki taslağı ekleriyle kalıcı siler. */
export async function purgeMyDraft(id: number): Promise<void> {
  await apiFetch<void>(`/daily-reports/me/trash/${id}`, { method: "DELETE" });
}

/** Taslağı Silinenler'e taşır (geri alınabilir). Gönderilmiş rapor silinmez. */
export async function deleteMyDraft(id: number): Promise<void> {
  await apiFetch<void>(`/daily-reports/me/draft?id=${id}`, {
    method: "DELETE",
  });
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
  isImportant?: boolean;
  /** Rapordaki yazışma mesajı sayısı */
  commentCount?: number;
};

/** Son 30 günün raporları, yeniden eskiye. */
export async function fetchMyRecentReports(): Promise<MyReportSummary[]> {
  const result = await apiFetch<{ reports: MyReportSummary[] }>(
    "/daily-reports/me/recent",
  );
  return result.reports;
}

/** Raporlarımda arama sonucu */
export type MyReportSearchItem = {
  id: number;
  reportDate: string;
  title: string;
  status: ReportStatus;
  submittedAt: string | null;
  isImportant: boolean;
  /** Kelimenin geçtiği yerin çevresi (düz metin) */
  snippet: string;
  /** Kelimenin geçtiği eklerin adları */
  matchedAttachments: string[];
};

export type MyReportSearchResult = {
  query: string;
  reports: MyReportSearchItem[];
  /** Daha fazla sonuç var (yalnız en yeni 50 rapor döner) */
  hasMore: boolean;
};

/**
 * Kendi raporlarımda ara (Gmail'deki gibi): başlıkta, içerikte ya da
 * ek adında kelimenin geçtiği bütün raporlar, yeniden eskiye.
 */
export function searchMyReports(
  query: string,
  signal?: AbortSignal,
): Promise<MyReportSearchResult> {
  return apiFetch<MyReportSearchResult>(
    `/daily-reports/me/search?q=${encodeURIComponent(query)}`,
    { signal },
  );
}

/**
 * Türkçe büyük-küçük harf farkını kaldırır (I, İ, ı → i). Harf sayısı
 * değişmez; vurgulamada bulunan konum özgün metinde kullanılır.
 */
export function foldTurkish(text: string): string {
  return text.replace(/[İIı]/g, "i").toLocaleLowerCase("tr-TR");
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
  /** Rapordaki yazışma mesajı sayısı (Admin için bütün yazışmalar) */
  commentCount?: number;
  /** Yazanın rapor günündeki müşteri ziyaretleri */
  salesVisits?: ReportSalesVisit[];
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

export type ReportsHistory = {
  /** Bu günden (hariç) önceki raporlar */
  before: string;
  /** Yeniden eskiye; içindeki her günün raporlarının tamamı */
  reports: TeamReport[];
  /** Devamı için bir sonraki istekte "before" olacak gün; devamı yoksa null */
  nextBefore: string | null;
};

/**
 * Bu günden önceki raporlar. Her seferde en az 20 rapor gelir,
 * ama bir gün asla yarıda bölünmez.
 */
export async function fetchReportHistory(options: {
  before: string;
  authorId?: number | null;
}): Promise<ReportsHistory> {
  const params = new URLSearchParams({ before: options.before });
  if (options.authorId) params.set("authorId", String(options.authorId));
  return apiFetch<ReportsHistory>(`/daily-reports/history?${params}`);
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

/** Okunmamış raporların kaçı "Önemli" işaretli (bildirim zilindeki bayrak) */
export async function fetchImportantUnreadCount(): Promise<number> {
  const result = await apiFetch<{ count: number; importantCount?: number }>(
    "/daily-reports/unread-count",
  );
  return result.importantCount ?? 0;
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
  /** Ortak mesaj mı? false: eski özel mesaj (yalnızca taraflar ve Admin görür) */
  isShared: boolean;
  /** Mesajı göremeyen kişiler ("Kime" satırından çıkarılanlar) */
  hiddenFromIds: number[];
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
  /** Bu mesajı göremeyecek kişiler */
  hiddenFromIds: number[] = [],
): Promise<ReportComment[]> {
  const result = await apiFetch<{ comments: ReportComment[] }>(
    `/daily-reports/${reportId}/comments`,
    {
      method: "POST",
      body: JSON.stringify({ body, toUserId, hiddenFromIds }),
    },
  );
  window.dispatchEvent(new Event(REPLIES_CHANGED_EVENT));
  return result.comments;
}

/** Yazışma: mesajlar ve "Kime" listesi için Admin kullanıcılar */
export type ReportThread = {
  comments: ReportComment[];
  admins: { id: number; fullName: string }[];
};

/** Raporun yazışması, eskiden yeniye. Açınca mesajlar "görüldü" sayılır. */
export async function fetchReportThread(reportId: number): Promise<ReportThread> {
  const result = await apiFetch<Partial<ReportThread>>(
    `/daily-reports/${reportId}/comments`,
  );
  window.dispatchEvent(new Event(REPLIES_CHANGED_EVENT));
  return { comments: result.comments ?? [], admins: result.admins ?? [] };
}

/** Yazışmaya mesaj yazar. hiddenFromIds: "Kime" satırından çıkarılanlar. */
export async function sendReportMessage(
  reportId: number,
  body: string,
  toUserId: number,
  hiddenFromIds: number[],
): Promise<ReportThread> {
  const result = await apiFetch<Partial<ReportThread>>(
    `/daily-reports/${reportId}/comments`,
    {
      method: "POST",
      body: JSON.stringify({ body, toUserId, hiddenFromIds }),
    },
  );
  window.dispatchEvent(new Event(REPLIES_CHANGED_EVENT));
  return { comments: result.comments ?? [], admins: result.admins ?? [] };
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

/** "A", "A ve B", "A, B ve C" */
function joinTr(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} ve ${items[items.length - 1]}`;
}

/**
 * Küçük harfle yazılmış kelimelerin baş harfini büyütür ("nazlı yılmaz" → "Nazlı Yılmaz").
 * İçinde büyük harf olan kelimelere dokunmaz ("ABC", "A.Ş.", "YILMAZ" olduğu gibi kalır).
 */
function capitalizeWords(text: string): string {
  return text
    .trim()
    .split(/\s+/)
    .map((word) =>
      word === word.toLocaleLowerCase("tr-TR")
        ? word.charAt(0).toLocaleUpperCase("tr-TR") + word.slice(1)
        : word,
    )
    .join(" ");
}

/** Tamamen küçük harfle yazılmışsa yalnızca ilk harfi büyütür ("genel müdür" → "Genel müdür"). */
function capitalizeFirst(text: string): string {
  const value = text.trim();
  if (value !== value.toLocaleLowerCase("tr-TR")) return value;
  return value.charAt(0).toLocaleUpperCase("tr-TR") + value.slice(1);
}

/** Bir ziyareti raporda insan yazmış gibi duran bir cümleye çevirir. */
function visitSentence(visit: ReportSalesVisit): string {
  const name = capitalizeWords(visit.contactName);
  const who = visit.contactTitle
    ? `${name} (${capitalizeFirst(visit.contactTitle)})`
    : name;

  const how =
    visit.meetingType === "IN_PERSON"
      ? "yüz yüze görüştüm"
      : visit.meetingType === "ONLINE"
        ? "online görüştüm"
        : visit.meetingType === "PHONE"
          ? "telefonda görüştüm"
          : "görüştüm";

  const sentences = [`${who} ile ${how}.`];

  const services = visit.services.map((service) =>
    service === "DIGER"
      ? visit.otherService?.trim() || "diğer"
      : SERVICE_LABELS[service],
  );
  if (services.length > 0) {
    sentences.push(
      `${joinTr(services)} ${services.length > 1 ? "hizmetleriyle" : "hizmetiyle"} ilgileniyorlar.`,
    );
  }

  const jobs = visit.potentialJobs?.replace(/\s+/g, " ").trim();
  if (jobs) {
    sentences.push(`Çıkabilecek işler: ${jobs}${/[.!?]$/.test(jobs) ? "" : "."}`);
  }

  return sentences.join(" ");
}

/** Bir ziyaretin rapordaki madde satırı */
function visitItemHtml(visit: ReportSalesVisit): string {
  return `<li><p><strong>${escapeHtml(capitalizeWords(visit.firmName))}</strong> firmasından ${escapeHtml(visitSentence(visit))}</p></li>`;
}

/**
 * Müşteri ziyaretlerini rapor editörü için madde madde, akıcı bir metne çevirir.
 * Satışçı metni dilediği gibi değiştirebilir.
 */
export function salesVisitsToHtml(visits: ReportSalesVisit[]): string {
  if (visits.length === 0) return "";
  const items = visits.map(visitItemHtml).join("");
  return `<p>Bugün ${visits.length} müşteri görüşmesi yaptım:</p><ul>${items}</ul>`;
}

const ENTRIES_INTRO = "Günün işleri:";
const VISITS_INTRO = "müşteri görüşmesi yaptım:";
const OFFERS_INTRO = "teklif hazırladım:";

/** Bir teklifi raporda insan yazmış gibi duran bir cümleye çevirir. */
function offerSentence(offer: ReportOffer): string {
  const period = offer.paymentPeriod
    ? offer.paymentPeriod.toLocaleLowerCase("tr-TR")
    : offer.priceUnit === "MONTHLY"
      ? "aylık"
      : "";
  const amount = `${new Intl.NumberFormat("tr-TR").format(offer.amount)} TL + KDV`;
  const price = offer.amount > 0 ? ` (${period ? `${period} ` : ""}${amount})` : "";
  return `${offer.typeName} teklifi hazırladım${price}.${offerDetails(offer)}`;
}

/** Teklif no, ilgili kişi ve telefon: " Teklif no: … İlgili kişi: … Tel: …" */
function offerDetails(offer: ReportOffer): string {
  const parts: string[] = [];
  const number = offer.number?.trim();
  const contact = offer.contactName?.trim();
  const phone = formatPhone(offer.contactPhone);
  if (number) parts.push(`Teklif no: ${number}.`);
  if (contact) parts.push(`İlgili kişi: ${capitalizeWords(contact)}.`);
  if (phone) parts.push(`Tel: ${phone}.`);
  return parts.length > 0 ? ` ${parts.join(" ")}` : "";
}

/** Bir teklifin rapordaki madde satırı */
function offerItemHtml(offer: ReportOffer): string {
  return `<li><p><strong>${escapeHtml(capitalizeWords(offer.customerName))}</strong> firmasına ${escapeHtml(offerSentence(offer))}</p></li>`;
}

/**
 * Eski taslaklarda editöre yazılmış otomatik bölümleri (Günün işleri,
 * müşteri görüşmeleri, teklifler) çıkarır. Bu içerik artık gönderimde
 * sunucu tarafından eklendiği için editörde kalırsa raporda iki kez görünür.
 */
export function stripAutoSections(html: string): string {
  let next = html;
  for (const marker of [ENTRIES_INTRO, VISITS_INTRO, OFFERS_INTRO]) {
    const at = next.indexOf(marker);
    if (at === -1) continue;
    const end = next.indexOf("</ul>", at);
    if (end === -1) continue;
    const start = next.lastIndexOf("<p>", at);
    next = next.slice(0, start === -1 ? at : start) + next.slice(end + "</ul>".length);
  }
  return htmlToPlainText(next).trim() === "" ? "" : next;
}

/** Teklifleri rapor editörü için madde madde, akıcı bir metne çevirir. */
export function offersToHtml(offers: ReportOffer[]): string {
  if (offers.length === 0) return "";
  const items = offers.map(offerItemHtml).join("");
  return `<p>Bugün ${offers.length} ${OFFERS_INTRO}</p><ul>${items}</ul>`;
}

/** Metnin teklif listesi (başlığından listenin sonuna kadar); yoksa null */
function offersSection(html: string): { start: number; end: number } | null {
  const marker = html.indexOf(OFFERS_INTRO);
  if (marker === -1) return null;
  const end = html.indexOf("</ul>", marker);
  if (end === -1) return null;
  const start = html.lastIndexOf("<p>", marker);
  return { start: start === -1 ? marker : start, end: end + "</ul>".length };
}

/** Teklif listesi çıkarılmış metin (ziyaretler teklif satırlarıyla karışmasın diye) */
function withoutOffers(html: string): string {
  const section = offersSection(html);
  if (!section) return html;
  return html.slice(0, section.start) + html.slice(section.end);
}

/**
 * Rapor metninde henüz geçmeyen teklifleri teklif listesine ekler.
 * Aynı firmaya aynı türde teklif zaten yazılmışsa tekrar eklenmez.
 * Kullanıcının yazdıkları korunur; "Bugün X teklif hazırladım" sayısı güncellenir.
 */
export function mergeOffersIntoHtml(html: string, offers: ReportOffer[]): string {
  if (offers.length === 0) return html;
  if (htmlToPlainText(html).trim() === "") return offersToHtml(offers);

  const section = offersSection(html);
  const sectionHtml = section ? html.slice(section.start, section.end) : null;
  const missing = offers.filter((offer) => {
    const firm = capitalizeWords(offer.customerName);
    return sectionHtml
      ? !(containsText(sectionHtml, firm) && containsText(sectionHtml, offer.typeName))
      : !containsText(html, `${firm} firmasına`);
  });
  if (missing.length === 0) return html;

  const items = missing.map(offerItemHtml).join("");
  const inserted = insertIntoListAfter(html, OFFERS_INTRO, items);
  if (!inserted) return html + offersToHtml(missing);

  return inserted.replace(
    /Bugün (\d+) teklif hazırladım/,
    (_match, count: string) =>
      `Bugün ${Number(count) + missing.length} teklif hazırladım`,
  );
}

/** Metindeki başlığın ardından gelen ilk listenin sonuna maddeleri ekler; başlık yoksa null. */
function insertIntoListAfter(
  html: string,
  marker: string,
  items: string,
): string | null {
  const start = html.indexOf(marker);
  if (start === -1) return null;
  const end = html.indexOf("</ul>", start);
  if (end === -1) return null;
  return html.slice(0, end) + items + html.slice(end);
}

/** Metinde (büyük/küçük harf farkı gözetmeden) geçiyor mu? */
function containsText(html: string, value: string): boolean {
  return htmlToPlainText(html)
    .toLocaleLowerCase("tr-TR")
    .includes(value.toLocaleLowerCase("tr-TR"));
}

/**
 * Rapor metninde henüz geçmeyen ziyaretleri (firma adına bakarak) ziyaret listesine ekler.
 * Kullanıcının yazdıkları korunur; "Bugün X müşteri görüşmesi" sayısı güncellenir.
 */
export function mergeVisitsIntoHtml(
  html: string,
  visits: ReportSalesVisit[],
): string {
  if (visits.length === 0) return html;
  if (htmlToPlainText(html).trim() === "") return salesVisitsToHtml(visits);

  // Teklif listesindeki firma adları sayılmaz: aynı firmaya hem gidilip hem teklif verilebilir.
  const missing = visits.filter(
    (visit) => !containsText(withoutOffers(html), capitalizeWords(visit.firmName)),
  );
  if (missing.length === 0) return html;

  const items = missing.map(visitItemHtml).join("");
  const inserted = insertIntoListAfter(html, VISITS_INTRO, items);
  if (!inserted) {
    // Ziyaret listesi, varsa teklif listesinin önüne gelir.
    const offers = offersSection(html);
    return offers
      ? html.slice(0, offers.start) + salesVisitsToHtml(missing) + html.slice(offers.start)
      : html + salesVisitsToHtml(missing);
  }

  return inserted.replace(
    /Bugün (\d+) müşteri görüşmesi yaptım/,
    (_match, count: string) =>
      `Bugün ${Number(count) + missing.length} müşteri görüşmesi yaptım`,
  );
}

/** Araç Planı'ndaki "Günün işi" kayıtlarının satırları */
function entryLines(entries: ReportDayEntry[]): string[] {
  return entries.flatMap((entry) =>
    entry.description
      .split("\n")
      .map((line) => capitalizeFirst(line))
      .filter(Boolean),
  );
}

/**
 * Rapora otomatik gelen içerik: önce Araç Planı kayıtları ("Günün işleri"),
 * sonra müşteri ziyaretleri, en son teklifler. Metinde zaten geçenler tekrar
 * eklenmez, kullanıcının yazdıkları korunur.
 */
export function mergeReportAutoContent(
  html: string,
  entries: ReportDayEntry[],
  visits: ReportSalesVisit[],
  offers: ReportOffer[] = [],
): string {
  let next = html;

  const missingLines = entryLines(entries).filter(
    (line) => !containsText(next, line),
  );
  if (missingLines.length > 0) {
    const items = missingLines
      .map((line) => `<li><p>${escapeHtml(line)}</p></li>`)
      .join("");
    next =
      insertIntoListAfter(next, ENTRIES_INTRO, items) ??
      `<p>${ENTRIES_INTRO}</p><ul>${items}</ul>${next}`;
  }

  return mergeOffersIntoHtml(mergeVisitsIntoHtml(next, visits), offers);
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
