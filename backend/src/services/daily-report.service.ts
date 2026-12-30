import { AppError } from "../errors/app-error.js";
import type {
  DailyReportRepository,
  DailyReportWithRelations,
  LeaveWithPeople,
  ReportCommentWithAuthor,
  TeamReportWithRelations,
} from "../repositories/daily-report.repository.js";
import type {
  LeaveInput,
  LeaveItem,
  LeaveListItem,
  LeaveListResponse,
  LeaveRequestInput,
  MyLeavesResponse,
  AnnualBalance,
  AttendanceDecisionInput,
  ExcuseBalance,
  LeaveLedgerEntry,
  LeaveOpeningInput,
  PersonLeavesResponse,
  LeaveHolidaysResponse,
  MyTeamsResponse,
  ReportCalendarResponse,
} from "../types/my-teams.js";
import type {
  ReportCommentItem,
  UnreadRepliesResponse,
} from "../types/report-comment.js";
import type {
  DailyReportItem,
  MyReportDayResponse,
  MyReportSearchItem,
  MyReportSearchResponse,
  MyReportSummaryItem,
  PersonItem,
  ReportOfferItem,
  ReportSalesVisitItem,
  ReportsHistoryResponse,
  ReportsInboxResponse,
  SaveReportInput,
  TeamRef,
  TeamReportItem,
} from "../types/daily-report.js";
import {
  createAttachmentUrl,
  verifyAttachmentToken,
} from "../utils/attachment-url.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { holidayList, LEAVE_HOLIDAYS } from "../constants/leave-holidays.js";
import {
  EMPLOYEE_SEES_LEAVE_DAYS,
  isPeriodAllowed,
  LEAVE_CODES,
  leaveTypeLabel,
} from "../constants/leave-codes.js";
import {
  createLeaveAttachmentUrl,
  verifyLeaveAttachmentToken,
} from "../utils/leave-attachment-url.js";
import { LeaveNotifier } from "./leave-notifications.js";
import { notifyReportReply } from "./report-reply-notifications.js";
import type { LeaveReportRow } from "../utils/leave-excel.js";

/** Bir izne eklenebilecek en fazla belge */
const LEAVE_ATTACHMENT_MAX = 3;
import {
  fromDateOnly,
  isValidDateString,
  toDateOnly,
  todayInIstanbul,
} from "../utils/istanbul-date.js";
import { reportPlainText, sanitizeReportHtml } from "../utils/report-html.js";
import { buildAutoReportHtml } from "../utils/report-auto-html.js";
import { buildTesvikReportHtml } from "../utils/tesvik-report-html.js";
import { legalReportHtml } from "./legal-report.service.js";
import { buildOsgbReportHtml } from "../utils/osgb-report-html.js";
import {
  LEGAL_REPORT_SOURCE,
  OsgbReportActivityRepository,
} from "../repositories/osgb-report-activity.repository.js";
import { osgbReportSyncService } from "./osgb-report-sync.service.js";
import {
  ATTACHMENT_MAX_COUNT,
  cleanFileName,
  isInlineViewable,
  mimeForFile,
  removeStoredFile,
  storedFilePath,
} from "../utils/report-storage.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const RECENT_DAYS = 30;
/** Raporlarımda arama: en fazla bu kadar sonuç (en yeniler) */
const SEARCH_LIMIT = 50;
/** Arama sonucundaki alıntının kelimeden önceki / sonraki uzunluğu */
const SNIPPET_BEFORE = 60;
const SNIPPET_AFTER = 140;

/**
 * Türkçe büyük-küçük harf farkını kaldırır. I, İ ve ı "i" olur
 * (veritabanındaki aramayla aynı); harf sayısı değişmez, böylece
 * bulunan konum özgün metinde de kullanılabilir.
 */
function foldTurkish(text: string): string {
  return text.replace(/[İIı]/g, "i").toLocaleLowerCase("tr-TR");
}

/** ILIKE kalıbındaki özel karakterleri (%, _, \) etkisiz kılar */
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (char) => `\\${char}`);
}

const HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/**
 * Rapor HTML'ini arama sonucundaki alıntı için düz metne çevirir
 * (paragraflar arasına ayraç koyar, &amp; gibi kodları çözer).
 */
function searchPlainText(html: string): string {
  return html
    .replace(/<\/(p|li|h[1-6]|div|tr)>/gi, " · ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (entity, code: string) => {
      if (code.startsWith("#x") || code.startsWith("#X")) {
        return String.fromCodePoint(parseInt(code.slice(2), 16));
      }
      if (code.startsWith("#")) {
        return String.fromCodePoint(parseInt(code.slice(1), 10));
      }
      return HTML_ENTITIES[code.toLowerCase()] ?? entity;
    })
    .replace(/\s+/g, " ")
    .replace(/(\s·)+/g, " ·")
    .replace(/^[\s·]+|[\s·]+$/g, "");
}

/** Aranan kelimenin geçtiği yerin çevresi; geçmiyorsa metnin başı */
function searchSnippet(text: string, foldedQuery: string): string {
  const index = foldTurkish(text).indexOf(foldedQuery);

  if (index < 0) {
    const head = text.slice(0, SNIPPET_BEFORE + SNIPPET_AFTER);
    return head.length < text.length ? `${head.trimEnd()}…` : head;
  }

  let start = Math.max(0, index - SNIPPET_BEFORE);
  let end = Math.min(text.length, index + foldedQuery.length + SNIPPET_AFTER);

  // Kelimelerin ortasından kesmemek için en yakın boşluğa kaydır.
  if (start > 0) {
    const space = text.indexOf(" ", start);
    if (space >= 0 && space < index) start = space + 1;
  }
  if (end < text.length) {
    const space = text.lastIndexOf(" ", end);
    if (space > index + foldedQuery.length) end = space;
  }

  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}
/** "Rapor göndermeyenler" için: son kaç günde sana rapor göndermiş olanlara bakılır */
const USUAL_SENDER_DAYS = 30;
/** Menüdeki okunmamış rapor sayısı için: son kaç güne bakılır */
const UNREAD_DAYS = 7;
/** "Önceki raporlar": bir seferde en az bu kadar rapor gelir (günler bölünmez) */
const HISTORY_PAGE_SIZE = 20;
/** Bir cevabın en fazla uzunluğu (karakter) */
export const COMMENT_MAX_LENGTH = 2000;

/** İki tarih (YYYY-AA-GG, ikisi dahil) arasındaki hafta içi gün sayısı */
/**
 * Bir günün çalışma değeri: hafta sonu ve tam gün resmi tatil 0,
 * arife (öğleden sonra tatil) 0,5, normal iş günü 1.
 */
function workValueOf(date: string): number {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  if (weekday === 0 || weekday === 6) return 0;
  const holiday = LEAVE_HOLIDAYS.get(date);
  if (!holiday) return 1;
  return holiday.half ? 0.5 : 0;
}

/** İki tarih (ikisi dahil) arasındaki iş günü: hafta sonu ve resmi tatiller düşülür */
function countWorkDays(from: string, to: string): number {
  let count = 0;
  const end = new Date(`${to}T00:00:00Z`).getTime();
  for (
    let time = new Date(`${from}T00:00:00Z`).getTime();
    time <= end;
    time += DAY_MS
  ) {
    count += workValueOf(new Date(time).toISOString().slice(0, 10));
  }
  return count;
}

/** Tam yıl farkı (doğum günü / işe giriş yıldönümü hesabı) */
function fullYearsBetween(from: string, to: string): number {
  let years = Number(to.slice(0, 4)) - Number(from.slice(0, 4));
  if (to.slice(5) < from.slice(5)) years -= 1;
  return years;
}

function addYears(date: string, years: number): string {
  const year = Number(date.slice(0, 4)) + years;
  const monthDay = date.slice(5);
  // 29 Şubat → artık olmayan yılda 28 Şubat
  if (monthDay === "02-29") {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return `${year}-${leap ? "02-29" : "02-28"}`;
  }
  return `${year}-${monthDay}`;
}

/**
 * 4857 sayılı İş Kanunu md. 53: 1–5 yıl 14 gün, 5–15 yıl 20 gün, 15+ yıl 26 gün.
 * 18 yaş ve altı ile 50 yaş ve üstü için en az 20 gün. 1 yıl dolmadan hak yoktur.
 * İzin yılı işe giriş yıldönümünden başlar.
 */
function annualEntitlement(
  startDate: string,
  birthDate: string | null,
  today: string,
): { entitled: number; serviceYears: number; periodStart: string; periodEnd: string } {
  const serviceYears = Math.max(0, fullYearsBetween(startDate, today));
  const periodStart = addYears(startDate, serviceYears);
  const periodEnd = new Date(
    new Date(`${addYears(startDate, serviceYears + 1)}T00:00:00Z`).getTime() - DAY_MS,
  )
    .toISOString()
    .slice(0, 10);

  let entitled =
    serviceYears < 1 ? 0 : serviceYears < 5 ? 14 : serviceYears < 15 ? 20 : 26;

  if (entitled > 0 && birthDate) {
    const age = fullYearsBetween(birthDate, today);
    if (age <= 18 || age >= 50) entitled = Math.max(entitled, 20);
  }

  return { entitled, serviceYears, periodStart, periodEnd };
}

/* ---------- Kanuni mazeret izni süreleri (4857 sayılı İş Kanunu Ek Madde 2) ---------- */

/** Olay başına en fazla (takvim günü) */
const EXCUSE_EVENT_LIMITS: Record<string, { label: string; days: number }> = {
  MARRIAGE: { label: "Evlilik", days: 3 },
  DEATH: { label: "Yakın vefatı", days: 3 },
  ADOPTION: { label: "Evlat edinme", days: 3 },
  PATERNITY: { label: "Babalık", days: 10 },
};
/** Onay bekleyen talep bu kadar gün sonra onaycılara hatırlatılır */
const LEAVE_REMINDER_AFTER_DAYS = 2;

/** Engelli / süreğen hastalıklı çocuk: yılda toplam en fazla */
const CHILD_CARE_YEARLY_DAYS = 10;
/** Olay başına haklarda aynı nedenle bu kadar gün içindeki izinler aynı olay sayılır */
const EXCUSE_EVENT_WINDOW_DAYS = 30;

const EXCUSE_LABELS: Record<string, string> = {
  MARRIAGE: "Evlilik",
  DEATH: "Yakın vefatı",
  ADOPTION: "Evlat edinme",
  PATERNITY: "Babalık",
  CHILD_CARE: "Engelli / süreğen hastalıklı çocuk",
};

/** Mazeret izninde sayılan gün: tam günde takvim günü, yarım gün 0,5, saatlik 0 */
function excuseDaysOf(leave: { startDate: Date; endDate: Date; period: string }): number {
  if (leave.period === "HOURS") return 0;
  if (leave.period !== "FULL_DAY") return 0.5;
  return Math.round((leave.endDate.getTime() - leave.startDate.getTime()) / DAY_MS) + 1;
}

/* ---------- İzin hareketleri (kişi kartı) ---------- */

/** "2026-11-05" → "05.11.2026" */
function trDate(date: string): string {
  const [year, month, day] = date.split("-");
  return `${day}.${month}.${year}`;
}

function trDays(value: number): string {
  return value.toLocaleString("tr-TR", { maximumFractionDigits: 1 });
}

/** Kanuni hak ve nasıl hesaplandığı (kıdem dilimi, yaş kuralı) */
function explainEntitlement(
  startDate: string,
  birthDate: string | null,
  onDate: string,
): { days: number; serviceYears: number; detail: string } {
  const { entitled, serviceYears } = annualEntitlement(startDate, birthDate, onDate);
  if (serviceYears < 1) {
    return {
      days: 0,
      serviceYears,
      detail: `İşe giriş ${trDate(startDate)}. İlk yıl dolmadan yıllık izin hakkı yoktur.`,
    };
  }

  const base = serviceYears < 5 ? 14 : serviceYears < 15 ? 20 : 26;
  const band =
    serviceYears < 5
      ? "1–5 yıl arası kıdem"
      : serviceYears < 15
        ? "5–15 yıl arası kıdem"
        : "15 yıl ve üzeri kıdem";
  let detail = `İşe giriş ${trDate(startDate)}, ${serviceYears} yıl kıdem. ${band}: ${base} gün.`;

  if (entitled > base && birthDate) {
    const age = fullYearsBetween(birthDate, onDate);
    detail += ` ${age} yaşında (${age <= 18 ? "18 yaş ve altı" : "50 yaş ve üstü"}) olduğu için en az 20 gün.`;
  }
  return { days: entitled, serviceYears, detail };
}

/** Düşülen iznin başlığı ve gün hesabı */
function explainLeave(leave: LeaveListItem): { title: string; detail: string } {
  const type = leaveTypeLabel(leave.type);
  const range =
    leave.startDate === leave.endDate
      ? trDate(leave.startDate)
      : `${trDate(leave.startDate)} – ${trDate(leave.endDate)}`;

  let how: string;
  if (leave.period === "MORNING" || leave.period === "AFTERNOON") {
    how = `Yarım gün (${leave.period === "MORNING" ? "öğleden önce" : "öğleden sonra"}) = 0,5 gün.`;
  } else if (leave.period === "HOURS") {
    how = `Saatlik izin (${leave.startTime}–${leave.endTime}) = ${trDays(leave.workDays)} gün.`;
  } else if (leave.startDate === leave.endDate) {
    how = `Tam gün = ${trDays(leave.workDays)} iş günü.`;
  } else {
    how = `${range} arası ${trDays(leave.workDays)} iş günü; hafta sonu ve resmi tatiller sayılmaz.`;
  }

  const approver = leave.decidedBy?.fullName ?? leave.managerApprovedBy?.fullName;
  return {
    title: `${type} · ${range}`,
    detail: how + (approver ? ` Onaylayan: ${approver}.` : ""),
  };
}

/**
 * Kalan yıllık iznin hareket dökümü. Bakiye hesabıyla (getAnnualBalances)
 * aynı kuralları kullanır; son satırın bakiyesi kalan izne eşittir.
 */
function buildLeaveLedger(
  balance: AnnualBalance,
  birthDate: string | null,
  leaves: LeaveListItem[],
  today: string,
): {
  ledger: LeaveLedgerEntry[];
  nextGrant: PersonLeavesResponse["nextGrant"];
} {
  const start = balance.startDate;
  const entries: Omit<LeaveLedgerEntry, "balance">[] = [];
  let from: string;
  let to: string;

  if (balance.opening) {
    const { opening } = balance;
    from = opening.date;
    to = "2100-12-31";
    entries.push({
      date: from,
      kind: "OPENING",
      title: "Devir (açılış bakiyesi)",
      detail:
        `${trDate(from)} itibarıyla girilen kalan yıllık izin.` +
        (opening.note ? ` Not: ${opening.note}.` : "") +
        " Bu tarihten önceki haklar ve kullanılan izinler bu sayının içinde kabul edilir.",
      change: opening.days,
      upcoming: false,
    });

    if (start) {
      for (let year = 1; year <= 80; year++) {
        const anniversary = addYears(start, year);
        if (anniversary > today) break;
        if (anniversary <= from) continue;
        const grant = explainEntitlement(start, birthDate, anniversary);
        entries.push({
          date: anniversary,
          kind: "GRANT",
          title: `Kanuni hak eklendi (${grant.serviceYears}. yıl)`,
          detail: grant.detail + " İşe giriş yıldönümünde kendiliğinden eklendi.",
          change: grant.days,
          upcoming: false,
        });
      }
    }
  } else if (start && balance.periodStart && balance.periodEnd && balance.remaining !== null) {
    from = balance.periodStart;
    to = balance.periodEnd;
    const grant = explainEntitlement(start, birthDate, today);
    entries.push({
      date: from,
      kind: "PERIOD",
      title: `İzin yılı başladı (${trDate(from)} – ${trDate(to)})`,
      detail:
        grant.detail +
        " Önceki yıllardan kalan izin bu hesaba dahil değil; devir girilirse dahil edilir.",
      change: balance.entitled ?? grant.days,
      upcoming: false,
    });
  } else {
    return { ledger: [], nextGrant: null };
  }

  for (const leave of leaves) {
    // Yalnızca gerçekleşen (günü geçmiş, kontrolden geçmiş) izinler düşülür
    if (leave.status !== "APPROVED" || !leave.deductAnnual || leave.workDays <= 0) continue;
    if (!leave.realizedAt) continue;
    if (leave.startDate < from || leave.startDate > to) continue;
    const { title, detail } = explainLeave(leave);
    entries.push({
      date: leave.startDate,
      kind: "LEAVE",
      title,
      detail,
      change: -leave.workDays,
      upcoming: leave.startDate > today,
    });
  }

  const rank = { OPENING: 0, PERIOD: 0, GRANT: 1, LEAVE: 2 } as const;
  entries.sort((a, b) => a.date.localeCompare(b.date) || rank[a.kind] - rank[b.kind]);

  let running = 0;
  const ledger = entries.map((entry) => {
    running = Math.round((running + entry.change) * 10) / 10;
    return { ...entry, balance: running };
  });

  let nextGrant: PersonLeavesResponse["nextGrant"] = null;
  if (start) {
    for (let year = 1; year <= 80; year++) {
      const anniversary = addYears(start, year);
      if (anniversary <= today) continue;
      const grant = explainEntitlement(start, birthDate, anniversary);
      nextGrant = {
        date: anniversary,
        days: grant.days,
        title: balance.opening
          ? `${grant.serviceYears}. yıl hakkı eklenecek`
          : `Yeni izin yılı başlayacak (${grant.serviceYears}. yıl)`,
        detail: balance.opening
          ? grant.detail + " Bu gün kalan izne eklenir."
          : grant.detail + " Bu gün yeni izin yılı başlar ve hesap yeni hakla yeniden yapılır.",
      };
      break;
    }
  }

  return { ledger, nextGrant };
}

/**
 * Devir tarihinden sonra (bugüne kadar) dolan işe giriş yıldönümlerinde
 * kazanılan kanuni yıllık izin toplamı.
 */
function grantedSince(
  startDate: string,
  birthDate: string | null,
  since: string,
  today: string,
): number {
  let total = 0;
  for (let year = 1; year <= 80; year++) {
    const anniversary = addYears(startDate, year);
    if (anniversary > today) break;
    if (anniversary <= since) continue;
    total += annualEntitlement(startDate, birthDate, anniversary).entitled;
  }
  return total;
}

type DayAssignments = Awaited<
  ReturnType<DailyReportRepository["findAssignmentsForDay"]>
>;

type DaySalesVisit = Awaited<
  ReturnType<DailyReportRepository["findSalesVisitsOfDay"]>
>[number];

function toReportSalesVisit(visit: DaySalesVisit): ReportSalesVisitItem {
  return {
    id: visit.id,
    visitedAt: visit.visitedAt.toISOString(),
    createdAt: visit.createdAt.toISOString(),
    firmName: visit.firmName,
    meetingType: visit.meetingType,
    contactName: visit.contactName,
    contactTitle: visit.contactTitle,
    phone: visit.phone,
    services: visit.services,
    otherService: visit.otherService,
    notes: visit.notes,
    potentialJobs: visit.potentialJobs,
  };
}

type DayOffer = Awaited<
  ReturnType<DailyReportRepository["findOffersOfDay"]>
>[number];

function toReportOffer(offer: DayOffer): ReportOfferItem {
  const details = offer.details as { odeme_donemi?: unknown } | null;
  return {
    id: offer.id,
    createdAt: offer.createdAt.toISOString(),
    customerName: offer.customerName,
    areaName: offer.area.name,
    typeName: offer.type.name,
    amount: offer.totalPrice ?? offer.price,
    priceUnit: offer.priceUnit,
    paymentPeriod:
      typeof details?.odeme_donemi === "string" ? details.odeme_donemi : null,
    number: offer.number,
    contactName: offer.contactName,
    contactPhone: offer.contactPhone,
  };
}

/**
 * Rapor ekranında "otomatik alır" diye her zaman gösterilecek kişiler (ad soyad).
 * Raporlar bütün Admin'lere gider; bilgilendirmede bunlar ve yazanın ekip
 * yöneticisi olan Admin'ler (ör. Selen Hanım yönetici olduğunda) yazar.
 */
const AUTO_RECIPIENT_NOTICE_NAMES = ["erkan akkaş"];

function isNoticeRecipient(fullName: string): boolean {
  const name = fullName.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr-TR");
  return AUTO_RECIPIENT_NOTICE_NAMES.includes(name);
}

/** Kişinin o gün en son gönderdiği raporun saati (hiç yoksa null) */
function lastSubmittedAt(reports: { submittedAt: Date | null }[]): Date | null {
  return reports.reduce<Date | null>(
    (latest, report) =>
      report.submittedAt && (!latest || report.submittedAt > latest)
        ? report.submittedAt
        : latest,
    null,
  );
}

/**
 * Rapora otomatik eklenecek içerik: since'ten (son gönderilen rapordan) sonra,
 * until'e kadar girilen kayıtlar, ziyaretler ve teklifler. Böylece aynı şey
 * iki rapora girmez.
 */
function autoContentHtml(
  entries: { createdAt: Date; description: string }[],
  visits: DaySalesVisit[],
  offers: DayOffer[],
  since: Date | null,
  until: Date | null = null,
): string {
  const inRange = (date: Date) =>
    (!since || date > since) && (!until || date <= until);

  return buildAutoReportHtml({
    entries: entries
      .filter((entry) => inRange(entry.createdAt))
      .map((entry) => entry.description),
    visits: visits
      .filter((visit) => inRange(visit.createdAt))
      .map(toReportSalesVisit),
    offers: offers
      .filter((offer) => inRange(offer.createdAt))
      .map(toReportOffer),
  });
}

/** Ziyaretleri satışçıya göre gruplar */
function groupVisitsByRep(
  visits: DaySalesVisit[],
): Map<number, ReportSalesVisitItem[]> {
  const byRep = new Map<number, ReportSalesVisitItem[]>();
  for (const visit of visits) {
    byRep.set(visit.repId, [
      ...(byRep.get(visit.repId) ?? []),
      toReportSalesVisit(visit),
    ]);
  }
  return byRep;
}

/** "X izinli" bildirimi kimin için: İK (herkes) ya da yönetici (ekibi) */
export type LeaveInfoScope = "all" | "team";

/** Bildirim: yeni onaylanan bir izin ("X izinli") */
export type LeaveInfoItem = {
  id: number;
  person: { id: number; firstName: string; lastName: string };
  type: string | null;
  /** Kodsuz ad: "Senelik İzin" */
  typeLabel: string;
  period: string;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  workDays: number;
  note: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  /**
   * APPROVED: onaylandı · CANCELLED: çalışan iptal etti ·
   * RETURNED: çalışan işe erken döndü (endDate yeni bitiş, originalEndDate eskisi)
   */
  change: "APPROVED" | "CANCELLED" | "RETURNED";
  /** Erken dönüşte iznin asıl bitiş tarihi */
  originalEndDate: string | null;
  /** Olayın zamanı (onay ya da iptal / dönüş) */
  changedAt: string | null;
};

export class DailyReportService {
  private readonly legalActivityRepository = new OsgbReportActivityRepository(LEGAL_REPORT_SOURCE);

  constructor(
    private readonly dailyReportRepository: DailyReportRepository,
    private readonly osgbActivityRepository = new OsgbReportActivityRepository(),
    private readonly osgbSync = osgbReportSyncService,
  ) { }
  /** Bir günün taslağı ve o gün gönderilen raporlar */
  async getMyDay(
    userId: number,
    date?: string,
    options: { draftId?: number; fresh?: boolean } = {},
  ): Promise<MyReportDayResponse> {
    const today = todayInIstanbul();

    // Mail gibi birden fazla taslak olabilir: istenen taslak id ile açılır,
    // "Yeni rapor" (fresh) boş açılır; yoksa günün en son taslağı gelir.
    let draft: Awaited<ReturnType<DailyReportRepository["findDraft"]>> = null;
    let day = date ?? today;
    if (options.draftId) {
      draft = await this.dailyReportRepository.findDraftById(
        userId,
        options.draftId,
      );
      if (!draft) {
        throw new AppError(
          "Taslak bulunamadı. Gönderilmiş ya da silinmiş olabilir.",
          { statusCode: HTTP_STATUS.NOT_FOUND, code: "DRAFT_NOT_FOUND" },
        );
      }
      day = fromDateOnly(draft.reportDate);
    } else if (!options.fresh) {
      draft = await this.dailyReportRepository.findDraft(
        userId,
        toDateOnly(day),
      );
    }
    if (options.fresh) day = today;

    const dayDate = toDateOnly(day);
    // Bugün yazılabilir; geçmiş bir gün yalnız taslağı varsa (mail gibi:
    // taslak silinene kadar açık kalır, düzenlenip gönderilebilir).
    const writable = day === today || (day < today && draft !== null);
    // Eski taslak gönderilince bugünün raporu olarak gider: otomatik içerik
    // (işler, ziyaretler, teklifler, notlar) bugünden gelir.
    const autoDay = writable ? today : day;
    const autoDate = toDateOnly(autoDay);

    // OSGB hareketleri yazılabilen raporda gösterileceği için önce OSGB'den
    // çekilir. Hata fırlatmaz; OSGB'ye ulaşılamazsa rapor yine açılır.
    if (writable) {
      await this.osgbSync.syncSafely(userId);
    }

    const [
      sent,
      autoDaySent,
      dayAssignments,
      entries,
      salesVisits,
      offers,
      tesvikNotes,
      osgbActivities,
      legalActivities,
    ] = await Promise.all([
      this.dailyReportRepository.findSentOfDay(userId, dayDate),

      autoDay !== day
        ? this.dailyReportRepository.findSentOfDay(userId, autoDate)
        : Promise.resolve(null),

      this.dailyReportRepository.findAssignmentsForDay(userId, autoDay),

      writable
        ? this.dailyReportRepository.findDoneEntriesOfDay(
          userId,
          autoDate,
        )
        : Promise.resolve([]),

      // Kendi raporunda ziyaret kaydedildiği anda görünür ("Günü kapat" beklenmez)
      this.dailyReportRepository.findSalesVisitsOfDay([userId], autoDate, {
        includeOpenDays: true,
      }),

      this.dailyReportRepository.findOffersOfDay(userId, autoDay),

      // Teşvik firma notları yalnızca yazılabilen rapora eklenir.
      writable
        ? this.dailyReportRepository.findPendingTesvikNotes(
          userId,
          autoDate,
        )
        : Promise.resolve([]),

      // OSGB olayları da Teşvik notları gibi yalnızca yazılabilen rapora eklenir.
      writable
        ? this.osgbActivityRepository.findPending(userId, autoDate)
        : Promise.resolve([]),

      // Avukatın Hukuk Takip'teki dosya işlemleri
      writable
        ? this.legalActivityRepository.findPending(userId, autoDate)
        : Promise.resolve([]),
    ]);

    // Günün ilk raporu: bugün gönderilmiş rapor ve başka taslak yok.
    // Alıcı önerisi ve tarihli başlık yalnız ilk rapora gelir; sonrakiler
    // (Yeni rapor) boş açılır.
    const isFirstOfDay =
      !draft &&
      day === today &&
      sent.length === 0 &&
      (!options.fresh ||
        (await this.dailyReportRepository.findDraft(userId, dayDate)) === null);

    const suggestedRecipients: PersonItem[] = isFirstOfDay
      ? await this.suggestRecipients(userId)
      : [];

    // Raporu seçilmese de her zaman alan kişilerden (Admin) bilgilendirmede
    // gösterilecek olanlar: Erkan Bey ve yazanın ekip yöneticisi olan Admin'ler.
    // Yazanın kendisi gösterilmez.
    let autoRecipients: { id: number; fullName: string }[] = [];
    if (writable) {
      const [admins, managers] = await Promise.all([
        this.getAdmins(),
        this.dailyReportRepository.findTeamManagersOf(userId),
      ]);
      const managerIds = new Set(managers.map((manager) => manager.id));
      autoRecipients = admins.filter(
        (admin) =>
          admin.id !== userId &&
          (isNoticeRecipient(admin.fullName) || managerIds.has(admin.id)),
      );
    }

    // Gönderilince eklenecek otomatik içeriğin önizlemesi (yazılabilen günde)
    const autoHtml =
      writable
        ? autoContentHtml(
          entries,
          salesVisits,
          offers,
          lastSubmittedAt(autoDaySent ?? sent),
        ) +
        buildTesvikReportHtml(tesvikNotes, autoDate) +
        buildOsgbReportHtml(osgbActivities, autoDate) +
        (await legalReportHtml(legalActivities, autoDate))
        : "";

    return {
      date: day,
      today,
      isLocked: !writable && day < today,

      vehicle:
        draft?.vehicle ??
        sent[0]?.vehicle ??
        this.pickVehicle(dayAssignments, writable),

      draft: draft ? this.serialize(draft, userId) : null,

      sent: sent.map((report) =>
        this.serialize(report, userId),
      ),

      suggestedRecipients,

      isFirstOfDay,

      entries: entries.map((entry) => ({
        id: entry.id,
        description: entry.description,
        createdAt: entry.createdAt.toISOString(),
        vehiclePlate: entry.vehicle?.plate ?? null,
      })),

      salesVisits: salesVisits.map(toReportSalesVisit),

      offers: offers.map(toReportOffer),

      tesvikNotes: tesvikNotes.map((note) => ({
        id: note.id,
        sourceId: note.sourceId,
        companyName: note.companyName,
        note: note.note,
        activityAt: note.activityAt.toISOString(),
        createdAt: note.createdAt.toISOString(),
        updatedAt: note.updatedAt.toISOString(),
        sourceUpdatedAt:
          note.sourceUpdatedAt?.toISOString() ?? null,
        reportDate: fromDateOnly(note.reportDate),
      })),

      osgbActivities: osgbActivities.map((activity) => ({
        id: activity.id,
        sourceId: activity.sourceId,
        companyName: activity.companyName,
        activityType: activity.activityType ?? "",
        note: activity.note,
        activityAt: activity.activityAt.toISOString(),
        reportDate: fromDateOnly(activity.reportDate),
      })),

      autoHtml,

      autoRecipients,
    };
  }

  /**
   * Gönderim anında rapora eklenecek otomatik içerik (Teşvik notları hariç;
   * onları repository ekler). Repository, kullanıcı satırını kilitledikten
   * sonra çağırır.
   */
  private async pendingAutoHtml(
    userId: number,
    day: string,
    since: Date | null,
    until: Date,
  ): Promise<string> {
    const dayDate = toDateOnly(day);
    // Geçmiş günün taslağı sonradan gönderilirse o günün işleri de eklenir
    const [entries, visits, offers] = await Promise.all([
      day <= todayInIstanbul()
        ? this.dailyReportRepository.findDoneEntriesOfDay(userId, dayDate)
        : Promise.resolve([]),
      this.dailyReportRepository.findSalesVisitsOfDay([userId], dayDate, {
        includeOpenDays: true,
      }),
      this.dailyReportRepository.findOffersOfDay(userId, day),
    ]);

    return autoContentHtml(entries, visits, offers, since, until);
  }

  /** Önce ekip yöneticileri, sonra son raporun alıcıları (tekrarsız) */
  private async suggestRecipients(userId: number): Promise<PersonItem[]> {
    const [managers, last] = await Promise.all([
      this.dailyReportRepository.findTeamManagers(userId),
      this.dailyReportRepository.findLastRecipients(userId),
    ]);

    const seen = new Set<number>();
    return [...managers, ...last].filter((person) => {
      if (seen.has(person.id)) return false;
      seen.add(person.id);
      return true;
    });
  }

  getRecipientOptions(userId: number): Promise<PersonItem[]> {
    return this.dailyReportRepository.findRecipientOptions(userId);
  }

  async getRecent(userId: number): Promise<MyReportSummaryItem[]> {
    const today = todayInIstanbul();
    const since = new Date(toDateOnly(today).getTime() - RECENT_DAYS * DAY_MS);
    const reports = await this.dailyReportRepository.findRecent(userId, since);
    // Listede yazışması olan raporlar belli olsun diye mesaj sayıları
    const commentCounts =
      await this.dailyReportRepository.countCommentsByReport(
        reports.map((report) => report.id),
        userId,
      );

    return reports.map((report) => Object.assign({
      id: report.id,
      reportDate: fromDateOnly(report.reportDate),
      title: report.title,
      status: report.status,
      submittedAt: report.submittedAt?.toISOString() ?? null,
      isImportant: report.isImportant,
      readCount: report._count.reads,
      attachmentCount: report._count.attachments,
    }, { commentCount: commentCounts.get(report.id) ?? 0 }));
  }

  /**
   * Kişinin kendi raporlarında arama (Gmail'deki gibi): başlıkta, içerikte
   * (otomatik eklenen bölümler dahil) ya da ek adında kelimenin geçtiği
   * raporlar, yeniden eskiye. Taslaklar da çıkar.
   */
  async searchMine(
    userId: number,
    query: string,
  ): Promise<MyReportSearchResponse> {
    const text = query.trim().replace(/\s+/g, " ");
    const folded = foldTurkish(text);
    const rows = await this.dailyReportRepository.searchOwn(
      userId,
      `%${escapeLike(folded)}%`,
      SEARCH_LIMIT + 1,
    );

    const reports: MyReportSearchItem[] = rows
      .slice(0, SEARCH_LIMIT)
      .map((row) => ({
        id: row.id,
        reportDate: fromDateOnly(row.reportDate),
        title: row.title,
        status: row.status,
        submittedAt: row.submittedAt?.toISOString() ?? null,
        isImportant: row.isImportant,
        snippet: searchSnippet(searchPlainText(row.body), folded),
        matchedAttachments: row.attachmentNames.filter((name) =>
          foldTurkish(name).includes(folded),
        ),
      }));

    return { query: text, reports, hasMore: rows.length > SEARCH_LIMIT };
  }

  /** Taslağı kaydeder (yoksa oluşturur). */
  saveDraft(userId: number, input: SaveReportInput): Promise<DailyReportItem> {
    return this.save(userId, input, "DRAFT");
  }

  /** Taslağı (yoksa yeni bir raporu) gönderir. Gönderilen rapor bir daha değişmez. */
  submit(userId: number, input: SaveReportInput): Promise<DailyReportItem> {
    return this.save(userId, input, "SUBMITTED");
  }

  // ---------- Gelen raporlar ----------

  /**
   * Admin o günün bütün raporlarını, diğerleri kendilerine gönderilenleri görür.
   * "Göndermeyenler": Admin için rapor yazması beklenen herkes,
   * diğerleri için son 30 günde kendisine rapor göndermiş kişiler.
   */
  async getInbox(
    viewerId: number,
    role: string,
    date?: string,
  ): Promise<ReportsInboxResponse> {
    const today = todayInIstanbul();
    const day = date ?? today;

    if (day > today) {
      return { date: day, today, reports: [], missing: [] };
    }

    const dayDate = toDateOnly(day);
    const isAdmin = role === "ADMIN";

    const [reports, expected] = await Promise.all([
      this.dailyReportRepository.findSubmittedForDay(
        dayDate,
        viewerId,
        isAdmin,
      ),
      isAdmin
        ? this.dailyReportRepository.findReportWriters()
        : this.dailyReportRepository.findUsualSenders(
          viewerId,
          new Date(dayDate.getTime() - USUAL_SENDER_DAYS * DAY_MS),
          dayDate,
        ),
    ]);

    const writerIds = new Set(reports.map((report) => report.userId));
    const missing = expected.filter(
      (person) => person.id !== viewerId && !writerIds.has(person.id),
    );

    // Ekranda ekiplere göre ayırabilmek için herkesin ekipleri tek sorguda alınır.
    // Rapor yazanların o günkü müşteri ziyaretleri raporun altında gösterilir.
    const [teamsByUser, dayVisits, commentCounts] = await Promise.all([
      this.dailyReportRepository.findTeamsOfUsers([
        ...writerIds,
        ...missing.map((person) => person.id),
      ]),
      this.dailyReportRepository.findSalesVisitsOfDay([...writerIds], dayDate),
      // Listede yazışması olan raporlar belli olsun diye mesaj sayıları
      // (Admin için bütün yazışmalar)
      this.dailyReportRepository.countCommentsByReport(
        reports.map((report) => report.id),
        viewerId,
        isAdmin,
      ),
    ]);
    const visitsByRep = groupVisitsByRep(dayVisits);

    return {
      date: day,
      today,
      reports: reports.map((report) =>
        Object.assign(
          this.serializeTeam(
            report,
            viewerId,
            this.teamsOf(report, teamsByUser),
            visitsByRep.get(report.userId) ?? [],
          ),
          { commentCount: commentCounts.get(report.id) ?? 0 },
        ),
      ),
      missing: missing.map((person) => ({
        ...person,
        phone: null,
        teams: teamsByUser.get(person.id) ?? [],
      })),
    };
  }

  /**
   * Gelen raporlar ekranında seçili günün altındaki önceki günler.
   * Gün gün yüklenir: her seferde en az HISTORY_PAGE_SIZE rapor gelir ama
   * bir gün asla yarıda bölünmez (o günün raporlarının hepsi birlikte gelir).
   * Görme kuralı getInbox ile aynı.
   */
  async getInboxHistory(
    viewerId: number,
    role: string,
    options: { before?: string; authorId?: number },
  ): Promise<ReportsHistoryResponse> {
    const today = todayInIstanbul();
    const before =
      options.before && isValidDateString(options.before) && options.before <= today
        ? options.before
        : today;
    const scope = {
      viewerId,
      isAdmin: role === "ADMIN",
      authorId: options.authorId,
    };

    // En yeni HISTORY_PAGE_SIZE raporun uzandığı en eski gün, sayfanın sınırı olur.
    const days = await this.dailyReportRepository.findHistoryDays({
      ...scope,
      before: toDateOnly(before),
      take: HISTORY_PAGE_SIZE,
    });
    if (days.length === 0) {
      return { before, reports: [], nextBefore: null };
    }

    const oldestDay = days[days.length - 1]!;
    const [reports, hasMore] = await Promise.all([
      this.dailyReportRepository.findSubmittedBetween({
        ...scope,
        from: oldestDay,
        before: toDateOnly(before),
      }),
      this.dailyReportRepository.hasSubmittedBefore({ ...scope, before: oldestDay }),
    ]);
    const isAdmin = scope.isAdmin;

    // Müşteri ziyaretleri gün gün alınır (bir sayfada en fazla birkaç gün olur).
    const usersByDay = new Map<number, { date: Date; userIds: Set<number> }>();
    for (const report of reports) {
      const key = report.reportDate.getTime();
      const entry = usersByDay.get(key) ?? {
        date: report.reportDate,
        userIds: new Set<number>(),
      };
      entry.userIds.add(report.userId);
      usersByDay.set(key, entry);
    }

    const [teamsByUser, visitsByDay, commentCounts] = await Promise.all([
      this.dailyReportRepository.findTeamsOfUsers([
        ...new Set(reports.map((report) => report.userId)),
      ]),
      Promise.all(
        [...usersByDay.entries()].map(async ([key, entry]) => {
          const visits = await this.dailyReportRepository.findSalesVisitsOfDay(
            [...entry.userIds],
            entry.date,
          );
          return [key, groupVisitsByRep(visits)] as const;
        }),
      ).then((pairs) => new Map(pairs)),
      this.dailyReportRepository.countCommentsByReport(
        reports.map((report) => report.id),
        viewerId,
        isAdmin,
      ),
    ]);

    return {
      before,
      reports: reports.map((report) =>
        Object.assign(
          this.serializeTeam(
            report,
            viewerId,
            this.teamsOf(report, teamsByUser),
            visitsByDay.get(report.reportDate.getTime())?.get(report.userId) ?? [],
          ),
          { commentCount: commentCounts.get(report.id) ?? 0 },
        ),
      ),
      // Devamı: bu sayfanın en eski gününden öncesi
      nextBefore: hasMore ? fromDateOnly(oldestDay) : null,
    };
  }

  /** Raporu okundu olarak işaretler. Yalnızca raporu görebilen kişi işaretleyebilir. */
  async markRead(
    viewerId: number,
    role: string,
    reportId: number,
  ): Promise<TeamReportItem> {
    let report = await this.dailyReportRepository.findTeamReport(reportId);

    const isAuthor = !!report && report.userId === viewerId;
    const canView =
      !!report &&
      report.status === "SUBMITTED" &&
      (role === "ADMIN" ||
        isAuthor ||
        report.recipients.some((item) => item.userId === viewerId));

    // Yetkisi olmayana raporun varlığı bile belli edilmez.
    if (!report || !canView) {
      throw new AppError("Rapor bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "REPORT_NOT_FOUND",
      });
    }

    // Yazan kendi raporunu açınca "okudu" sayılmaz (okuyanlar listesine girmez)
    if (!isAuthor && !report.reads.some((read) => read.userId === viewerId)) {
      await this.dailyReportRepository.markRead(reportId, viewerId);
      report = await this.dailyReportRepository.findTeamReport(reportId);
    }

    // Okundu işaretlenen rapor ekranda aynı ekip grubunda kalsın diye ekipler de gönderilir.
    const [teamsByUser, dayVisits] = await Promise.all([
      this.dailyReportRepository.findTeamsOfUsers([report!.userId]),
      this.dailyReportRepository.findSalesVisitsOfDay(
        [report!.userId],
        report!.reportDate,
      ),
    ]);

    return this.serializeTeam(
      report!,
      viewerId,
      this.teamsOf(report!, teamsByUser),
      dayVisits.map(toReportSalesVisit),
    );
  }

  /**
   * Raporun gösterileceği ekipler: gönderildiği andaki ekipler.
   * Bu bilgi tutulmadan önce gönderilmiş raporlarda kişinin bugünkü ekipleri.
   */
  private teamsOf(
    report: { userId: number; authorTeams: unknown },
    current: Map<number, TeamRef[]>,
  ): TeamRef[] {
    if (Array.isArray(report.authorTeams)) {
      return report.authorTeams as TeamRef[];
    }
    return current.get(report.userId) ?? [];
  }

  /**
   * Menüdeki rozet için: son 7 günün okunmamış raporları.
   * onlyImportant: yalnız "Önemli" işaretli olanlar (bildirim zilindeki "!").
   */
  getUnreadCount(viewerId: number, role: string, onlyImportant = false): Promise<number> {
    const today = toDateOnly(todayInIstanbul());
    const since = new Date(today.getTime() - (UNREAD_DAYS - 1) * DAY_MS);

    return this.dailyReportRepository.countUnread(
      viewerId,
      role === "ADMIN",
      since,
      onlyImportant,
    );
  }

  /**
   * "Gelen raporlar" ekranını görebilir mi?
   * İzni olanlar, ekip yöneticileri ve kendisine en az bir rapor gönderilmiş olanlar.
   */
  async canViewInbox(userId: number, hasPermission: boolean): Promise<boolean> {
    if (hasPermission) return true;
    if (await this.dailyReportRepository.managesAnyTeam(userId)) return true;
    return this.dailyReportRepository.hasReceivedReport(userId);
  }

  // ---------- Ekip durumu ----------

  /**
   * Ekipler, üyeleri, o gün rapor gönderip göndermedikleri ve izinleri.
   * Yönetici yalnızca yönettiği ekipleri görür. Admin bütün ekipleri ve
   * "Ekipsiz" grubunu görür. Ekibin yöneticisi de ekibin listesindedir
   * (ayrı bir "Yöneticiler" grubu yok); kim olduğu team.manager'dan anlaşılır.
   * Rapor içeriği dönmez; yalnızca gönderim saatleri.
   */
  async getMyTeams(
    viewerId: number,
    role: string,
    date?: string,
    /** Rapor takviminde kişi kendini de görür; Ekip ekranında görmez */
    includeViewer = false,
  ): Promise<MyTeamsResponse> {
    const today = todayInIstanbul();
    const day = date ?? today;
    const isAdmin = role === "ADMIN";

    type Person = Awaited<
      ReturnType<DailyReportRepository["findAllTeamManagers"]>
    >[number];

    const teams: {
      id: number;
      name: string;
      manager: { id: number; fullName: string } | null;
      people: Person[];
    }[] = (
      await this.dailyReportRepository.findTeamsWithMembers(
        isAdmin ? null : viewerId,
      )
    ).map((team) => {
      const people = team.members.map((member) => member.user);
      // Yönetici ekibin üyesi olarak kayıtlı değilse listenin başına eklenir
      const { isActive: managerIsActive, ...manager } = team.manager;
      if (managerIsActive && !people.some((person) => person.id === manager.id)) {
        people.unshift(manager);
      }
      return {
        id: team.id,
        name: team.name,
        manager: {
          id: team.manager.id,
          fullName: `${team.manager.firstName} ${team.manager.lastName}`,
        },
        people,
      };
    });

    if (isAdmin) {
      const withoutTeam =
        await this.dailyReportRepository.findPeopleWithoutTeam();
      if (withoutTeam.length > 0) {
        teams.push({ id: -2, name: "Ekipsiz", manager: null, people: withoutTeam });
      }
    }

    const ids = [
      ...new Set(teams.flatMap((team) => team.people.map((p) => p.id))),
    ].filter((id) => includeViewer || id !== viewerId);
    const dayDate = toDateOnly(day);

    const [reports, leaves] = await Promise.all([
      day > today
        ? Promise.resolve([])
        : this.dailyReportRepository.findSubmittedTimesForDay(ids, dayDate),
      this.dailyReportRepository.findLeavesForDay(ids, dayDate),
    ]);

    const timesByUser = new Map<number, string[]>();
    for (const report of reports) {
      if (!report.submittedAt) continue;
      const list = timesByUser.get(report.userId) ?? [];
      list.push(report.submittedAt.toISOString());
      timesByUser.set(report.userId, list);
    }

    const leaveByUser = new Map<number, LeaveItem>();
    for (const leave of leaves) {
      // Aynı gün birden fazla izin varsa tam gün olan öncelikli
      const current = leaveByUser.get(leave.userId);
      if (!current || leave.period === "FULL_DAY") {
        leaveByUser.set(leave.userId, this.serializeLeave(leave));
      }
    }

    return {
      date: day,
      today,
      canManageLeaves: true,
      teams: teams.map((team) => ({
        id: team.id,
        name: team.name,
        manager: team.manager,
        members: team.people
          .filter((person) => includeViewer || person.id !== viewerId)
          .map((person) => {
            const times = timesByUser.get(person.id) ?? [];
            return {
              id: person.id,
              firstName: person.firstName,
              lastName: person.lastName,
              phone: person.phone,
              email: person.email,
              reportCount: times.length,
              lastSubmittedAt:
                times.length > 0 ? times[times.length - 1] : null,
              leave: leaveByUser.get(person.id) ?? null,
            };
          }),
      })),
    };
  }

  // ---------- Rapor takvimi ----------

  /**
   * Kişiler × günler: kim hangi gün rapor gönderdi, kim izinliydi.
   * Yalnız "Rapor takvimini görüntüle" yetkisi olanlar çağırır (route'ta).
   * - "Herkesi görüntüle" yetkisi olan: bütün ekipler ve Ekipsiz. Admin de
   *   bu yetkiye bağlıdır (Yetkilendirme'den kaldırılabilir).
   * - Diğerleri: yönettiği ekipler (Ekip ekranıyla aynı) ve kendisine rapor
   *   gönderen ekip dışı kişiler ("Diğer").
   * Rapor içeriği dönmez; açma yetkisi (Admin ya da alıcı) raporla birlikte
   * bildirilir: takvim yetkisiyle rapor içeriği açılmaz.
   */
  async getReportCalendar(
    viewerId: number,
    role: string,
    from: string,
    to: string,
    canSeeAll = false,
  ): Promise<ReportCalendarResponse> {
    const isAdmin = role === "ADMIN";
    // Admin olmak tek başına yetmez: herkesi görmek yetkiye bağlı
    const seeAll = canSeeAll;
    // Herkesi görebilen Admin görünümünü alır; diğerleri (Admin dahil)
    // yalnız yönettiği ekipleri
    // Kişi kendini de kendi ekibinde görür
    const teamsData = await this.getMyTeams(
      viewerId,
      seeAll ? "ADMIN" : "USER",
      to,
      true,
    );

    const people = new Map<number, { id: number; firstName: string; lastName: string }>();
    for (const team of teamsData.teams) {
      for (const member of team.members) {
        people.set(member.id, {
          id: member.id,
          firstName: member.firstName,
          lastName: member.lastName,
        });
      }
    }

    const fromDate = toDateOnly(from);
    const toDate = toDateOnly(to);
    const [rows, leaves] = await Promise.all([
      this.dailyReportRepository.findCalendarReports({
        viewerId,
        isAdmin: seeAll,
        userIds: [...people.keys()],
        from: fromDate,
        to: toDate,
      }),
      people.size === 0
        ? Promise.resolve([])
        : this.dailyReportRepository.findLeavesInRange(
          [...people.keys()],
          fromDate,
          toDate,
        ),
    ]);

    // Ekip dışından gelen raporların yazarları "Diğer" grubunda
    const otherIds: number[] = [];
    for (const row of rows) {
      if (!people.has(row.userId)) {
        people.set(row.userId, {
          id: row.user.id,
          firstName: row.user.firstName,
          lastName: row.user.lastName,
        });
        otherIds.push(row.userId);
      }
    }

    const teams = teamsData.teams.map((team) => ({
      id: team.id,
      name: team.name,
      manager: team.manager,
      memberIds: team.members.map((member) => member.id),
    }));
    if (otherIds.length > 0) {
      teams.push({ id: -3, name: "Diğer", manager: null, memberIds: otherIds });
    }

    const holidays = [...LEAVE_HOLIDAYS.values()]
      .filter((holiday) => holiday.date >= from && holiday.date <= to)
      .map((holiday) => ({
        date: holiday.date,
        name: holiday.name,
        half: holiday.half ?? false,
      }));

    return {
      from,
      to,
      today: todayInIstanbul(),
      holidays,
      teams,
      people: [...people.values()].sort((a, b) =>
        `${a.firstName} ${a.lastName}`.localeCompare(
          `${b.firstName} ${b.lastName}`,
          "tr",
        ),
      ),
      reports: rows.map((row) => ({
        id: row.id,
        userId: row.userId,
        reportDate: fromDateOnly(row.reportDate),
        title: row.title,
        isImportant: row.isImportant,
        submittedAt: row.submittedAt?.toISOString() ?? null,
        // Kendi raporunu, Admin her raporu, alıcı kendisine geleni açar
        canOpen:
          isAdmin || row.userId === viewerId || row.recipients.length > 0,
        isReadByMe: row.reads.length > 0,
      })),
      leaves: leaves
        .filter((leave) => leave.status === "APPROVED")
        .map((leave) => ({ ...this.serializeLeave(leave), userId: leave.userId })),
    };
  }

  // ---------- İzinler ----------

  /**
   * Yönetici (ekibine) ya da son onaycı (yöneticisi olmayanlara) doğrudan
   * izin girer; izin onaylı başlar.
   */
  async createLeave(
    viewerId: number,
    role: string,
    input: LeaveInput,
  ): Promise<LeaveItem> {
    void role;
    await this.assertCanManageLeave(viewerId, input.userId);
    const byManager = await this.dailyReportRepository.isManagerOf(viewerId, input.userId);

    const prepared = this.prepareLeave(input);
    await this.assertNoOverlap(input.userId, prepared);
    await this.assertExcuseLimits(input.userId, prepared);

    const now = new Date();
    const leave = await this.dailyReportRepository.createLeave({
      ...prepared,
      userId: input.userId,
      createdById: viewerId,
      // Yöneticinin (ya da yöneticisi olmayan kişi için Admin'in) girdiği izin
      // doğrudan kesinleşir; ikinci bir onay adımı yoktur.
      status: "APPROVED" as const,
      decidedById: viewerId,
      decidedAt: now,
      ...(byManager ? { managerApprovedById: viewerId, managerApprovedAt: now } : {}),
    });

    this.notifier.notifyEmployee(leave.id);
    this.notifier.notifyInfo(leave.id);

    return this.serializeLeave(leave);
  }

  /**
   * Çalışan kendisi için izin talep eder.
   * Ekipteyse yöneticisi onaylar (tek onay). Yöneticisi yoksa (ekipsiz ya da
   * kendisi yönetici) talep "Yöneticisi olmayanların izinlerini onayla"
   * yetkisi olan kişiye (Erkan Bey) gider. İK yalnızca bilgilendirilir.
   */
  async requestLeave(
    userId: number,
    input: LeaveRequestInput,
  ): Promise<Omit<LeaveItem, "workDays"> & { workDays: number | null }> {
    const prepared = this.prepareLeave(input);
    await this.assertNoOverlap(userId, prepared);
    await this.assertExcuseLimits(userId, prepared);

    const hasManager = await this.dailyReportRepository.hasManager(userId);
    const leave = await this.dailyReportRepository.createLeave({
      ...prepared,
      userId,
      status: hasManager ? "PENDING" : "MANAGER_APPROVED",
      createdById: userId,
    });

    this.notifier.notifyApprovers(leave.id);

    // Talep eden çalışana gün bilgisi dönmez
    const item = this.serializeLeave(leave);
    return EMPLOYEE_SEES_LEAVE_DAYS ? item : this.hideLeaveDays(item);
  }

  /**
   * Talebi onaylar ya da reddeder (tek onay):
   * - PENDING (ekipte olan): kişinin yöneticisi onaylarsa → APPROVED
   * - MANAGER_APPROVED (yöneticisi olmayan): son onaycı onaylarsa → APPROVED
   * Reddeden kim olursa olsun talep REJECTED olur.
   */
  async decideLeave(
    viewerId: number,
    role: string,
    leaveId: number,
    approve: boolean,
    note?: string,
  ): Promise<void> {
    void role;
    const leave = await this.findLeaveOrFail(leaveId);
    const now = new Date();
    const decisionNote = note?.trim() || null;

    // Kimse kendi izin talebini onaylayamaz / reddedemez
    if (leave.userId === viewerId) {
      throw new AppError("Kendi izin talebini onaylayamaz ya da reddedemezsin.", {
        statusCode: HTTP_STATUS.FORBIDDEN,
        code: "FORBIDDEN",
      });
    }

    // Kanuni süreyi aşan mazeret izni onaylanamaz (eski talepler için de)
    if (approve) await this.assertExcuseLimits(leave.userId, leave, leave.id);

    if (leave.status === "MANAGER_APPROVED") {
      if (!(await this.dailyReportRepository.isFinalLeaveApprover(viewerId))) {
        throw new AppError("Bu talebi yalnızca yöneticisi olmayanların izinlerini onaylayan kişi sonuçlandırabilir.", {
          statusCode: HTTP_STATUS.FORBIDDEN,
          code: "FORBIDDEN",
        });
      }
    } else if (leave.status === "PENDING") {
      await this.assertCanManageLeave(viewerId, leave.userId);

      // Yönetici onayı yeterli: izin kesinleşir, Admin'lere yalnızca bilgi gider
      if (approve) {
        await this.dailyReportRepository.updateLeaveStatus(leaveId, {
          status: "APPROVED",
          managerApprovedById: viewerId,
          managerApprovedAt: now,
          decidedById: viewerId,
          decidedAt: now,
          decisionNote,
        });
        this.notifier.notifyEmployee(leaveId);
        this.notifier.notifyInfo(leaveId);
        return;
      }
    } else {
      throw this.leaveError("Bu talep zaten sonuçlanmış.");
    }

    await this.dailyReportRepository.updateLeaveStatus(leaveId, {
      status: approve ? "APPROVED" : "REJECTED",
      decidedById: viewerId,
      decidedAt: now,
      decisionNote,
    });
    this.notifier.notifyEmployee(leaveId);
  }

  /**
   * Çalışan kendi iznini iptal eder:
   * - onay bekleyen talep: iptal (onaycının listesinden düşer)
   * - henüz başlamamış onaylı izin: onaysız iptal; yöneticisine ve İK'ya zilde bilgi
   * Başlamış izin için işe erken dönüş: returnToWork
   */
  async cancelOwnLeave(userId: number, leaveId: number): Promise<void> {
    const leave = await this.findLeaveOrFail(leaveId);

    if (leave.userId !== userId) {
      throw new AppError("İzin bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "LEAVE_NOT_FOUND",
      });
    }

    if (leave.status === "REJECTED" || leave.status === "CANCELLED") {
      throw this.leaveError("Bu talep zaten kapanmış.");
    }

    if (leave.status === "APPROVED") {
      const today = todayInIstanbul();
      const start = fromDateOnly(leave.startDate);
      // Bugünkü tek günlük izin (yarım gün / saatlik / 1 gün) de iptal edilebilir
      const singleToday =
        start === today && fromDateOnly(leave.endDate) === today;
      if (start < today || (start === today && !singleToday)) {
        throw this.leaveError(
          "Başlamış izin iptal edilemez; \"İşe döndüm\" ile dönüş tarihini seç.",
        );
      }
      await this.dailyReportRepository.ownerChangeLeave(leaveId, {
        status: "CANCELLED",
        ownerChangedAt: new Date(),
      });
      return;
    }

    await this.dailyReportRepository.updateLeaveStatus(leaveId, {
      status: "CANCELLED",
    });
  }

  /**
   * Çalışan işe erken döner: dönüş gününden itibaren kalan günler iptal olur,
   * yıllık izne geri eklenir. Dönüş iznin ilk günüyse izin tamamen iptal olur.
   * Onay gerekmez; yöneticisine ve İK'ya zilde bilgi düşer.
   */
  async returnToWork(
    userId: number,
    leaveId: number,
    returnDate: string,
  ): Promise<{ cancelled: boolean; endDate: string | null; workDays: number }> {
    const leave = await this.findLeaveOrFail(leaveId);

    if (leave.userId !== userId) {
      throw new AppError("İzin bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "LEAVE_NOT_FOUND",
      });
    }
    if (leave.status !== "APPROVED") {
      throw this.leaveError("Yalnızca onaylanmış izinde işe dönüş girilebilir.");
    }
    if (leave.realizedAt) {
      throw this.leaveError("Bu izin gerçekleşmiş; değişiklik için yöneticine haber ver.");
    }

    const today = todayInIstanbul();
    const start = fromDateOnly(leave.startDate);
    const end = fromDateOnly(leave.endDate);

    if (returnDate < today) {
      throw this.leaveError(
        "Dönüş tarihi bugünden önce olamaz. Geçmiş günler için yöneticine haber ver.",
      );
    }
    if (returnDate > end) {
      throw this.leaveError("Dönüş tarihi iznin son gününden sonra olamaz.");
    }

    const now = new Date();
    // Dönüş ilk gün (ya da öncesi): iznin hiçbir günü kullanılmıyor → tamamen iptal
    const newEnd = new Date(toDateOnly(returnDate).getTime() - DAY_MS)
      .toISOString()
      .slice(0, 10);
    const keptDays = returnDate <= start ? 0 : countWorkDays(start, newEnd);

    if (keptDays === 0) {
      await this.dailyReportRepository.ownerChangeLeave(leaveId, {
        status: "CANCELLED",
        ownerChangedAt: now,
      });
      return { cancelled: true, endDate: null, workDays: 0 };
    }

    await this.dailyReportRepository.ownerChangeLeave(leaveId, {
      endDate: toDateOnly(newEnd),
      workDays: keptDays,
      // İkinci kez erken dönülürse ilk asıl bitiş korunur
      originalEndDate: leave.originalEndDate ?? leave.endDate,
      ownerChangedAt: now,
    });
    return { cancelled: false, endDate: newEnd, workDays: keptDays };
  }

  /** Yönetici / Admin bir izni tamamen siler. */
  /**
   * Yönetici / Admin bir izni iptal eder. Kayıt silinmez; "İptal edildi"
   * olarak kalır ve iptal eden kişi kaydedilir.
   */
  async deleteLeave(viewerId: number, role: string, leaveId: number) {
    const leave = await this.findLeaveOrFail(leaveId);
    await this.assertCanManageLeave(viewerId, leave.userId);

    if (leave.status === "CANCELLED" || leave.status === "REJECTED") {
      throw this.leaveError("Bu izin zaten kapanmış.");
    }

    await this.dailyReportRepository.updateLeaveStatus(leaveId, {
      status: "CANCELLED",
      decidedById: viewerId,
      decidedAt: new Date(),
    });
    this.notifier.notifyEmployee(leaveId);
  }

  /** "İzinlerim": kişinin son bir yıldaki ve ilerideki izinleri, bu yıl kullandığı yıllık izin. */
  async getMyLeaves(userId: number): Promise<MyLeavesResponse> {
    const today = todayInIstanbul();
    const year = today.slice(0, 4);
    const since = new Date(toDateOnly(today).getTime() - 365 * DAY_MS);

    const [leaves, usedAnnualDays, unseen, balance] = await Promise.all([
      this.dailyReportRepository.findOwnLeaves(userId, since),
      this.dailyReportRepository.sumAnnualDays(
        userId,
        toDateOnly(`${year}-01-01`),
        toDateOnly(`${year}-12-31`),
      ),
      this.dailyReportRepository.findUnseenDecisions(userId),
      this.getAnnualBalances([userId]).then((map) => map.get(userId)!),
    ]);

    // Kalan iznin hareket dökümü (devir, eklenen haklar, düşülen izinler)
    const [allRows, profiles] = await Promise.all([
      this.dailyReportRepository.findOwnLeaves(userId, new Date(0)),
      this.dailyReportRepository.findLeaveProfiles([userId]),
    ]);
    const birth = profiles.get(userId)?.birthDate;
    const { ledger, nextGrant } = buildLeaveLedger(
      balance,
      birth ? fromDateOnly(birth) : null,
      allRows.map((leave) => this.serializeLeaveRow(leave, [])),
      today,
    );

    // Yeni sonuçlananlar bu açılışta "Yeni" etiketiyle gösterilir, sonra görüldü sayılır
    const unseenIds = new Set(unseen.map((leave) => leave.id));
    await this.dailyReportRepository.markLeavesSeen([...unseenIds]);

    const rows = leaves.map((leave) => ({
      ...this.serializeLeaveRow(leave, [], userId),
      isNew: unseenIds.has(leave.id),
    }));

    // Çalışan izin gün bilgilerini (kalan / kullanılan / iş günü) görmez;
    // bunları yalnızca yetkililer görür (İzin talepleri, kişi kartı).
    if (!EMPLOYEE_SEES_LEAVE_DAYS) {
      return {
        today,
        year: Number(year),
        showDays: false,
        usedAnnualDays: null,
        balance: null,
        ledger: [],
        nextGrant: null,
        excuseBalances: [],
        leaves: rows.map((row) => this.hideLeaveDays(row)),
      };
    }

    return {
      today,
      year: Number(year),
      showDays: true,
      usedAnnualDays,
      balance,
      ledger,
      nextGrant,
      // Mazeret izni hakları çalışana gösterilmez (kişi kartında İK'ya bilgi olarak durur)
      excuseBalances: [],
      leaves: rows,
    };
  }

  /** Çalışana giden izin kaydından gün bilgisini çıkarır */
  private hideLeaveDays<T extends { workDays: number }>(
    leave: T,
  ): Omit<T, "workDays" | "annualRemaining" | "excuseInfo"> & { workDays: null } {
    const {
      workDays: _workDays,
      annualRemaining: _annualRemaining,
      excuseInfo: _excuseInfo,
      ...rest
    } = leave as T & { annualRemaining?: unknown; excuseInfo?: unknown };
    void _workDays;
    void _annualRemaining;
    void _excuseInfo;
    return { ...rest, workDays: null };
  }

  /** Kişi kartı › İzinler: yıllık izin durumu ve kişinin bütün izinleri */
  async getPersonLeaves(viewerId: number, userId: number): Promise<PersonLeavesResponse> {
    await this.assertPersonExists(userId);
    const today = todayInIstanbul();
    const [rows, balances, profiles] = await Promise.all([
      this.dailyReportRepository.findOwnLeaves(userId, new Date(0)),
      this.getAnnualBalances([userId]),
      this.dailyReportRepository.findLeaveProfiles([userId]),
    ]);

    const balance = balances.get(userId)!;
    const leaves = rows.map((leave) => this.serializeLeaveRow(leave, [], viewerId));
    const birth = profiles.get(userId)?.birthDate;
    const { ledger, nextGrant } = buildLeaveLedger(
      balance,
      birth ? fromDateOnly(birth) : null,
      leaves,
      today,
    );

    const excuseBalances = await this.getExcuseBalances(userId);

    return { today, balance, leaves, ledger, nextGrant, excuseBalances };
  }

  /** Kişi kartı › İzinler: Excel'den devir (gün boş → devir kaldırılır) */
  async setLeaveOpening(
    actorId: number,
    userId: number,
    input: LeaveOpeningInput,
  ): Promise<AnnualBalance> {
    await this.assertPersonExists(userId);
    const days = input.days ?? null;
    if (days !== null && !input.date) {
      throw this.leaveError("Bakiyenin hangi tarihe ait olduğunu seçin.");
    }

    await this.dailyReportRepository.setLeaveOpening(userId, {
      days,
      date: days === null || !input.date ? null : toDateOnly(input.date),
      note: days === null ? null : input.note?.trim() || null,
      updatedById: actorId,
    });

    const balances = await this.getAnnualBalances([userId]);
    return balances.get(userId)!;
  }

  private async assertPersonExists(userId: number): Promise<void> {
    if (!(await this.dailyReportRepository.personExists(userId))) {
      throw new AppError("Kişi bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "PERSON_NOT_FOUND",
      });
    }
  }

  private get notifier(): LeaveNotifier {
    return new LeaveNotifier(this.dailyReportRepository);
  }

  // ---------- İzin belgeleri (sağlık raporu vb.) ----------

  /** Belge ekler: izin sahibi ya da izni yönetebilen kişi; kapanmış izne eklenmez */
  async addLeaveAttachment(
    viewerId: number,
    role: string,
    leaveId: number,
    file: Express.Multer.File,
  ): Promise<void> {
    try {
      const leave = await this.findLeaveOrFail(leaveId);

      if (leave.userId !== viewerId) {
        await this.assertCanManageLeave(viewerId, leave.userId);
      }
      if (leave.status === "CANCELLED" || leave.status === "REJECTED") {
        throw this.leaveError("Kapanmış izne belge eklenemez.");
      }
      if (
        (await this.dailyReportRepository.countLeaveAttachments(leaveId)) >=
        LEAVE_ATTACHMENT_MAX
      ) {
        throw this.leaveError(
          `Bir izne en fazla ${LEAVE_ATTACHMENT_MAX} belge eklenebilir.`,
        );
      }

      const fileName = cleanFileName(file.originalname);
      await this.dailyReportRepository.createLeaveAttachment({
        leaveId,
        fileName,
        storedName: file.filename,
        mimeType: mimeForFile(fileName) ?? "application/octet-stream",
        size: file.size,
        uploadedById: viewerId,
      });
    } catch (error) {
      await removeStoredFile(file.filename);
      throw error;
    }
  }

  /** Belgeyi siler: yalnızca izin sahibi, izin henüz sonuçlanmamışken */
  async deleteLeaveAttachment(userId: number, attachmentId: number): Promise<void> {
    const attachment =
      await this.dailyReportRepository.findLeaveAttachment(attachmentId);

    if (!attachment || attachment.leave.userId !== userId) {
      throw new AppError("Dosya bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "ATTACHMENT_NOT_FOUND",
      });
    }
    if (
      attachment.leave.status !== "PENDING" &&
      attachment.leave.status !== "MANAGER_APPROVED"
    ) {
      throw this.leaveError("Sonuçlanmış iznin belgesi silinemez.");
    }

    await this.dailyReportRepository.deleteLeaveAttachment(attachmentId);
    await removeStoredFile(attachment.storedName);
  }

  /**
   * Bağlantıdaki anahtarı ve yetkiyi kontrol eder. Görebilenler: izin sahibi,
   * kişinin yöneticisi, Admin ve son onay yetkisi olanlar.
   */
  async getLeaveAttachmentFile(attachmentId: number, token: string) {
    const viewerId = verifyLeaveAttachmentToken(token, attachmentId);

    if (!viewerId) {
      throw new AppError(
        "Dosya bağlantısının süresi dolmuş. Sayfayı yenileyip tekrar dene.",
        { statusCode: HTTP_STATUS.FORBIDDEN, code: "FILE_LINK_EXPIRED" },
      );
    }

    const attachment =
      await this.dailyReportRepository.findLeaveAttachment(attachmentId);
    const ownerId = attachment?.leave.userId;

    const canView =
      ownerId !== undefined &&
      (ownerId === viewerId ||
        (await this.dailyReportRepository.isManagerOf(viewerId, ownerId)) ||
        (await this.dailyReportRepository.userHasPermission(
          viewerId,
          "leaves:approve",
        )));

    if (!attachment || !canView) {
      throw new AppError("Dosya bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "ATTACHMENT_NOT_FOUND",
      });
    }

    return {
      path: storedFilePath(attachment.storedName),
      fileName: attachment.fileName,
      mimeType: attachment.mimeType,
      inline: isInlineViewable(attachment.mimeType),
    };
  }

  /** Resmi tatiller (izin formu ve takvim için) */
  getHolidays(): LeaveHolidaysResponse {
    return { holidays: holidayList() };
  }

  /**
   * Kişilerin bu izin yılındaki yıllık izin durumu: hak, kullanılan,
   * onay bekleyen ve kalan gün. İşe başlama tarihi kişi kartından okunur
   * (resmi tarih, yoksa gerçek tarih).
   */
  private async getAnnualBalances(
    userIds: number[],
  ): Promise<Map<number, AnnualBalance>> {
    const today = todayInIstanbul();
    const profiles = await this.dailyReportRepository.findLeaveProfiles(userIds);
    const result = new Map<number, AnnualBalance>();

    await Promise.all(
      userIds.map(async (userId) => {
        const profile = profiles.get(userId);
        const start = profile?.startDate ? fromDateOnly(profile.startDate) : null;
        const birth = profile?.birthDate ? fromDateOnly(profile.birthDate) : null;
        const opening =
          profile?.openingDays !== null &&
            profile?.openingDays !== undefined &&
            profile.openingDate
            ? {
              days: profile.openingDays,
              date: fromDateOnly(profile.openingDate),
              note: profile.openingNote,
            }
            : null;

        // Devir girilmişse: devir + o tarihten sonra dolan kanuni haklar
        // − o tarihte ve sonrasında başlayan yıllık izinler
        if (opening) {
          const from = toDateOnly(opening.date);
          const until = toDateOnly("2100-12-31");
          const [used, pending, planned] = await Promise.all([
            this.dailyReportRepository.sumAnnualDays(userId, from, until),
            this.dailyReportRepository.sumPendingAnnualDays(userId, from, until),
            this.dailyReportRepository.sumPlannedAnnualDays(userId, from, until),
          ]);
          const current = start ? annualEntitlement(start, birth, today) : null;
          const entitled = start ? grantedSince(start, birth, opening.date, today) : 0;

          result.set(userId, {
            startDate: start,
            serviceYears: current?.serviceYears ?? null,
            entitled,
            used,
            pending,
            remaining: Math.round((opening.days + entitled - used) * 10) / 10,
            planned,
            available: Math.round((opening.days + entitled - used - planned) * 10) / 10,
            periodStart: current?.periodStart ?? null,
            periodEnd: current?.periodEnd ?? null,
            opening,
          });
          return;
        }

        // Kalan izin elle girilmeden (devir) hesap yapılmaz: işe giriş tarihi
        // olsa bile önce İK kişinin şu anki kalan iznini girer, yıldönümlerinde
        // kanuni hak bundan sonra kendiliğinden eklenir.
        if (!opening) {
          const current = start ? annualEntitlement(start, birth, today) : null;
          result.set(userId, {
            startDate: start,
            serviceYears: current?.serviceYears ?? null,
            entitled: null,
            used: 0,
            pending: 0,
            remaining: null,
            planned: 0,
            available: null,
            periodStart: current?.periodStart ?? null,
            periodEnd: current?.periodEnd ?? null,
            opening: null,
          });
          return;
        }

        if (!start) {
          result.set(userId, {
            startDate: null,
            serviceYears: null,
            entitled: null,
            used: 0,
            pending: 0,
            remaining: null,
            periodStart: null,
            periodEnd: null,
            planned: 0,
            available: null,
            opening: null,
          });
          return;
        }

        const { entitled, serviceYears, periodStart, periodEnd } =
          annualEntitlement(start, birth, today);
        const [used, pending, planned] = await Promise.all([
          this.dailyReportRepository.sumAnnualDays(
            userId,
            toDateOnly(periodStart),
            toDateOnly(periodEnd),
          ),
          this.dailyReportRepository.sumPendingAnnualDays(
            userId,
            toDateOnly(periodStart),
            toDateOnly(periodEnd),
          ),
          this.dailyReportRepository.sumPlannedAnnualDays(
            userId,
            toDateOnly(periodStart),
            toDateOnly(periodEnd),
          ),
        ]);

        result.set(userId, {
          startDate: start,
          serviceYears,
          entitled,
          used,
          pending,
          remaining: entitled - used,
          planned,
          available: entitled - used - planned,
          periodStart,
          periodEnd,
          opening: null,
        });
      }),
    );

    return result;
  }

  /** Menü rozeti: çalışanın görmediği sonuçlanmış izin sayısı */
  async getUnseenLeaveDecisionCount(userId: number): Promise<number> {
    const unseen = await this.dailyReportRepository.findUnseenDecisions(userId);
    return unseen.length;
  }

  /**
   * Aynı kişinin aynı saatlere denk gelen ikinci bir izni olamaz.
   * Tam gün her şeyle çakışır; öğleden önce / sonra ve saatlik izinler
   * saatleri çakışmıyorsa aynı güne birlikte girilebilir.
   */
  private async assertNoOverlap(
    userId: number,
    leave: {
      period: string;
      startDate: Date;
      endDate: Date;
      startTime: string | null;
      endTime: string | null;
    },
  ): Promise<void> {
    const existing =
      await this.dailyReportRepository.findActiveLeavesOverlapping(
        userId,
        leave.startDate,
        leave.endDate,
      );

    const minutes = (time: string) => {
      const [h, m] = time.split(":").map(Number);
      return h * 60 + m;
    };
    const interval = (item: {
      period: string;
      startTime: string | null;
      endTime: string | null;
    }): [number, number] => {
      if (item.period === "MORNING") return [0, 13 * 60];
      if (item.period === "AFTERNOON") return [13 * 60, 24 * 60];
      if (item.period === "HOURS" && item.startTime && item.endTime) {
        return [minutes(item.startTime), minutes(item.endTime)];
      }
      return [0, 24 * 60];
    };

    const [aStart, aEnd] = interval(leave);
    const conflict = existing.find((other) => {
      const [bStart, bEnd] = interval(other);
      return aStart < bEnd && bStart < aEnd;
    });

    if (conflict) {
      const item = this.serializeLeave(conflict);
      const statusLabel =
        conflict.status === "APPROVED" ? "onaylı" : "onay bekleyen";
      const range =
        item.startDate === item.endDate
          ? item.startDate
          : `${item.startDate} – ${item.endDate}`;
      throw this.leaveError(
        `Bu tarihte zaten ${statusLabel} bir izin var (${range}). Aynı saatlere ikinci izin girilemez.`,
      );
    }
  }

  /**
   * İzinler sekmesi: tarih aralığına denk gelen onaylı ve bekleyen izinler,
   * ayrıca tarihten bağımsız bütün bekleyen talepler.
   * Admin herkesinkini, yönetici yalnızca kendi ekiplerindekileri görür.
   */
  async listLeaves(
    viewerId: number,
    role: string,
    from: string,
    to: string,
    /** "team": tüm şirketi görebilen kişi yalnızca kendi ekibine bakar */
    scope?: "team" | "all",
  ): Promise<LeaveListResponse & { canCancel: boolean }> {
    if (to < from) {
      throw this.leaveError("Bitiş tarihi başlangıçtan önce olamaz.");
    }

    const managed = await this.dailyReportRepository.findManagedMemberIds(viewerId);
    const finalApprover = await this.dailyReportRepository.isFinalLeaveApprover(viewerId);
    const userIds =
      role === "ADMIN" && scope === "team" ? managed : await this.leaveScope(viewerId, role);
    const [leaves, pending] = await Promise.all([
      this.dailyReportRepository.findLeavesInRange(
        userIds,
        toDateOnly(from),
        toDateOnly(to),
        // Son onaycı, yöneticinin henüz onaylamadığı talepleri görmez
        role === "ADMIN" ? { viewerId, managedIds: managed } : undefined,
      ),
      this.dailyReportRepository.findPendingLeaves(managed, finalApprover),
    ]);

    const conflicts = await this.visibleAttendanceConflicts(finalApprover, managed);

    const teamsByUser = await this.dailyReportRepository.findTeamsOfUsers([
      ...leaves.map((leave) => leave.userId),
      ...pending.map((leave) => leave.userId),
      ...conflicts.map((leave) => leave.userId),
    ]);
    const row = (leave: LeaveWithPeople) =>
      this.serializeLeaveRow(leave, teamsByUser.get(leave.userId) ?? [], viewerId);

    // Onay bekleyenlerde kişinin kalan yıllık izni de gösterilir
    const balances = await this.getAnnualBalances([
      ...new Set(pending.map((leave) => leave.userId)),
    ]);
    // Onay bekleyen mazeret izinlerinde: bu talep hariç kullanılan / kalan hak
    const excuseInfo = new Map<number, ExcuseBalance | null>();
    for (const leave of pending) {
      if (leave.excuseReason) {
        excuseInfo.set(
          leave.id,
          await this.excuseUsage(
            leave.userId,
            leave.excuseReason,
            fromDateOnly(leave.startDate),
            leave.id,
          ),
        );
      }
    }
    const pendingRow = (leave: LeaveWithPeople) => ({
      ...row(leave),
      annualRemaining: balances.get(leave.userId)?.available ?? null,
      excuseInfo: excuseInfo.get(leave.id) ?? null,
    });

    return {
      from,
      to,
      today: todayInIstanbul(),
      canManage: userIds === null || userIds.length > 0,
      canSeeAll: role === "ADMIN",
      // İptal: kişinin yöneticisi ya da son onaycı (backend ayrıca kişi bazında kontrol eder)
      canCancel: managed.length > 0 || finalApprover,
      hasTeam: managed.length > 0,
      leaves: leaves.map(row),
      pending: pending.map(pendingRow),
      attendanceConflicts: conflicts.map(row),
    };
  }

  /* ---------- Bildirim: yeni onaylanan izinler ("X izinli") ---------- */
  // scope "all": İK (Tüm izinleri yönet) şirketteki herkesi görür.
  // scope "team": yönetici yalnızca kendi ekibini görür. İK zaten "all" ile
  // gördüğü için ona "team" bildirimi ayrıca gelmez (çift sayılmasın).

  /**
   * Bildirimlerin başladığı an: en son görüldüğü zaman. Hiç bakılmadıysa son
   * 7 gün (ilk açılışta eski izinlerin hepsi birden düşmesin).
   */
  private async leaveInfoSince(viewerId: number): Promise<Date> {
    const seenAt = await this.dailyReportRepository.findLeaveInfoSeenAt(viewerId);
    return seenAt ?? new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  }

  /** Kimin izinleri: null = herkes, [] = hiç kimse */
  private async leaveInfoUsers(
    viewerId: number,
    role: string,
    scope: LeaveInfoScope,
  ): Promise<number[] | null> {
    if (scope === "all") return role === "ADMIN" ? null : [];
    if (role === "ADMIN") return [];
    return this.dailyReportRepository.findManagedMemberIds(viewerId);
  }

  /** Zil rozeti: görülmemiş yeni onaylı izin sayısı */
  async getLeaveInfoCount(
    viewerId: number,
    role: string,
    scope: LeaveInfoScope,
  ): Promise<number> {
    const userIds = await this.leaveInfoUsers(viewerId, role, scope);
    if (userIds && userIds.length === 0) return 0;
    return this.dailyReportRepository.countLeaveInfo(
      viewerId,
      await this.leaveInfoSince(viewerId),
      userIds,
    );
  }

  /** Bildirimler sayfası: görülmemiş yeni onaylı izinler (görüldü işaretlemez) */
  async getLeaveInfo(
    viewerId: number,
    role: string,
    scope: LeaveInfoScope,
  ): Promise<LeaveInfoItem[]> {
    const userIds = await this.leaveInfoUsers(viewerId, role, scope);
    if (userIds && userIds.length === 0) return [];
    const rows = await this.dailyReportRepository.findLeaveInfo(
      viewerId,
      await this.leaveInfoSince(viewerId),
      userIds,
    );
    const day = (date: Date) => date.toISOString().slice(0, 10);
    return rows.map((row) => ({
      change:
        row.status === "CANCELLED"
          ? ("CANCELLED" as const)
          : row.originalEndDate && row.ownerChangedAt
            ? ("RETURNED" as const)
            : ("APPROVED" as const),
      originalEndDate: row.originalEndDate ? day(row.originalEndDate) : null,
      changedAt: (row.ownerChangedAt ?? row.decidedAt)?.toISOString() ?? null,
      id: row.id,
      person: row.user,
      type: row.type,
      typeLabel: leaveTypeLabel(row.type, false),
      period: row.period,
      startDate: day(row.startDate),
      endDate: day(row.endDate),
      startTime: row.startTime,
      endTime: row.endTime,
      workDays: row.workDays,
      note: row.note,
      decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
      decidedBy: row.decidedBy
        ? `${row.decidedBy.firstName} ${row.decidedBy.lastName}`
        : null,
    }));
  }

  /**
   * Sayfa açıldı: "X izinli" bildirimleri görüldü. İK Tüm İzinler'i, yönetici
   * İzin Talepleri'ni açınca sayılır (İK İzin Talepleri'ni açınca sayılmaz).
   */
  async markLeaveInfoSeen(
    viewerId: number,
    role: string,
    scope: LeaveInfoScope,
  ): Promise<void> {
    if ((scope === "all") !== (role === "ADMIN")) return;
    await this.dailyReportRepository.markLeaveInfoSeen(viewerId);
  }

  /** Menü rozeti için: onayımı bekleyen izin talebi sayısı */
  async getPendingLeaveCount(viewerId: number, role: string): Promise<number> {
    void role;
    const managed = await this.dailyReportRepository.findManagedMemberIds(viewerId);
    const finalApprover = await this.dailyReportRepository.isFinalLeaveApprover(viewerId);
    const [count, conflicts] = await Promise.all([
      this.dailyReportRepository.countPendingLeaves(managed, finalApprover),
      this.visibleAttendanceConflicts(finalApprover, managed),
    ]);
    return count + conflicts.length;
  }

  /**
   * Kararımı bekleyen uyumsuzluklar: ekibimdekiler; son onaycı için ayrıca
   * yöneticisi olmayanlar (izinlerini yönetebildiği kişiler).
   */
  private async visibleAttendanceConflicts(finalApprover: boolean, managed: number[]) {
    const all = await this.dailyReportRepository.findAttendanceConflicts();
    const visible: typeof all = [];
    for (const leave of all) {
      if (managed.includes(leave.userId)) visible.push(leave);
      else if (finalApprover && !(await this.dailyReportRepository.hasManager(leave.userId))) {
        visible.push(leave);
      }
    }
    return visible;
  }

  // ---------- İzin durumu raporu (Excel) ----------

  /** Admin: herkes; yönetici: ekibi. Her çalışan için yıllık izin ve mazeret hakları */
  async getLeaveReport(
    viewerId: number,
    role: string,
    /** Mazeret hakları (vefat, engelli çocuk vb.) hassas bilgi: yalnızca yetkisi olana */
    includeExcuses: boolean,
  ): Promise<{ today: string; rows: LeaveReportRow[] }> {
    const scope = await this.leaveScope(viewerId, role);
    if (scope !== null && scope.length === 0) {
      throw new AppError("İzin raporu için yetkin yok.", {
        statusCode: HTTP_STATUS.FORBIDDEN,
        code: "FORBIDDEN",
      });
    }

    const users = await this.dailyReportRepository.findReportUsers(scope);
    const ids = users.map((user) => user.id);
    const [balances, teams] = await Promise.all([
      this.getAnnualBalances(ids),
      this.dailyReportRepository.findTeamsOfUsers(ids),
    ]);

    const rows: LeaveReportRow[] = [];
    for (const user of users) {
      const balance = balances.get(user.id)!;
      const excuses = includeExcuses ? await this.getExcuseBalances(user.id) : [];
      let nextAnniversary: string | null = null;
      if (balance.periodEnd) {
        const next = new Date(`${balance.periodEnd}T00:00:00Z`);
        next.setUTCDate(next.getUTCDate() + 1);
        nextAnniversary = next.toISOString().slice(0, 10);
      }

      rows.push({
        name: `${user.firstName} ${user.lastName}`,
        email: user.email,
        teams: (teams.get(user.id) ?? [])
          .filter((team) => team.id > 0)
          .map((team) => team.name)
          .join(", "),
        startDate: balance.startDate,
        serviceYears: balance.serviceYears,
        openingDate: balance.opening?.date ?? null,
        openingDays: balance.opening?.days ?? null,
        entitled: balance.opening ? balance.entitled : null,
        used: balance.used,
        planned: balance.planned,
        pending: balance.pending,
        remaining: balance.remaining,
        available: balance.available,
        nextAnniversary,
        excuses: Object.fromEntries(excuses.map((item) => [item.reason, item.remaining])),
      });
    }

    return { today: todayInIstanbul(), rows };
  }

  // ---------- Hatırlatma ve yıldönümü bildirimleri ----------

  /** 2 günden uzun süredir onay bekleyen taleplerde onaycılara bir kez hatırlatma */
  async processPendingReminders(): Promise<void> {
    const before = new Date(Date.now() - LEAVE_REMINDER_AFTER_DAYS * DAY_MS);
    const due = await this.dailyReportRepository.findLeavesNeedingReminder(before);
    for (const { id } of due) {
      if (await this.dailyReportRepository.claimLeaveReminder(id)) {
        this.notifier.notifyApprovers(id, true);
      }
    }
  }

  /**
   * İşe giriş yıldönümünde kanuni hak eklenince çalışana bildirim.
   * Yalnızca kalan izni (devir) girilmiş kişiler; son 7 gündeki yıldönümleri
   * için mail gider, daha eskiler sessizce "bildirildi" sayılır.
   */
  async processGrantNotices(): Promise<void> {
    const today = todayInIstanbul();
    const recentFrom = new Date(toDateOnly(today).getTime() - 7 * DAY_MS)
      .toISOString()
      .slice(0, 10);
    const profiles = await this.dailyReportRepository.findOpeningProfiles();

    for (const profile of profiles) {
      const startDate = profile.officialStartDate ?? profile.actualStartDate;
      if (!startDate || !profile.leaveOpeningDate) continue;
      const start = fromDateOnly(startDate);
      const birth = profile.birthDate ? fromDateOnly(profile.birthDate) : null;
      const after = fromDateOnly(profile.leaveGrantNotifiedFor ?? profile.leaveOpeningDate);

      // Bugüne kadar dolan en son yıldönümü
      let latest: string | null = null;
      for (let year = 1; year <= 80; year++) {
        const anniversary = addYears(start, year);
        if (anniversary > today) break;
        latest = anniversary;
      }
      if (!latest || latest <= after) continue;

      await this.dailyReportRepository.setGrantNotified(profile.userId, toDateOnly(latest));
      if (latest < recentFrom) continue;

      // Çalışan gün bilgisi görmediği için "X gün hakkınız eklendi" gitmez
      if (!EMPLOYEE_SEES_LEAVE_DAYS) continue;

      const grant = explainEntitlement(start, birth, latest);
      if (grant.days <= 0) continue;
      const balance = (await this.getAnnualBalances([profile.userId])).get(profile.userId);
      this.notifier.notifyGrant(profile.user, {
        date: latest,
        days: grant.days,
        detail: grant.detail,
        remaining: balance?.remaining ?? null,
      });
    }
  }

  // ---------- Gün sonu kontrolü ----------

  /**
   * Günleri geçen onaylı izinleri işler (zamanlayıcı çağırır):
   * PDKS'de o günlere ait kayıt yoksa izin "kullanıldı" sayılır ve çalışana
   * bildirim gider; kayıt varsa yöneticiye uyarı gider, karar beklenir.
   * 3 günden eski izinler (ilk açılış) sessizce kullanıldı sayılır.
   */
  async processFinishedLeaves(): Promise<void> {
    const today = todayInIstanbul();
    const quietBefore = new Date(toDateOnly(today).getTime() - 3 * DAY_MS);
    const due = await this.dailyReportRepository.findLeavesToCheck(toDateOnly(today));

    for (const leave of due) {
      if (!(await this.dailyReportRepository.claimAttendanceCheck(leave.id))) continue;

      if (leave.endDate < quietBefore) {
        await this.dailyReportRepository.setAttendance(leave.id, {
          attendanceStatus: "OK",
          attendanceDetail: "Gün sonu kontrolü kurulmadan önce biten izin; PDKS kontrolü yapılmadı.",
          realizedAt: new Date(),
        });
        continue;
      }

      // Yarım gün ve saatlik izinlerde o gün giriş olması normaldir
      const conflict =
        leave.period === "FULL_DAY" ? await this.findAttendanceConflict(leave) : null;

      if (conflict) {
        await this.dailyReportRepository.setAttendance(leave.id, {
          attendanceStatus: "CONFLICT",
          attendanceDetail: conflict,
        });
        this.notifier.notifyAttendanceConflict(leave.id);
        continue;
      }

      await this.dailyReportRepository.setAttendance(leave.id, {
        attendanceStatus: "OK",
        realizedAt: new Date(),
      });
      if (leave.deductAnnual) await this.sendRealizedNotice(leave.id, leave.userId);
    }
  }

  /** İzinli iş günlerine düşen PDKS kayıtları; yoksa null */
  private async findAttendanceConflict(leave: {
    userId: number;
    startDate: Date;
    endDate: Date;
  }): Promise<string | null> {
    const from = fromDateOnly(leave.startDate);
    const to = fromDateOnly(leave.endDate);
    const start = new Date(`${from}T00:00:00+03:00`);
    const end = new Date(new Date(`${to}T00:00:00+03:00`).getTime() + DAY_MS);

    const sessions = await this.dailyReportRepository.findPdksSessionsBetween(
      leave.userId,
      start,
      end,
    );
    const istanbulDay = (date: Date) =>
      new Date(date.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const time = (date: Date) =>
      date.toLocaleTimeString("tr-TR", {
        timeZone: "Europe/Istanbul",
        hour: "2-digit",
        minute: "2-digit",
      });

    const lines = sessions
      .filter((session) => {
        const day = istanbulDay(session.startedAt);
        return day >= from && day <= to && workValueOf(day) > 0;
      })
      .map(
        (session) =>
          `${trDate(istanbulDay(session.startedAt))} ${time(session.startedAt)}–${session.endedAt ? time(session.endedAt) : "devam ediyor"
          } (${session.isRemote ? "uzaktan mesai" : "ofis girişi"})`,
      );
    if (lines.length === 0) return null;

    const reports = await this.dailyReportRepository.findSubmittedReportDates(
      leave.userId,
      leave.startDate,
      leave.endDate,
    );
    const reportText =
      reports.length > 0
        ? ` · Günlük rapor da var: ${reports.map((date) => trDate(fromDateOnly(date))).join(", ")}`
        : "";

    return `PDKS kaydı: ${lines.join("; ")}${reportText}`;
  }

  /** "Yıllık izninizden düşüldü" bildirimi (kalan ve planlanan ile) */
  private async sendRealizedNotice(leaveId: number, userId: number): Promise<void> {
    // Çalışan gün bilgisi görmediği için "yıllık izninizden X gün düşüldü" gitmez
    if (!EMPLOYEE_SEES_LEAVE_DAYS) return;
    const balance = (await this.getAnnualBalances([userId])).get(userId);
    const days = (value: number) =>
      `${value.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} gün`;
    let summary = "";
    if (balance && balance.remaining !== null) {
      summary = `Kalan yıllık izniniz: ${days(balance.remaining)}.`;
      if (balance.planned > 0 && balance.available !== null) {
        summary += ` Planlanan ${days(balance.planned)} düşülünce kullanılabilir: ${days(balance.available)}.`;
      }
    }
    this.notifier.notifyRealized(leaveId, summary);
  }

  /** Uyumsuzluk kararı: izin geçerli (düşülür) ya da çalıştı (izin iptal) */
  async resolveAttendance(
    viewerId: number,
    role: string,
    leaveId: number,
    input: AttendanceDecisionInput,
  ): Promise<void> {
    const leave = await this.findLeaveOrFail(leaveId);
    if (leave.status !== "APPROVED" || leave.attendanceStatus !== "CONFLICT") {
      throw this.leaveError("Bu izin için bekleyen bir kontrol yok.");
    }
    if (leave.userId === viewerId) {
      throw new AppError("Kendi izninle ilgili PDKS kararını veremezsin.", {
        statusCode: HTTP_STATUS.FORBIDDEN,
        code: "FORBIDDEN",
      });
    }
    await this.assertCanManageLeave(viewerId, leave.userId);
    const now = new Date();

    if (input.decision === "VALID") {
      await this.dailyReportRepository.setAttendance(leaveId, {
        attendanceStatus: "VALID",
        attendanceResolvedById: viewerId,
        attendanceResolvedAt: now,
        realizedAt: now,
      });
      if (leave.deductAnnual) await this.sendRealizedNotice(leaveId, leave.userId);
      return;
    }

    await this.dailyReportRepository.updateLeaveStatus(leaveId, {
      status: "CANCELLED",
      decidedById: viewerId,
      decidedAt: now,
      decisionNote: "PDKS kaydına göre o gün çalıştığı için izin iptal edildi; gün iade edildi.",
    });
    await this.dailyReportRepository.setAttendance(leaveId, {
      attendanceStatus: "WORKED",
      attendanceResolvedById: viewerId,
      attendanceResolvedAt: now,
      realizedAt: null,
    });
    this.notifier.notifyEmployee(leaveId);
  }

  /** İzinlerini görebileceğim kişiler: Admin için herkes (null), yöneticiye ekibi */
  private leaveScope(viewerId: number, role: string): Promise<number[] | null> {
    return role === "ADMIN"
      ? Promise.resolve(null)
      : this.dailyReportRepository.findManagedMemberIds(viewerId);
  }

  private async findLeaveOrFail(leaveId: number) {
    const leave = await this.dailyReportRepository.findLeave(leaveId);

    if (!leave) {
      throw new AppError("İzin bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "LEAVE_NOT_FOUND",
      });
    }

    return leave;
  }

  /** Girilen izni doğrular, iş günü sayısını hesaplar. */
  private prepareLeave(input: LeaveRequestInput) {
    const startDate = input.startDate;
    const endDate = input.period === "FULL_DAY" ? input.endDate : startDate;

    if (endDate < startDate) {
      throw this.leaveError("Bitiş tarihi başlangıçtan önce olamaz.");
    }

    // İzin türü zorunlu ve yalnızca kodlu türlerden (00, 01, 02, 06...) seçilir;
    // eski türler (mazeret, görevli, diğer) yeni izinde kullanılamaz.
    const type = input.type;
    if (!type || !LEAVE_CODES[type] || LEAVE_CODES[type].legacy) {
      throw this.leaveError("İzin türünü seçin.");
    }

    // Yarım gün yalnızca Senelik (00) ve Ücretsiz (02) izinde
    if (!isPeriodAllowed(type, input.period)) {
      throw this.leaveError(
        "Yarım gün yalnızca 00 Senelik İzin ve 02 Ücretsiz İzin'de girilebilir.",
      );
    }

    // Açıklama her izin türünde zorunlu
    // (çalışan da yönetici de girse)
    if (!input.note?.trim()) {
      throw this.leaveError("Açıklama yazmak zorunludur.");
    }

    let startTime: string | null = null;
    let endTime: string | null = null;

    if (input.period === "HOURS") {
      if (
        !input.startTime ||
        !input.endTime ||
        input.endTime <= input.startTime
      ) {
        throw this.leaveError("Saat aralığını doğru gir (ör. 14:00 – 16:00).");
      }
      startTime = input.startTime;
      endTime = input.endTime;
    }

    let workDays: number;

    if (input.period === "FULL_DAY") {
      workDays = countWorkDays(startDate, endDate);
      if (workDays === 0) {
        throw this.leaveError(
          "Seçilen günler hafta sonuna ya da resmi tatile denk geliyor.",
        );
      }
    } else {
      // Yarım gün / saatlik: tek gün. Arifede öğleden sonra zaten tatildir.
      const value = workValueOf(startDate);
      const isHalfHoliday = value === 0.5;
      if (value === 0 || (isHalfHoliday && input.period === "AFTERNOON")) {
        throw this.leaveError(
          "Seçilen gün hafta sonuna ya da resmi tatile denk geliyor.",
        );
      }
      workDays = input.period === "HOURS" ? 0 : 0.5;
    }

    return {
      type,
      period: input.period,
      startDate: toDateOnly(startDate),
      endDate: toDateOnly(endDate),
      startTime,
      endTime,
      note: input.note?.trim() || null,
      // Yalnızca 00 Senelik İzin yıllık izinden düşülür; diğer kodlar düşülmez
      deductAnnual: type === "ANNUAL",
      // Doktor randevusu istirahat (01) hariç her izinde işaretlenebilir
      isDoctorVisit: type !== "SICK" && !!input.isDoctorVisit,
      // Mazeret izni artık seçilemediği için neden de tutulmaz; engelli / süreğen hastalıklı
      // çocuk izni bu nedenle tutulur: yılda 10 iş günü sınırı ve kalan hak buradan
      excuseReason: type === "DISABLED_CHILD" ? "CHILD_CARE" : null,
      workDays,
    };
  }

  /**
   * Bir mazeret nedeninde kullanım ve kalan hak.
   * Engelli / süreğen hastalıklı çocuk: takvim yılında toplam 10 iş günü.
   * Diğerleri olay başına (evlilik, vefat, evlat edinme 3; babalık 10 takvim
   * günü): aynı nedenle ±30 gün içindeki izinler aynı olayın parçası sayılır,
   * hak bölünerek kullanılabilir. Bekleyen ve onaylı talepler birlikte sayılır.
   */
  private async excuseUsage(
    userId: number,
    reason: string,
    around: string,
    excludeLeaveId?: number,
  ): Promise<ExcuseBalance | null> {
    if (reason === "CHILD_CARE") {
      const year = around.slice(0, 4);
      const used = await this.dailyReportRepository.sumExcuseDays(
        userId,
        "CHILD_CARE",
        toDateOnly(`${year}-01-01`),
        toDateOnly(`${year}-12-31`),
        excludeLeaveId,
      );
      return {
        reason,
        label: EXCUSE_LABELS.CHILD_CARE,
        kind: "YEARLY",
        limit: CHILD_CARE_YEARLY_DAYS,
        used,
        remaining: Math.max(0, CHILD_CARE_YEARLY_DAYS - used),
        note: `${year} yılı (iş günü)`,
      };
    }

    const event = EXCUSE_EVENT_LIMITS[reason];
    if (!event) return null;

    const center = toDateOnly(around).getTime();
    const leaves = await this.dailyReportRepository.findExcuseLeaves(
      userId,
      reason,
      new Date(center - EXCUSE_EVENT_WINDOW_DAYS * DAY_MS),
      new Date(center + EXCUSE_EVENT_WINDOW_DAYS * DAY_MS),
      excludeLeaveId,
    );
    const used = leaves.reduce((sum, leave) => sum + excuseDaysOf(leave), 0);
    return {
      reason,
      label: event.label,
      kind: "EVENT",
      limit: event.days,
      used,
      remaining: Math.max(0, event.days - used),
      note:
        used > 0
          ? `Olay başına (takvim günü); ${trDate(fromDateOnly(leaves[0].startDate))} tarihli izinle birlikte`
          : "Olay başına (takvim günü)",
    };
  }

  /** Kişinin bütün kanuni mazeret haklarının bugünkü durumu */
  private async getExcuseBalances(userId: number): Promise<ExcuseBalance[]> {
    const today = todayInIstanbul();
    const reasons = [...Object.keys(EXCUSE_EVENT_LIMITS), "CHILD_CARE"];
    const list = await Promise.all(
      reasons.map((reason) => this.excuseUsage(userId, reason, today)),
    );
    return list.filter((item): item is ExcuseBalance => item !== null);
  }

  /** Kanuni mazeret hakkı aşılıyorsa (ya da dolduysa) talep / onay engellenir */
  private async assertExcuseLimits(
    userId: number,
    leave: {
      excuseReason: string | null;
      startDate: Date;
      endDate: Date;
      workDays: number;
      period: string;
    },
    excludeLeaveId?: number,
  ): Promise<void> {
    const reason = leave.excuseReason;
    if (!reason) return;
    const from = fromDateOnly(leave.startDate);
    const to = fromDateOnly(leave.endDate);

    if (reason === "CHILD_CARE" && to.slice(0, 4) !== from.slice(0, 4)) {
      throw this.leaveError("Bu izni yıl sonunu aşmayacak şekilde iki ayrı talep olarak gir.");
    }

    const usage = await this.excuseUsage(userId, reason, from, excludeLeaveId);
    if (!usage) return;

    const requested = usage.kind === "YEARLY" ? leave.workDays : excuseDaysOf(leave);
    if (requested <= usage.remaining) return;

    const scope = usage.kind === "YEARLY" ? `${from.slice(0, 4)} yılında` : "bu olay için";
    throw this.leaveError(
      usage.remaining === 0
        ? `${usage.label} izni hakkı ${scope} dolmuş (${trDays(usage.limit)} günün ${trDays(usage.used)} günü kullanıldı ya da talep edildi). ` +
        "Gerekirse yıllık izin ya da ücretsiz izin talep edilmeli."
        : `${usage.label} izninde ${scope} kalan hak ${trDays(usage.remaining)} gün ` +
        `(${trDays(usage.limit)} günün ${trDays(usage.used)} günü kullanıldı ya da talep edildi); ` +
        `seçilen ${trDays(requested)} gün. Fazlası için yıllık izin ya da ücretsiz izin talep edilmeli.`,
    );
  }

  private async assertCanManageLeave(
    viewerId: number,
    userId: number,
  ): Promise<void> {
    // İzinleri kişinin yöneticisi yönetir (onay, red, iptal, izin girme).
    // Yöneticisi olmayanların (ekip yöneticileri, ekipsizler) izinlerini
    // "Yöneticisi olmayanların izinlerini onayla" yetkisi olan kişi (Erkan Bey)
    // yönetir. İK (Tüm izinleri gör) onay vermez, sadece bilgilendirilir.
    const allowed =
      (userId !== viewerId &&
        (await this.dailyReportRepository.isManagerOf(viewerId, userId))) ||
      (!(await this.dailyReportRepository.hasManager(userId)) &&
        (await this.dailyReportRepository.isFinalLeaveApprover(viewerId)));

    if (!allowed) {
      throw new AppError("Bu kişinin izinleri üzerinde yetkin yok.", {
        statusCode: HTTP_STATUS.FORBIDDEN,
        code: "FORBIDDEN",
      });
    }
  }

  private leaveError(message: string): AppError {
    return new AppError(message, {
      statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
      code: "INVALID_LEAVE",
    });
  }

  private serializeLeave(leave: {
    id: number;
    type: string | null;
    status: string;
    deductAnnual: boolean;
    workDays: number;
    period: string;
    startDate: Date;
    endDate: Date;
    startTime: string | null;
    endTime: string | null;
    note: string | null;
    isDoctorVisit: boolean;
    excuseReason: string | null;
  }): LeaveItem {
    return {
      id: leave.id,
      type: leave.type as LeaveItem["type"],
      status: leave.status as LeaveItem["status"],
      deductAnnual: leave.deductAnnual,
      workDays: leave.workDays,
      period: leave.period as LeaveItem["period"],
      startDate: fromDateOnly(leave.startDate),
      endDate: fromDateOnly(leave.endDate),
      startTime: leave.startTime,
      endTime: leave.endTime,
      note: leave.note,
      isDoctorVisit: leave.isDoctorVisit,
      excuseReason: leave.excuseReason as LeaveItem["excuseReason"],
    };
  }

  private serializeLeaveRow(
    leave: LeaveWithPeople,
    teams: TeamRef[],
    viewerId?: number,
  ): LeaveListItem {
    const name = (person: { firstName: string; lastName: string }) =>
      `${person.firstName} ${person.lastName}`;

    return {
      ...this.serializeLeave(leave),
      person: leave.user,
      teams,
      createdBy: { id: leave.createdBy.id, fullName: name(leave.createdBy) },
      decidedBy: leave.decidedBy
        ? { id: leave.decidedBy.id, fullName: name(leave.decidedBy) }
        : null,
      managerApprovedBy: leave.managerApprovedBy
        ? {
          id: leave.managerApprovedBy.id,
          fullName: name(leave.managerApprovedBy),
        }
        : null,
      decisionNote: leave.decisionNote,
      decidedAt: leave.decidedAt ? leave.decidedAt.toISOString() : null,
      realizedAt: leave.realizedAt ? leave.realizedAt.toISOString() : null,
      attendanceStatus: leave.attendanceStatus,
      attendanceDetail: leave.attendanceDetail,
      ownerChangedAt: leave.ownerChangedAt ? leave.ownerChangedAt.toISOString() : null,
      originalEndDate: leave.originalEndDate ? fromDateOnly(leave.originalEndDate) : null,
      attachments:
        viewerId === undefined
          ? []
          : leave.attachments.map((file) => ({
            id: file.id,
            fileName: file.fileName,
            size: file.size,
            url: createLeaveAttachmentUrl(file.id, viewerId),
          })),
    };
  }

  // ---------- Cevaplar ----------

  /** Raporun cevapları. Açan kişi için cevaplar "görüldü" sayılır. */
  async getComments(
    viewerId: number,
    role: string,
    reportId: number,
  ): Promise<ReportCommentItem[]> {
    await this.assertCanSeeReport(viewerId, role, reportId);

    // Admin (Erkan Bey) raporun bütün yazışmalarını görür
    const comments = await this.dailyReportRepository.findComments(
      reportId,
      viewerId,
      role === "ADMIN",
    );
    await this.dailyReportRepository.markCommentsSeen(reportId, viewerId);

    return comments.map((comment) =>
      this.serializeComment(comment, viewerId, role === "ADMIN"),
    );
  }

  /**
   * Rapora cevap yazar. Yazışma ortaktır ("Tümünü yanıtla" gibi): raporun
   * sahibi, alıcıları ve Admin (Erkan Bey) bütün mesajları görür.
   * - Raporu alan kişi yalnızca raporun sahibine yazabilir.
   * - Raporun sahibi alıcılardan birine ya da kendisine cevap yazmış birine yazabilir.
   */
  async addComment(
    viewerId: number,
    role: string,
    reportId: number,
    rawBody: string,
    toUserId: number,
    hiddenFromIds: number[] = [],
  ): Promise<ReportCommentItem[]> {
    const report = await this.assertCanSeeReport(viewerId, role, reportId);

    // Yeni mesajlar ortaktır: raporu görebilen herkes (sahibi, alıcıları, Admin)
    // görür ve yazabilir. toUserId eski istemcilerle uyum için alınır, kullanılmaz.
    void toUserId;

    // Çıkarılabilecek kişiler: raporun sahibi, alıcıları ve Admin
    // (yazan kendini çıkaramaz).
    const admins = await this.dailyReportRepository.findAdmins();
    const participants = new Set([
      report.userId,
      ...report.recipients.map((item) => item.userId),
      ...admins.map((admin) => admin.id),
    ]);
    const hidden = [...new Set(hiddenFromIds)].filter(
      (id) => id !== viewerId && participants.has(id),
    );

    const body = rawBody.trim();

    if (!body) {
      throw new AppError("Cevap boş olamaz.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "COMMENT_EMPTY",
      });
    }

    if (body.length > COMMENT_MAX_LENGTH) {
      throw new AppError(
        `Cevap en fazla ${COMMENT_MAX_LENGTH} karakter olabilir.`,
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "COMMENT_TOO_LONG",
        },
      );
    }

    const comment = await this.dailyReportRepository.createComment({
      reportId,
      authorId: viewerId,
      body,
      toUserId: null,
      isShared: true,
      hiddenFromIds: hidden,
    });
    // Raporu yazana e-posta ve telefon bildirimi (arka planda)
    notifyReportReply(comment.id);
    return this.getComments(viewerId, role, reportId);
  }

  /** Admin kullanıcılar: yazışmadaki "Kime" listesi için */
  async getAdmins(): Promise<{ id: number; fullName: string }[]> {
    const admins = await this.dailyReportRepository.findAdmins();
    return admins.map((admin) => ({
      id: admin.id,
      fullName: `${admin.firstName} ${admin.lastName}`,
    }));
  }

  /** Menü rozeti ve rapor listeleri için: görülmemiş cevaplar */
  async getUnreadReplies(
    userId: number,
    role = "",
  ): Promise<UnreadRepliesResponse> {
    const reports =
      await this.dailyReportRepository.countUnreadComments(
        userId,
        role === "ADMIN",
      );

    const sum = (items: typeof reports) =>
      items.reduce((total, item) => total + item.count, 0);

    return {
      total: sum(reports),
      mine: sum(reports.filter((item) => item.isMine)),
      received: sum(reports.filter((item) => !item.isMine)),
      reports,
    };
  }

  /** Raporu yalnızca sahibi, alıcıları ve Admin görebilir; gönderilmemiş rapora cevap yazılmaz. */
  private async assertCanSeeReport(
    viewerId: number,
    role: string,
    reportId: number,
  ) {
    const report = await this.dailyReportRepository.findReportAccess(reportId);

    const canView =
      !!report &&
      report.status === "SUBMITTED" &&
      (report.userId === viewerId ||
        role === "ADMIN" ||
        report.recipients.some((item) => item.userId === viewerId));

    // Yetkisi olmayana raporun varlığı bile belli edilmez.
    if (!report || !canView) {
      throw new AppError("Rapor bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "REPORT_NOT_FOUND",
      });
    }

    return report;
  }

  private serializeComment(
    comment: ReportCommentWithAuthor,
    viewerId: number,
    isAdmin = false,
  ): ReportCommentItem {
    void isAdmin;
    return {
      id: comment.id,
      body: comment.body,
      createdAt: comment.createdAt.toISOString(),
      author: {
        id: comment.author.id,
        fullName: `${comment.author.firstName} ${comment.author.lastName}`,
      },
      isMine: comment.authorId === viewerId,
      isShared: comment.isShared,
      // Mesajın kimlere gittiği (e-postadaki "Kime" gibi) bundan hesaplanır
      hiddenFromIds: comment.hiddenFromIds,
      toUser: comment.toUser
        ? {
          id: comment.toUser.id,
          fullName: `${comment.toUser.firstName} ${comment.toUser.lastName}`,
        }
        : null,
    };
  }

  // ---------- Dosya ekleri ----------

  /** Bugünün taslağına dosya ekler. Taslak yoksa açılır. */
  async addAttachment(
    userId: number,
    reportDate: string | undefined,
    file: Express.Multer.File,
    draftId?: number,
  ): Promise<DailyReportItem> {
    try {
      if (!reportDate || !isValidDateString(reportDate)) {
        throw new AppError("Rapor tarihi geçersiz.", {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "VALIDATION_ERROR",
        });
      }

      const today = todayInIstanbul();
      // Dosya düzenlenen taslağa eklenir; taslak yoksa bugün yeni taslak açılır
      // (sayfa gece yarısından önce açılmış olsa da bugüne).
      const draft = draftId
        ? await this.dailyReportRepository.findDraftById(userId, draftId)
        : null;
      if (draftId && !draft) {
        throw new AppError(
          "Bu taslak gönderilmiş ya da silinmiş. Sayfayı yenileyip tekrar dene.",
          {
            statusCode: HTTP_STATUS.CONFLICT,
            code: "REPORT_STATE_CHANGED",
          },
        );
      }
      const newDay = draft ? fromDateOnly(draft.reportDate) : today;
      const date = toDateOnly(newDay);

      if ((draft?.attachments.length ?? 0) >= ATTACHMENT_MAX_COUNT) {
        throw new AppError(
          `Bir rapora en fazla ${ATTACHMENT_MAX_COUNT} dosya eklenebilir.`,
          {
            statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
            code: "TOO_MANY_ATTACHMENTS",
          },
        );
      }

      let reportId = draft?.id;

      if (!reportId) {
        const dayAssignments =
          await this.dailyReportRepository.findAssignmentsForDay(
            userId,
            newDay,
          );
        reportId = await this.dailyReportRepository.ensureDraft(
          userId,
          date,
          this.pickVehicle(dayAssignments, true)?.id ?? null,
        );
      }

      const fileName = cleanFileName(file.originalname);

      await this.dailyReportRepository.createAttachment({
        reportId,
        fileName,
        storedName: file.filename,
        mimeType: mimeForFile(fileName) ?? "application/octet-stream",
        size: file.size,
      });

      const report = await this.dailyReportRepository.findById(reportId);
      return this.serialize(report!, userId);
    } catch (error) {
      // Kayıt başarısız olursa diske yazılmış dosya da silinir.
      await removeStoredFile(file.filename);
      throw error;
    }
  }

  async deleteAttachment(
    userId: number,
    attachmentId: number,
  ): Promise<DailyReportItem> {
    const attachment =
      await this.dailyReportRepository.findAttachmentWithReport(attachmentId);

    if (!attachment || attachment.report.userId !== userId) {
      throw new AppError("Dosya bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "ATTACHMENT_NOT_FOUND",
      });
    }

    // Gönderilmiş ya da Silinenler'deki taslağın dosyaları değiştirilemez
    if (attachment.report.status !== "DRAFT") {
      throw new AppError(
        attachment.report.status === "SUBMITTED"
          ? "Gönderilmiş raporun dosyaları değiştirilemez."
          : "Silinen taslağın dosyaları değiştirilemez. Önce geri al.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "REPORT_SENT",
        },
      );
    }

    // Buraya gelen ek gönderilmemiş bir taslağa ait: taslak her zaman açık
    this.assertWritable(
      fromDateOnly(attachment.report.reportDate),
      todayInIstanbul(),
      true,
    );

    await this.dailyReportRepository.deleteAttachment(attachmentId);
    await removeStoredFile(attachment.storedName);

    const report = await this.dailyReportRepository.findById(
      attachment.report.id,
    );
    return this.serialize(report!, userId);
  }

  /** Bağlantıdaki anahtarı ve izleyicinin yetkisini kontrol edip dosya bilgisini döner. */
  async getAttachmentFile(attachmentId: number, token: string) {
    const viewerId = verifyAttachmentToken(token, attachmentId);

    if (!viewerId) {
      throw new AppError(
        "Dosya bağlantısının süresi dolmuş. Sayfayı yenileyip tekrar dene.",
        {
          statusCode: HTTP_STATUS.FORBIDDEN,
          code: "FILE_LINK_EXPIRED",
        },
      );
    }

    const [attachment, viewer] = await Promise.all([
      this.dailyReportRepository.findAttachmentWithReport(attachmentId),
      this.dailyReportRepository.findViewer(viewerId),
    ]);

    const report = attachment?.report;
    const canView =
      !!report &&
      !!viewer?.isActive &&
      (report.userId === viewerId ||
        viewer.role === "ADMIN" ||
        (report.status === "SUBMITTED" &&
          report.recipients.some((item) => item.userId === viewerId)));

    // Yetkisi olmayana dosyanın varlığı bile belli edilmez.
    if (!attachment || !canView) {
      throw new AppError("Dosya bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "ATTACHMENT_NOT_FOUND",
      });
    }

    return {
      path: storedFilePath(attachment.storedName),
      fileName: attachment.fileName,
      mimeType: attachment.mimeType,
      inline: isInlineViewable(attachment.mimeType),
    };
  }

  /** Raporu herhangi bir izleyici için yanıta dönüştürür. */
  serialize(
    report: DailyReportWithRelations,
    viewerId: number,
  ): DailyReportItem {
    return {
      id: report.id,
      reportDate: fromDateOnly(report.reportDate),
      title: report.title,
      body: report.body,
      status: report.status,
      isImportant: report.isImportant,
      submittedAt: report.submittedAt?.toISOString() ?? null,
      updatedAt: report.updatedAt.toISOString(),
      vehicle: report.vehicle,
      recipients: report.recipients.map((item) => item.user),
      readBy: report.reads.map((read) => ({
        userId: read.user.id,
        fullName: `${read.user.firstName} ${read.user.lastName}`,
        readAt: read.readAt.toISOString(),
      })),
      attachments: report.attachments.map((attachment) => ({
        id: attachment.id,
        fileName: attachment.fileName,
        size: attachment.size,
        mimeType: attachment.mimeType,
        url: createAttachmentUrl(attachment.id, viewerId),
        uploadedAt: attachment.createdAt.toISOString(),
      })),
    };
  }

  /** Gelen raporlar ekranı için: yazan kişi ve "ben okudum mu" bilgisi eklenir. */
  private serializeTeam(
    report: TeamReportWithRelations,
    viewerId: number,
    teams: TeamRef[] = [],
    salesVisits: ReportSalesVisitItem[] = [],
  ): TeamReportItem {
    return {
      ...this.serialize(report, viewerId),
      author: { ...report.user, phone: null, teams },
      isReadByMe: report.reads.some((read) => read.userId === viewerId),
      salesVisits,
    };
  }

  private async save(
    userId: number,
    input: SaveReportInput,
    action: "DRAFT" | "SUBMITTED",
  ): Promise<DailyReportItem> {
    const today = todayInIstanbul();
    // Düzenlenen taslak id ile bulunur (birden fazla taslak olabilir).
    // id yoksa bugün için yeni bir rapor/taslak açılır.
    const draft = input.draftId
      ? await this.dailyReportRepository.findDraftById(userId, input.draftId)
      : null;

    if (input.draftId && !draft) {
      throw new AppError(
        "Bu taslak gönderilmiş ya da silinmiş. Sayfayı yenileyip tekrar dene.",
        {
          statusCode: HTTP_STATUS.CONFLICT,
          code: "REPORT_STATE_CHANGED",
        },
      );
    }

    // Yeni rapor her zaman bugüne açılır (sayfa gece yarısından önce
    // açılmış olsa da yazılan kaybolmaz); taslak kendi gününde kalır.
    const draftDay = draft ? fromDateOnly(draft.reportDate) : today;
    // Rapor gönderildiği günün raporu olur: eski günün taslağı bugün
    // gönderilirse bugünün tarihiyle gider. Taslak kaydı kendi gününde kalır.
    const sendDay = action === "SUBMITTED" ? today : draftDay;
    const reportDate = toDateOnly(sendDay);

    const title = input.title.trim();
    const body = sanitizeReportHtml(input.body);
    const text = reportPlainText(body);
    const recipientIds = [...new Set(input.recipientIds)];

    if (recipientIds.length > 0) {
      const eligible = await this.dailyReportRepository.countEligibleRecipients(
        recipientIds,
        userId,
      );

      if (eligible !== recipientIds.length) {
        throw new AppError(
          "Seçtiğin kişilerden biri rapor alamıyor. Sayfayı yenileyip tekrar seç.",
          {
            statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
            code: "INVALID_RECIPIENTS",
          },
        );
      }
    }

    if (action === "SUBMITTED" && !title) {
      throw new AppError(
        "Raporu göndermek için başlık ve rapor metni zorunludur.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "REPORT_INCOMPLETE",
        },
      );
    }

    const dayAssignments =
      await this.dailyReportRepository.findAssignmentsForDay(userId, sendDay);

    // Taslak ilk açıldığı andaki araç saklanır; atama sonradan değişse de geçmiş doğru kalır.
    // Eski taslak bugün gönderiliyorsa bugünün aracı alınır.
    const vehicleId =
      sendDay !== draftDay
        ? (this.pickVehicle(dayAssignments, true)?.id ?? draft?.vehicleId ?? null)
        : (draft?.vehicleId ?? this.pickVehicle(dayAssignments, true)?.id ?? null);

    // Gönderilen rapor, yazanın o anki ekiplerinde kalır (ekip sonradan değişse de).
    const authorTeams =
      action === "SUBMITTED"
        ? ((
          await this.dailyReportRepository.findTeamsOfUsers([userId])
        ).get(userId) ?? [])
        : undefined;

    // Gönderimden hemen önce son OSGB hareketleri çekilir (aralık sınırı yok).
    if (action === "SUBMITTED") {
      await this.osgbSync.syncSafely(userId, { force: true });
    }

    const saved = await this.dailyReportRepository.save({
      id: draft?.id ?? null,
      userId,
      reportDate,
      vehicleId,
      title,
      body: text ? body : "",
      status: action,
      submittedAt: action === "SUBMITTED" ? new Date() : null,
      recipientIds,
      isImportant: input.isImportant ?? false,
      authorTeams,
      // Günün işleri, ziyaretler ve teklifler gönderimde raporun sonuna eklenir
      buildAutoHtml:
        action === "SUBMITTED"
          ? (since, until) =>
            this.pendingAutoHtml(userId, sendDay, since, until)
          : undefined,
    });

    return this.serialize(saved, userId);
  }

  /**
   * Taslağı "Silinenler"e taşır (mail gibi). Ekleri de durur; oradan geri
   * alınabilir ya da kalıcı silinebilir. Gönderilmiş rapor silinemez.
   */
  async deleteDraft(userId: number, draftId: number): Promise<void> {
    const draft = await this.dailyReportRepository.findDraftById(
      userId,
      draftId,
    );

    if (!draft) {
      throw new AppError("Silinecek taslak bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "DRAFT_NOT_FOUND",
      });
    }

    await this.dailyReportRepository.moveDraftToTrash(draft.id);
  }

  /** Silinenler: kullanıcının sildiği taslaklar */
  async getTrash(userId: number): Promise<DailyReportItem[]> {
    const reports = await this.dailyReportRepository.findTrash(userId);
    return reports.map((report) => this.serialize(report, userId));
  }

  /** Silinen taslağı geri alır; Taslaklar'a döner ve açılır. */
  async restoreDraft(
    userId: number,
    reportId: number,
  ): Promise<{ id: number; date: string }> {
    const item = await this.dailyReportRepository.findTrashItem(
      userId,
      reportId,
    );

    if (!item) {
      throw new AppError("Silinen taslak bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "DRAFT_NOT_FOUND",
      });
    }

    const restored = await this.dailyReportRepository.restoreFromTrash(
      reportId,
      userId,
    );

    if (!restored) {
      throw new AppError("Silinen taslak bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "DRAFT_NOT_FOUND",
      });
    }

    return { id: reportId, date: fromDateOnly(item.reportDate) };
  }

  /** Silinenlerdeki taslağı ekleriyle birlikte kalıcı siler. */
  async purgeDraft(userId: number, reportId: number): Promise<void> {
    const item = await this.dailyReportRepository.findTrashItem(
      userId,
      reportId,
    );

    if (!item) {
      throw new AppError("Silinen taslak bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "DRAFT_NOT_FOUND",
      });
    }

    await this.dailyReportRepository.purgeFromTrash(reportId);
    await Promise.all(
      item.attachments.map((attachment) =>
        removeStoredFile(attachment.storedName).catch(() => undefined),
      ),
    );
  }

  /**
   * Bugün yazılabilir. Geçmiş bir gün yalnız taslağı varsa yazılabilir
   * (mail gibi: taslak silinene kadar açık kalır; gönderilince bugünün
   * raporu olur). Taslağı olmayan geçmiş güne yeni rapor yazılamaz.
   */
  private assertWritable(date: string, today: string, hasDraft = false): void {
    if (date < today && !hasDraft) {
      throw new AppError(
        "Geçmiş günlere yeni rapor yazılamaz. Yalnızca taslağı olan günler düzenlenip gönderilebilir.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "DATE_LOCKED",
        },
      );
    }

    if (date > today) {
      throw new AppError("İleri tarihli bir gün için rapor yazılamaz.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "DATE_NOT_ALLOWED",
      });
    }
  }

  /**
   * Gün içinde birden fazla araç varsa:
   * bugün için şu an elinde olanı, diğer günler için günün ilk aracını seçer.
   */
  private pickVehicle(assignments: DayAssignments, isToday: boolean) {
    if (assignments.length === 0) {
      return null;
    }

    if (isToday) {
      const now = new Date();
      const active = assignments.find(
        (item) =>
          item.startedAt <= now && (!item.endedAt || item.endedAt > now),
      );

      if (active) {
        return active.vehicle;
      }
    }

    return assignments[0].vehicle;
  }
}
