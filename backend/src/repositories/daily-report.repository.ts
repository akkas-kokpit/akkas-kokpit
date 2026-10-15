import { prisma } from "../config/env.js";
import type { Prisma, ReportStatus } from "../generated/prisma/client.js";
import { istanbulDayStart } from "../utils/istanbul-date.js";

const vehicleSummarySelect = {
  id: true,
  plate: true,
  brandModel: true,
} satisfies Prisma.VehicleSelect;

const personSelect = {
  id: true,
  firstName: true,
  lastName: true,
} satisfies Prisma.UserSelect;

/** Rapor alabilecek kişi: aktif ve Admin değil (Admin her raporu zaten görür). */
const recipientEligible = {
  isActive: true,
  role: { not: "ADMIN" },
} satisfies Prisma.UserWhereInput;

const reportInclude = {
  vehicle: { select: vehicleSummarySelect },
  recipients: {
    include: { user: { select: personSelect } },
    orderBy: { user: { firstName: "asc" } },
  },
  attachments: { orderBy: { createdAt: "asc" } },
  reads: {
    orderBy: { readAt: "asc" },
    include: { user: { select: personSelect } },
  },
} satisfies Prisma.DailyReportInclude;

export type DailyReportWithRelations = Prisma.DailyReportGetPayload<{
  include: typeof reportInclude;
}>;

/** Gelen raporlar için: rapor + yazan kişi */
const teamReportInclude = {
  ...reportInclude,
  user: { select: personSelect },
} satisfies Prisma.DailyReportInclude;

export type TeamReportWithRelations = Prisma.DailyReportGetPayload<{
  include: typeof teamReportInclude;
}>;

export class DailyReportRepository {
  findByUserAndDate(
    userId: number,
    reportDate: Date,
  ): Promise<DailyReportWithRelations | null> {
    return prisma.dailyReport.findUnique({
      where: { userId_reportDate: { userId, reportDate } },
      include: reportInclude,
    });
  }

  /**
   * Kişinin o günkü raporunu oluşturur ya da günceller ve alıcı listesini yeniler.
   * Hepsi tek işlemde yapılır; biri başarısız olursa hiçbiri uygulanmaz.
   */
  save(data: {
    userId: number;
    reportDate: Date;
    vehicleId: number | null;
    title: string;
    body: string;
    status: ReportStatus;
    submittedAt: Date | null;
    recipientIds: number[];
  }): Promise<DailyReportWithRelations> {
    const { userId, reportDate, recipientIds, ...fields } = data;

    return prisma.$transaction(async (tx) => {
      const report = await tx.dailyReport.upsert({
        where: { userId_reportDate: { userId, reportDate } },
        create: { userId, reportDate, ...fields },
        update: fields,
        select: { id: true },
      });

      await tx.reportRecipient.deleteMany({ where: { reportId: report.id } });

      if (recipientIds.length > 0) {
        await tx.reportRecipient.createMany({
          data: recipientIds.map((recipientId) => ({
            reportId: report.id,
            userId: recipientId,
          })),
        });
      }

      return tx.dailyReport.findUniqueOrThrow({
        where: { id: report.id },
        include: reportInclude,
      });
    });
  }

  /** Belirtilen günden önce gönderilmiş son raporun, hâlâ rapor alabilen alıcıları */
  async findLastRecipients(userId: number, before: Date) {
    const report = await prisma.dailyReport.findFirst({
      where: { userId, status: "SUBMITTED", reportDate: { lt: before } },
      orderBy: { reportDate: "desc" },
      select: {
        recipients: {
          where: { user: recipientEligible },
          select: { user: { select: personSelect } },
          orderBy: { user: { firstName: "asc" } },
        },
      },
    });

    return report?.recipients.map((item) => item.user) ?? [];
  }

  /** Raporun gönderilebileceği kişiler (kişinin kendisi hariç) */
  findRecipientOptions(excludeUserId: number) {
    return prisma.user.findMany({
      where: { ...recipientEligible, id: { not: excludeUserId } },
      select: personSelect,
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });
  }

  /** Verilen id'lerden kaçının gerçekten rapor alabilecek kişi olduğu */
  countEligibleRecipients(ids: number[], excludeUserId: number) {
    return prisma.user.count({
      where: {
        AND: [{ id: { in: ids } }, { id: { not: excludeUserId } }],
        ...recipientEligible,
      },
    });
  }

  findRecent(userId: number, since: Date) {
    return prisma.dailyReport.findMany({
      where: { userId, reportDate: { gte: since } },
      orderBy: { reportDate: "desc" },
      select: {
        id: true,
        reportDate: true,
        title: true,
        status: true,
        submittedAt: true,
        _count: { select: { attachments: true, reads: true } },
      },
    });
  }

  /** Kişinin o güne (İstanbul saatiyle) denk gelen, iptal edilmemiş atamaları */
  findAssignmentsForDay(userId: number, date: string) {
    const dayStart = istanbulDayStart(date);
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

    return prisma.vehicleAssignment.findMany({
      where: {
        userId,
        cancelledAt: null,
        startedAt: { lt: dayEnd },
        OR: [{ endedAt: null }, { endedAt: { gt: dayStart } }],
      },
      orderBy: { startedAt: "asc" },
      select: {
        startedAt: true,
        endedAt: true,
        vehicle: { select: vehicleSummarySelect },
      },
    });
  }

  // ---------- Dosya ekleri ----------

  findById(id: number): Promise<DailyReportWithRelations | null> {
    return prisma.dailyReport.findUnique({
      where: { id },
      include: reportInclude,
    });
  }

  /** Raporu yoksa boş bir taslak olarak açar, varsa dokunmaz. Rapor id'sini döner. */
  async ensureDraft(
    userId: number,
    reportDate: Date,
    vehicleId: number | null,
  ): Promise<number> {
    const report = await prisma.dailyReport.upsert({
      where: { userId_reportDate: { userId, reportDate } },
      create: { userId, reportDate, vehicleId },
      update: {},
      select: { id: true },
    });

    return report.id;
  }

  createAttachment(data: {
    reportId: number;
    fileName: string;
    storedName: string;
    mimeType: string;
    size: number;
  }) {
    return prisma.reportAttachment.create({ data });
  }

  /** Ek, ait olduğu rapor ve raporun alıcılarıyla birlikte */
  findAttachmentWithReport(id: number) {
    return prisma.reportAttachment.findUnique({
      where: { id },
      include: {
        report: {
          select: {
            id: true,
            userId: true,
            reportDate: true,
            status: true,
            recipients: { select: { userId: true } },
          },
        },
      },
    });
  }

  async deleteAttachment(id: number): Promise<void> {
    await prisma.reportAttachment.delete({ where: { id } });
  }

  findViewer(userId: number) {
    return prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, isActive: true },
    });
  }

  // ---------- Gelen raporlar ----------

  /**
   * O günün gönderilmiş raporları, yeniden eskiye.
   * Admin hepsini, diğerleri yalnızca kendilerine gönderilenleri görür.
   */
  findSubmittedForDay(
    reportDate: Date,
    viewerId: number,
    isAdmin: boolean,
  ): Promise<TeamReportWithRelations[]> {
    return prisma.dailyReport.findMany({
      where: {
        reportDate,
        status: "SUBMITTED",
        ...(isAdmin ? {} : { recipients: { some: { userId: viewerId } } }),
      },
      include: teamReportInclude,
      orderBy: { submittedAt: "desc" },
    });
  }

  findTeamReport(id: number): Promise<TeamReportWithRelations | null> {
    return prisma.dailyReport.findUnique({
      where: { id },
      include: teamReportInclude,
    });
  }

  /** Okundu kaydı ekler; zaten okunmuşsa ilk okuma zamanı korunur. */
  async markRead(reportId: number, userId: number): Promise<void> {
    await prisma.reportRead.upsert({
      where: { reportId_userId: { reportId, userId } },
      create: { reportId, userId },
      update: {},
    });
  }

  /** Rapor yazması beklenen herkes (Admin'in "göndermeyenler" listesi için) */
  findReportWriters() {
    return prisma.user.findMany({
      where: { isActive: true, role: { in: ["USER", "VEHICLE_MANAGER"] } },
      select: personSelect,
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });
  }

  /** Verilen tarih aralığında bu kişiye en az bir rapor göndermiş olanlar */
  findUsualSenders(viewerId: number, from: Date, to: Date) {
    return prisma.user.findMany({
      where: {
        isActive: true,
        id: { not: viewerId },
        dailyReports: {
          some: {
            status: "SUBMITTED",
            reportDate: { gte: from, lt: to },
            recipients: { some: { userId: viewerId } },
          },
        },
      },
      select: personSelect,
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });
  }
}