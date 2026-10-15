import { AppError } from "../errors/app-error.js";
import type {
  DailyReportRepository,
  DailyReportWithRelations,
} from "../repositories/daily-report.repository.js";
import type {
  DailyReportItem,
  MyReportDayResponse,
  MyReportSummaryItem,
  PersonItem,
  SaveReportInput,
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
const BODY_TEXT_MAX = 10000;

type DayAssignments = Awaited<
  ReturnType<DailyReportRepository["findAssignmentsForDay"]>
>;

export class DailyReportService {
  constructor(private readonly dailyReportRepository: DailyReportRepository) {}

  async getMyDay(userId: number, date?: string): Promise<MyReportDayResponse> {
    const today = todayInIstanbul();
    const day = date ?? today;
    const dayDate = toDateOnly(day);

    const [report, dayAssignments] = await Promise.all([
      this.dailyReportRepository.findByUserAndDate(userId, dayDate),
      this.dailyReportRepository.findAssignmentsForDay(userId, day),
    ]);

    // Bugünün raporu henüz yoksa, son gönderilen raporun alıcıları önerilir.
    const suggestedRecipients: PersonItem[] =
      !report && day === today
        ? await this.dailyReportRepository.findLastRecipients(userId, dayDate)
        : [];

    return {
      date: day,
      today,
      isLocked: day < today,
      // Rapor yazılmışsa o günkü araç, yazılmamışsa günün aracı gösterilir.
      vehicle:
        report?.vehicle ?? this.pickVehicle(dayAssignments, day === today),
      report: report ? this.serialize(report, userId) : null,
      suggestedRecipients,
    };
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

  saveDraft(userId: number, input: SaveReportInput): Promise<DailyReportItem> {
    return this.save(userId, input, "DRAFT");
  }

  submit(userId: number, input: SaveReportInput): Promise<DailyReportItem> {
    return this.save(userId, input, "SUBMITTED");
  }

  // ---------- Dosya ekleri ----------

  /** Bugünün raporuna dosya ekler. Rapor yoksa taslak olarak açılır. */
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
      const existing = await this.dailyReportRepository.findByUserAndDate(
        userId,
        date,
      );

      if ((existing?.attachments.length ?? 0) >= ATTACHMENT_MAX_COUNT) {
        throw new AppError(
          `Bir rapora en fazla ${ATTACHMENT_MAX_COUNT} dosya eklenebilir.`,
          {
            statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
            code: "TOO_MANY_ATTACHMENTS",
          },
        );
      }

      let reportId = existing?.id;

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

    if (text.length > BODY_TEXT_MAX) {
      throw new AppError(
        `Rapor metni en fazla ${BODY_TEXT_MAX} karakter olabilir.`,
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "REPORT_TOO_LONG",
        },
      );
    }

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

    const [existing, dayAssignments] = await Promise.all([
      this.dailyReportRepository.findByUserAndDate(userId, reportDate),
      this.dailyReportRepository.findAssignmentsForDay(userId, input.reportDate),
    ]);

    // Gönderilmiş rapor taslağa geri dönmez.
    const isSubmitted =
      action === "SUBMITTED" || existing?.status === "SUBMITTED";

    if (isSubmitted && (!title || !text)) {
      throw new AppError(
        "Raporu göndermek için başlık ve rapor metni zorunludur.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "REPORT_INCOMPLETE",
        },
      );
    }

    if (isSubmitted && recipientIds.length === 0) {
      throw new AppError("Raporunu göndermek için en az bir kişi seç.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "RECIPIENTS_REQUIRED",
      });
    }

    // Rapor ilk kaydedildiği andaki araç saklanır; atama sonradan değişse de geçmiş doğru kalır.
    const vehicleId =
      existing?.vehicleId ?? this.pickVehicle(dayAssignments, true)?.id ?? null;

    const saved = await this.dailyReportRepository.save({
      userId,
      reportDate,
      vehicleId,
      title,
      body: text ? body : "",
      status: isSubmitted ? "SUBMITTED" : "DRAFT",
      submittedAt: isSubmitted ? (existing?.submittedAt ?? new Date()) : null,
      recipientIds,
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