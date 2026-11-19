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
  LeaveHolidaysResponse,
  MyTeamsResponse,
} from "../types/my-teams.js";
import type {
  ReportCommentItem,
  UnreadRepliesResponse,
} from "../types/report-comment.js";
import type {
  DailyReportItem,
  MyReportDayResponse,
  MyReportSummaryItem,
  PersonItem,
  ReportSalesVisitItem,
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
  createLeaveAttachmentUrl,
  verifyLeaveAttachmentToken,
} from "../utils/leave-attachment-url.js";
import { LeaveNotifier } from "./leave-notifications.js";

/** Bir izne eklenebilecek en fazla belge */
const LEAVE_ATTACHMENT_MAX = 3;
import {
  fromDateOnly,
  isValidDateString,
  toDateOnly,
  todayInIstanbul,
} from "../utils/istanbul-date.js";
import { reportPlainText, sanitizeReportHtml } from "../utils/report-html.js";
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
/** "Rapor göndermeyenler" için: son kaç günde sana rapor göndermiş olanlara bakılır */
const USUAL_SENDER_DAYS = 30;
/** Menüdeki okunmamış rapor sayısı için: son kaç güne bakılır */
const UNREAD_DAYS = 7;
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
    services: visit.services,
    otherService: visit.otherService,
    notes: visit.notes,
    potentialJobs: visit.potentialJobs,
  };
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

export class DailyReportService {
  constructor(private readonly dailyReportRepository: DailyReportRepository) {}
  /** Bir günün taslağı ve o gün gönderilen raporlar */
  async getMyDay(userId: number, date?: string): Promise<MyReportDayResponse> {
    const today = todayInIstanbul();
    const day = date ?? today;
    const dayDate = toDateOnly(day);

    const [draft, sent, dayAssignments, entries, salesVisits] = await Promise.all([
      this.dailyReportRepository.findDraft(userId, dayDate),
      this.dailyReportRepository.findSentOfDay(userId, dayDate),
      this.dailyReportRepository.findAssignmentsForDay(userId, day),
      // Rapor yalnızca bugün için yazılabildiği için kayıtlar da yalnızca bugün getirilir.
      day === today
        ? this.dailyReportRepository.findDoneEntriesOfDay(userId, dayDate)
        : Promise.resolve([]),
      // O günün müşteri ziyaretleri rapora otomatik eklenir
      this.dailyReportRepository.findSalesVisitsOfDay([userId], dayDate),
    ]);

    // Yeni rapora başlarken ekip yöneticileri ve son gönderilen kişiler önerilir.
    const suggestedRecipients: PersonItem[] =
      !draft && day === today ? await this.suggestRecipients(userId) : [];

    return {
      date: day,
      today,
      isLocked: day < today,
      vehicle:
        draft?.vehicle ??
        sent[0]?.vehicle ??
        this.pickVehicle(dayAssignments, day === today),
      draft: draft ? this.serialize(draft, userId) : null,
      sent: sent.map((report) => this.serialize(report, userId)),
      suggestedRecipients,
      entries: entries.map((entry) => ({
        id: entry.id,
        description: entry.description,
        createdAt: entry.createdAt.toISOString(),
        vehiclePlate: entry.vehicle?.plate ?? null,
      })),
      salesVisits: salesVisits.map(toReportSalesVisit),
    };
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

  /** Raporu okundu olarak işaretler. Yalnızca raporu görebilen kişi işaretleyebilir. */
  async markRead(
    viewerId: number,
    role: string,
    reportId: number,
  ): Promise<TeamReportItem> {
    let report = await this.dailyReportRepository.findTeamReport(reportId);

    const canView =
      !!report &&
      report.status === "SUBMITTED" &&
      (role === "ADMIN" ||
        report.recipients.some((item) => item.userId === viewerId));

    // Yetkisi olmayana raporun varlığı bile belli edilmez.
    if (!report || !canView) {
      throw new AppError("Rapor bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "REPORT_NOT_FOUND",
      });
    }

    if (!report.reads.some((read) => read.userId === viewerId)) {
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

  /** Menüdeki rozet için: son 7 günün okunmamış raporları */
  getUnreadCount(viewerId: number, role: string): Promise<number> {
    const today = toDateOnly(todayInIstanbul());
    const since = new Date(today.getTime() - (UNREAD_DAYS - 1) * DAY_MS);

    return this.dailyReportRepository.countUnread(
      viewerId,
      role === "ADMIN",
      since,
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
   * Yönetici yalnızca yönettiği ekipleri görür. Admin bütün ekipleri,
   * ayrıca "Yöneticiler" ve "Ekipsiz" gruplarını görür.
   * Rapor içeriği dönmez; yalnızca gönderim saatleri.
   */
  async getMyTeams(
    viewerId: number,
    role: string,
    date?: string,
  ): Promise<MyTeamsResponse> {
    const today = todayInIstanbul();
    const day = date ?? today;
    const isAdmin = role === "ADMIN";

    type Person = Awaited<
      ReturnType<DailyReportRepository["findAllTeamManagers"]>
    >[number];

    const teams: { id: number; name: string; people: Person[] }[] = (
      await this.dailyReportRepository.findTeamsWithMembers(
        isAdmin ? null : viewerId,
      )
    ).map((team) => ({
      id: team.id,
      name: team.name,
      people: team.members.map((member) => member.user),
    }));

    if (isAdmin) {
      const [managers, withoutTeam] = await Promise.all([
        this.dailyReportRepository.findAllTeamManagers(),
        this.dailyReportRepository.findPeopleWithoutTeam(),
      ]);
      if (managers.length > 0) {
        teams.push({ id: -1, name: "Yöneticiler", people: managers });
      }
      if (withoutTeam.length > 0) {
        teams.push({ id: -2, name: "Ekipsiz", people: withoutTeam });
      }
    }

    const ids = [
      ...new Set(teams.flatMap((team) => team.people.map((p) => p.id))),
    ].filter((id) => id !== viewerId);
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
        members: team.people
          .filter((person) => person.id !== viewerId)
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

  // ---------- İzinler ----------

  /**
   * Yönetici / Admin doğrudan izin girer.
   * Admin girerse onaylı başlar; yönetici girerse Admin'in son onayına gider.
   */
  async createLeave(
    viewerId: number,
    role: string,
    input: LeaveInput,
  ): Promise<LeaveItem> {
    await this.assertCanManageLeave(viewerId, role, input.userId);

    const prepared = this.prepareLeave(input);
    await this.assertNoOverlap(input.userId, prepared);

    const now = new Date();
    const leave = await this.dailyReportRepository.createLeave({
      ...prepared,
      userId: input.userId,
      createdById: viewerId,
      ...(role === "ADMIN"
        ? { status: "APPROVED" as const, decidedById: viewerId, decidedAt: now }
        : {
            status: "MANAGER_APPROVED" as const,
            managerApprovedById: viewerId,
            managerApprovedAt: now,
          }),
    });

    if (leave.status === "APPROVED") this.notifier.notifyEmployee(leave.id);
    else this.notifier.notifyApprovers(leave.id);

    return this.serializeLeave(leave);
  }

  /**
   * Çalışan kendisi için izin talep eder.
   * Önce yöneticisi, sonra Admin onaylar. Yöneticisi yoksa (ekipsiz ya da
   * kendisi yönetici) talep doğrudan Admin'in son onayına gider.
   */
  async requestLeave(
    userId: number,
    input: LeaveRequestInput,
  ): Promise<LeaveItem> {
    const prepared = this.prepareLeave(input);
    await this.assertNoOverlap(userId, prepared);

    const hasManager = await this.dailyReportRepository.hasManager(userId);
    const leave = await this.dailyReportRepository.createLeave({
      ...prepared,
      userId,
      status: hasManager ? "PENDING" : "MANAGER_APPROVED",
      createdById: userId,
    });

    this.notifier.notifyApprovers(leave.id);

    return this.serializeLeave(leave);
  }

  /**
   * Talebi onaylar ya da reddeder. İki aşama:
   * 1) PENDING: kişinin yöneticisi onaylarsa → MANAGER_APPROVED (Admin'e düşer)
   * 2) MANAGER_APPROVED: Admin onaylarsa → APPROVED (kesinleşir)
   * Admin ilk aşamadaki talebi de doğrudan sonuçlandırabilir.
   * Reddeden kim olursa olsun talep REJECTED olur.
   */
  async decideLeave(
    viewerId: number,
    role: string,
    leaveId: number,
    approve: boolean,
    note?: string,
  ): Promise<void> {
    const leave = await this.findLeaveOrFail(leaveId);
    const isAdmin = role === "ADMIN";
    const now = new Date();
    const decisionNote = note?.trim() || null;

    if (leave.status === "MANAGER_APPROVED") {
      if (!isAdmin) {
        throw new AppError("Bu talep son onayda; yalnızca Admin sonuçlandırabilir.", {
          statusCode: HTTP_STATUS.FORBIDDEN,
          code: "FORBIDDEN",
        });
      }
    } else if (leave.status === "PENDING") {
      await this.assertCanManageLeave(viewerId, role, leave.userId);

      if (approve && !isAdmin) {
        await this.dailyReportRepository.updateLeaveStatus(leaveId, {
          status: "MANAGER_APPROVED",
          managerApprovedById: viewerId,
          managerApprovedAt: now,
        });
        this.notifier.notifyApprovers(leaveId);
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

  /** Çalışan kendi talebini iptal eder: bekleyen ya da henüz başlamamış onaylı izin. */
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

    if (
      leave.status === "APPROVED" &&
      fromDateOnly(leave.startDate) <= todayInIstanbul()
    ) {
      throw this.leaveError(
        "Başlamış izin iptal edilemez. Değişiklik için yöneticine haber ver.",
      );
    }

    await this.dailyReportRepository.updateLeaveStatus(leaveId, {
      status: "CANCELLED",
    });
  }

  /** Yönetici / Admin bir izni tamamen siler. */
  /**
   * Yönetici / Admin bir izni iptal eder. Kayıt silinmez; "İptal edildi"
   * olarak kalır ve iptal eden kişi kaydedilir.
   */
  async deleteLeave(viewerId: number, role: string, leaveId: number) {
    const leave = await this.findLeaveOrFail(leaveId);
    await this.assertCanManageLeave(viewerId, role, leave.userId);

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

    // Yeni sonuçlananlar bu açılışta "Yeni" etiketiyle gösterilir, sonra görüldü sayılır
    const unseenIds = new Set(unseen.map((leave) => leave.id));
    await this.dailyReportRepository.markLeavesSeen([...unseenIds]);

    return {
      today,
      year: Number(year),
      usedAnnualDays,
      balance,
      leaves: leaves.map((leave) => ({
        ...this.serializeLeaveRow(leave, [], userId),
        isNew: unseenIds.has(leave.id),
      })),
    };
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
        await this.assertCanManageLeave(viewerId, role, leave.userId);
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
          });
          return;
        }

        const birth = profile?.birthDate ? fromDateOnly(profile.birthDate) : null;
        const { entitled, serviceYears, periodStart, periodEnd } =
          annualEntitlement(start, birth, today);
        const [used, pending] = await Promise.all([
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
        ]);

        result.set(userId, {
          startDate: start,
          serviceYears,
          entitled,
          used,
          pending,
          remaining: entitled - used,
          periodStart,
          periodEnd,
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
  ): Promise<LeaveListResponse> {
    if (to < from) {
      throw this.leaveError("Bitiş tarihi başlangıçtan önce olamaz.");
    }

    const userIds = await this.leaveScope(viewerId, role);

    const managed = await this.dailyReportRepository.findManagedMemberIds(viewerId);
    const [leaves, pending] = await Promise.all([
      this.dailyReportRepository.findLeavesInRange(
        userIds,
        toDateOnly(from),
        toDateOnly(to),
        // Son onaycı, yöneticinin henüz onaylamadığı talepleri görmez
        role === "ADMIN" ? { viewerId, managedIds: managed } : undefined,
      ),
      this.dailyReportRepository.findPendingLeaves(managed, role === "ADMIN"),
    ]);

    const teamsByUser = await this.dailyReportRepository.findTeamsOfUsers([
      ...leaves.map((leave) => leave.userId),
      ...pending.map((leave) => leave.userId),
    ]);
    const row = (leave: LeaveWithPeople) =>
      this.serializeLeaveRow(leave, teamsByUser.get(leave.userId) ?? [], viewerId);

    // Onay bekleyenlerde kişinin kalan yıllık izni de gösterilir
    const balances = await this.getAnnualBalances([
      ...new Set(pending.map((leave) => leave.userId)),
    ]);
    const pendingRow = (leave: LeaveWithPeople) => ({
      ...row(leave),
      annualRemaining: balances.get(leave.userId)?.remaining ?? null,
    });

    return {
      from,
      to,
      today: todayInIstanbul(),
      canManage: userIds === null || userIds.length > 0,
      leaves: leaves.map(row),
      pending: pending.map(pendingRow),
    };
  }

  /** Menü rozeti için: onayımı bekleyen izin talebi sayısı */
  async getPendingLeaveCount(viewerId: number, role: string): Promise<number> {
    const managed = await this.dailyReportRepository.findManagedMemberIds(viewerId);
    return this.dailyReportRepository.countPendingLeaves(managed, role === "ADMIN");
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
      type: input.type ?? null,
      period: input.period,
      startDate: toDateOnly(startDate),
      endDate: toDateOnly(endDate),
      startTime,
      endTime,
      note: input.note?.trim() || null,
      deductAnnual: input.deductAnnual ?? false,
      workDays,
    };
  }

  private async assertCanManageLeave(
    viewerId: number,
    role: string,
    userId: number,
  ): Promise<void> {
    const allowed =
      role === "ADMIN" ||
      (userId !== viewerId &&
        (await this.dailyReportRepository.isManagerOf(viewerId, userId)));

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

    await this.dailyReportRepository.createComment({
      reportId,
      authorId: viewerId,
      body,
      toUserId: null,
      isShared: true,
      hiddenFromIds: hidden,
    });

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
  ): Promise<DailyReportItem> {
    try {
      if (!reportDate || !isValidDateString(reportDate)) {
        throw new AppError("Rapor tarihi geçersiz.", {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "VALIDATION_ERROR",
        });
      }

      this.assertWritable(reportDate, todayInIstanbul());

      const date = toDateOnly(reportDate);
      const draft = await this.dailyReportRepository.findDraft(userId, date);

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
            reportDate,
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

    if (attachment.report.status === "SUBMITTED") {
      throw new AppError("Gönderilmiş raporun dosyaları değiştirilemez.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "REPORT_SENT",
      });
    }

    this.assertWritable(
      fromDateOnly(attachment.report.reportDate),
      todayInIstanbul(),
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
    this.assertWritable(input.reportDate, today);

    const reportDate = toDateOnly(input.reportDate);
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

    if (action === "SUBMITTED" && (!title || !text)) {
      throw new AppError(
        "Raporu göndermek için başlık ve rapor metni zorunludur.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "REPORT_INCOMPLETE",
        },
      );
    }

    const [draft, dayAssignments] = await Promise.all([
      this.dailyReportRepository.findDraft(userId, reportDate),
      this.dailyReportRepository.findAssignmentsForDay(
        userId,
        input.reportDate,
      ),
    ]);

    // Taslak ilk açıldığı andaki araç saklanır; atama sonradan değişse de geçmiş doğru kalır.
    const vehicleId =
      draft?.vehicleId ?? this.pickVehicle(dayAssignments, true)?.id ?? null;

    // Gönderilen rapor, yazanın o anki ekiplerinde kalır (ekip sonradan değişse de).
    const authorTeams =
      action === "SUBMITTED"
        ? ((
            await this.dailyReportRepository.findTeamsOfUsers([userId])
          ).get(userId) ?? [])
        : undefined;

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
    });

    return this.serialize(saved, userId);
  }

  private assertWritable(date: string, today: string): void {
    if (date < today) {
      throw new AppError(
        "Geçmiş günlerin raporları kilitlidir, değişiklik yapılamaz.",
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
