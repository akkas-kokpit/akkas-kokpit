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
import { createAttachmentUrl } from "../utils/attachment-url.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
  fromDateOnly,
  toDateOnly,
  todayInIstanbul,
} from "../utils/istanbul-date.js";
import { reportPlainText, sanitizeReportHtml } from "../utils/report-html.js";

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