import { AppError } from "../errors/app-error.js";
import type {
  DailyReportRepository,
  DailyReportWithRelations,
  ReportCommentWithAuthor,
  TeamReportWithRelations,
} from "../repositories/daily-report.repository.js";
import type {
  ReportCommentItem,
  UnreadRepliesResponse,
} from "../types/report-comment.js";
import type {
  DailyReportItem,
  MyReportDayResponse,
  MyReportSummaryItem,
  PersonItem,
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

type DayAssignments = Awaited<
  ReturnType<DailyReportRepository["findAssignmentsForDay"]>
>;

export class DailyReportService {
  constructor(private readonly dailyReportRepository: DailyReportRepository) {}
  /** Bir günün taslağı ve o gün gönderilen raporlar */
  async getMyDay(userId: number, date?: string): Promise<MyReportDayResponse> {
    const today = todayInIstanbul();
    const day = date ?? today;
    const dayDate = toDateOnly(day);

    const [draft, sent, dayAssignments, entries] = await Promise.all([
      this.dailyReportRepository.findDraft(userId, dayDate),
      this.dailyReportRepository.findSentOfDay(userId, dayDate),
      this.dailyReportRepository.findAssignmentsForDay(userId, day),
      // Rapor yalnızca bugün için yazılabildiği için kayıtlar da yalnızca bugün getirilir.
      day === today
        ? this.dailyReportRepository.findDoneEntriesOfDay(userId, dayDate)
        : Promise.resolve([]),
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

    return reports.map((report) => ({
      id: report.id,
      reportDate: fromDateOnly(report.reportDate),
      title: report.title,
      status: report.status,
      submittedAt: report.submittedAt?.toISOString() ?? null,
      readCount: report._count.reads,
      attachmentCount: report._count.attachments,
    }));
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
    const teamsByUser = await this.dailyReportRepository.findTeamsOfUsers([
      ...writerIds,
      ...missing.map((person) => person.id),
    ]);

    return {
      date: day,
      today,
      reports: reports.map((report) =>
        this.serializeTeam(report, viewerId, this.teamsOf(report, teamsByUser)),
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
    const teamsByUser = await this.dailyReportRepository.findTeamsOfUsers([
      report!.userId,
    ]);

    return this.serializeTeam(
      report!,
      viewerId,
      this.teamsOf(report!, teamsByUser),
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
   * İzni olan herkes, ayrıca kendisine en az bir rapor gönderilmiş olan herkes.
   */
  async canViewInbox(userId: number, hasPermission: boolean): Promise<boolean> {
    if (hasPermission) return true;
    return this.dailyReportRepository.hasReceivedReport(userId);
  }

  // ---------- Cevaplar ----------

  /** Raporun cevapları. Açan kişi için cevaplar "görüldü" sayılır. */
  async getComments(
    viewerId: number,
    role: string,
    reportId: number,
  ): Promise<ReportCommentItem[]> {
    await this.assertCanSeeReport(viewerId, role, reportId);

    const comments = await this.dailyReportRepository.findComments(
      reportId,
      viewerId,
    );
    await this.dailyReportRepository.markCommentsSeen(reportId, viewerId);

    return comments.map((comment) =>
      this.serializeComment(comment, viewerId),
    );
  }

  /**
   * Rapora cevap yazar. Cevaplar kişiye özeldir: yalnızca yazan ve
   * yazıldığı kişi görür (Admin dahil başka kimse görmez).
   * - Raporu alan kişi yalnızca raporun sahibine yazabilir.
   * - Raporun sahibi alıcılardan birine ya da kendisine cevap yazmış birine yazabilir.
   */
  async addComment(
    viewerId: number,
    role: string,
    reportId: number,
    rawBody: string,
    toUserId: number,
  ): Promise<ReportCommentItem[]> {
    const report = await this.assertCanSeeReport(viewerId, role, reportId);

    const isOwner = report.userId === viewerId;
    const allowed = isOwner
      ? new Set([
          ...report.recipients.map((item) => item.userId),
          ...report.comments.map((item) => item.authorId),
        ])
      : new Set([report.userId]);

    if (toUserId === viewerId || !allowed.has(toUserId)) {
      throw new AppError("Bu kişiye cevap yazılamıyor.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "INVALID_COMMENT_TARGET",
      });
    }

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
      toUserId,
    });

    return this.getComments(viewerId, role, reportId);
  }

  /** Menü rozeti ve rapor listeleri için: görülmemiş cevaplar */
  async getUnreadReplies(userId: number): Promise<UnreadRepliesResponse> {
    const reports =
      await this.dailyReportRepository.countUnreadComments(userId);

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
  ): ReportCommentItem {
    return {
      id: comment.id,
      body: comment.body,
      createdAt: comment.createdAt.toISOString(),
      author: {
        id: comment.author.id,
        fullName: `${comment.author.firstName} ${comment.author.lastName}`,
      },
      isMine: comment.authorId === viewerId,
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
  ): TeamReportItem {
    return {
      ...this.serialize(report, viewerId),
      author: { ...report.user, phone: null, teams },
      isReadByMe: report.reads.some((read) => read.userId === viewerId),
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