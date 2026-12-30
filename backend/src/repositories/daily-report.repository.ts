import { buildTesvikReportHtml } from "../utils/tesvik-report-html.js";
import { legalReportHtml } from "../services/legal-report.service.js";
import { buildOsgbReportHtml } from "../utils/osgb-report-html.js";
import { LEGAL_REPORT_SOURCE, OsgbReportActivityRepository } from "./osgb-report-activity.repository.js";
import {
  sanitizeReportHtml,
  reportPlainText,
} from "../utils/report-html.js";
import { AppError } from "../errors/app-error.js";

import { prisma } from "../config/env.js";
import type {
  LeavePeriod,
  LeaveStatus,
  LeaveType,
  Prisma,
  ReportStatus,
} from "../generated/prisma/client.js";
import { istanbulDayStart } from "../utils/istanbul-date.js";
import {
  collectPermissions,
  PERMISSION_SOURCES,
} from "../utils/effective-permissions.js";
import { permissionHolderWhere } from "../utils/effective-permissions.js";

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

/**
 * Rapor alabilecek kişi: aktif herkes. Admin listede yok, çünkü her raporu zaten görür.
 * Kişiye ilk rapor gönderildiğinde "Gelen raporlar" ekranı ona kendiliğinden açılır.
 */
const recipientEligible = {
  isActive: true,
  NOT: { roleAssignments: { some: { role: { isSystem: true } } } },
} satisfies Prisma.UserWhereInput;

const commentInclude = {
  author: { select: personSelect },
  toUser: { select: personSelect },
} satisfies Prisma.ReportCommentInclude;

const leaveListInclude = {
  user: { select: personSelect },
  createdBy: { select: personSelect },
  decidedBy: { select: personSelect },
  managerApprovedBy: { select: personSelect },
  attachments: {
    select: { id: true, fileName: true, size: true, mimeType: true },
    orderBy: { createdAt: "asc" },
  },
} satisfies Prisma.UserLeaveInclude;

export type LeaveWithPeople = Prisma.UserLeaveGetPayload<{
  include: typeof leaveListInclude;
}>;

export type ReportCommentWithAuthor = Prisma.ReportCommentGetPayload<{
  include: typeof commentInclude;
}>;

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

/**
 * Gelen raporlar ekranındaki ekip seçicide ekip yöneticilerini toplayan grup.
 * Gerçek bir ekip değildir; id'si veritabanındaki hiçbir ekiple çakışmasın diye eksidir.
 */
const MANAGERS_GROUP = { id: -1, name: "Yöneticiler" };

export class DailyReportRepository {
  private readonly osgbActivities = new OsgbReportActivityRepository();
  private readonly legalActivities = new OsgbReportActivityRepository(LEGAL_REPORT_SOURCE);


  /** Kullanıcının belirli bir taslağı (gönderilmemiş, silinmemiş) */
  findDraftById(
    userId: number,
    id: number,
  ): Promise<DailyReportWithRelations | null> {
    return prisma.dailyReport.findFirst({
      where: { id, userId, status: "DRAFT" },
      include: reportInclude,
    });
  }

  /** O günün en son düzenlenen taslağı (bir günde birden fazla olabilir) */
  findDraft(
    userId: number,
    reportDate: Date,
  ): Promise<DailyReportWithRelations | null> {
    return prisma.dailyReport.findFirst({
      where: { userId, reportDate, status: "DRAFT" },
      include: reportInclude,
      orderBy: { updatedAt: "desc" },
    });
  }

  /**
   * Bir günün Araç Planı kayıtları ("Günün işi"). Kayıtlar "PLANNED" olarak
   * girildiği ve "DONE"a hiç geçmediği için tür filtrelenmez; yarının planı
   * zaten başka tarihte durduğu için karışmaz.
   */
  findDoneEntriesOfDay(userId: number, date: Date) {
    return prisma.dailyEntry.findMany({
      where: { userId, entryDate: date },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        description: true,
        createdAt: true,
        vehicle: { select: { plate: true } },
      },
    });
  }
  /** Kişinin o gün gönderdiği raporlar, yeniden eskiye */
  findSentOfDay(
    userId: number,
    reportDate: Date,
  ): Promise<DailyReportWithRelations[]> {
    return prisma.dailyReport.findMany({
      where: { userId, reportDate, status: "SUBMITTED" },
      include: reportInclude,
      orderBy: { submittedAt: "desc" },
    });
  }

  /**
   * Verilen taslağı günceller ya da (id yoksa) yeni rapor oluşturur,
   * alıcı listesini yeniler. Hepsi tek işlemde yapılır.
   */
  save(data: {
    id: number | null;
    userId: number;
    reportDate: Date;
    vehicleId: number | null;
    title: string;
    body: string;
    status: ReportStatus;
    submittedAt: Date | null;
    recipientIds: number[];
    isImportant: boolean;
    authorTeams?: Prisma.InputJsonValue;
    /**
     * Gönderimde raporun sonuna eklenecek otomatik içerik (günün işleri,
     * ziyaretler, teklifler). since: o gün en son gönderilen rapor,
     * until: bu raporun gönderim anı.
     */
    buildAutoHtml?: (since: Date | null, until: Date) => Promise<string>;
  }): Promise<DailyReportWithRelations> {
    const { id, recipientIds, buildAutoHtml, ...fields } = data;

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM "User"
        WHERE id = ${fields.userId}
        FOR UPDATE
      `;

      if (id !== null) {
        const current = await tx.dailyReport.findFirst({
          where: {
            id,
            userId: fields.userId,
            status: "DRAFT",
          },
          select: { id: true },
        });

        if (!current) {
          throw new AppError(
            "Raporun durumu değişmiş. Sayfayı yenileyip tekrar dene.",
            {
              statusCode: 409,
              code: "REPORT_STATE_CHANGED",
            },
          );
        }
      }

      let finalBody = fields.body;
      let tesvikNoteIds: number[] = [];
      let osgbActivityIds: number[] = [];
      let legalActivityIds: number[] = [];

      if (fields.status === "SUBMITTED") {
        // Kullanıcı satırı yukarıda kilitli: aynı anda iki gönderim olmaz,
        // böylece aynı kayıt/ziyaret/teklif iki rapora girmez.
        const submittedAt = new Date();
        fields.submittedAt = submittedAt;

        const lastSent = await tx.dailyReport.findFirst({
          where: {
            userId: fields.userId,
            reportDate: fields.reportDate,
            status: "SUBMITTED",
          },
          orderBy: { submittedAt: "desc" },
          select: { submittedAt: true },
        });

        const autoHtml = buildAutoHtml
          ? await buildAutoHtml(lastSent?.submittedAt ?? null, submittedAt)
          : "";

        const lockedNotes = await tx.$queryRaw<
          { id: number }[]
        >`
          SELECT id
          FROM "ExternalReportActivity"
          WHERE source = 'TESVIK_AKKAS'
            AND "userId" = ${fields.userId}
            AND "reportDate" <= ${fields.reportDate}::date
            AND "reportId" IS NULL
          ORDER BY id
          FOR UPDATE
        `;

        const tesvikNotes =
          await tx.externalReportActivity.findMany({
            where: {
              id: { in: lockedNotes.map((note) => note.id) },
              userId: fields.userId,
              source: "TESVIK_AKKAS",
              reportId: null,
            },
            orderBy: [
              { activityAt: "asc" },
              { id: "asc" },
            ],
            select: {
              id: true,
              companyName: true,
              note: true,
              reportDate: true,
            },
          });

        // OSGB olayları Teşvik notlarının altına eklenir.
        const osgbActivities =
          await this.osgbActivities.lockPendingForReport(
            tx,
            fields.userId,
            fields.reportDate,
          );

        // Avukatın Hukuk Takip'teki dosya işlemleri
        const legalActivities =
          await this.legalActivities.lockPendingForReport(
            tx,
            fields.userId,
            fields.reportDate,
          );

        finalBody = sanitizeReportHtml(
          fields.body +
          autoHtml +
          buildTesvikReportHtml(tesvikNotes, fields.reportDate) +
          buildOsgbReportHtml(osgbActivities, fields.reportDate) +
          (await legalReportHtml(legalActivities, fields.reportDate)),
        );

        if (!fields.title.trim() || !reportPlainText(finalBody)) {
          throw new AppError(
            "Raporu göndermek için başlık ve rapor metni zorunludur.",
            {
              statusCode: 422,
              code: "REPORT_INCOMPLETE",
            },
          );
        }

        tesvikNoteIds = tesvikNotes.map((note) => note.id);
        osgbActivityIds = osgbActivities.map((activity) => activity.id);
        legalActivityIds = legalActivities.map((activity) => activity.id);
      }

      const reportFields = {
        ...fields,
        body: finalBody,
      };

      // Mail gibi: id yoksa yeni rapor/taslak açılır (günde birden fazla olabilir)
      const report = id
        ? await tx.dailyReport.update({
          where: { id },
          data: reportFields,
          select: { id: true },
        })
        : await tx.dailyReport.create({
          data: reportFields,
          select: { id: true },
        });

      await tx.reportRecipient.deleteMany({
        where: { reportId: report.id },
      });

      if (recipientIds.length > 0) {
        await tx.reportRecipient.createMany({
          data: recipientIds.map((recipientId) => ({
            reportId: report.id,
            userId: recipientId,
          })),
        });
      }

      if (
        fields.status === "SUBMITTED" &&
        tesvikNoteIds.length > 0
      ) {
        const linked = await tx.externalReportActivity.updateMany({
          where: {
            id: { in: tesvikNoteIds },
            userId: fields.userId,
            reportId: null,
          },
          data: {
            reportId: report.id,
          },
        });

        if (linked.count !== tesvikNoteIds.length) {
          throw new AppError(
            "Firma notlarının rapora aktarımı tamamlanamadı.",
            {
              statusCode: 409,
              code: "TESVIK_ACTIVITY_CONFLICT",
            },
          );
        }
      }

      if (fields.status === "SUBMITTED") {
        await this.osgbActivities.linkToReport(
          tx,
          osgbActivityIds,
          fields.userId,
          report.id,
        );
        await this.legalActivities.linkToReport(
          tx,
          legalActivityIds,
          fields.userId,
          report.id,
        );
      }

      return tx.dailyReport.findUniqueOrThrow({
        where: { id: report.id },
        include: reportInclude,
      });
    });
  }

  /** En son gönderilen raporun, hâlâ rapor alabilen alıcıları */
  async findLastRecipients(userId: number) {
    const report = await prisma.dailyReport.findFirst({
      where: { userId, status: "SUBMITTED" },
      orderBy: { submittedAt: "desc" },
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

  /** Kişinin üye olduğu ekiplerin, rapor alabilen yöneticileri */
  async findTeamManagers(userId: number) {
    const teams = await prisma.team.findMany({
      where: {
        members: { some: { userId } },
        managerId: { not: userId },
        manager: recipientEligible,
      },
      select: { manager: { select: personSelect } },
      orderBy: { name: "asc" },
    });

    return teams.map((team) => team.manager);
  }

  /** Verilen kişilerin üyesi olduğu ekipler: kişi id'si → ekipler (ada göre) */
  async findTeamsOfUsers(
    userIds: number[],
  ): Promise<Map<number, { id: number; name: string }[]>> {
    const result = new Map<number, { id: number; name: string }[]>();
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return result;

    const teams = await prisma.team.findMany({
      where: { members: { some: { userId: { in: ids } } } },
      select: {
        id: true,
        name: true,
        members: {
          where: { userId: { in: ids } },
          select: { userId: true },
        },
      },
      orderBy: { name: "asc" },
    });

    for (const team of teams) {
      for (const member of team.members) {
        const list = result.get(member.userId) ?? [];
        list.push({ id: team.id, name: team.name });
        result.set(member.userId, list);
      }
    }

    // Ekip yöneticileri ayrıca "Yöneticiler" grubunda görünür. Böylece bir ekibi
    // yönetip hiçbir ekibe üye olmayan kişi "Ekipsiz" sayılmaz.
    const managed = await prisma.team.findMany({
      where: { managerId: { in: ids } },
      select: { managerId: true },
      distinct: ["managerId"],
    });

    for (const { managerId } of managed) {
      const list = result.get(managerId) ?? [];
      list.push(MANAGERS_GROUP);
      result.set(managerId, list);
    }

    return result;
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

  /** Taslağı "Silinenler"e taşır (mail gibi; geri alınabilir). */
  async moveDraftToTrash(reportId: number): Promise<void> {
    await prisma.dailyReport.updateMany({
      where: { id: reportId, status: "DRAFT" },
      data: { status: "DELETED" },
    });
  }

  /** Kullanıcının silinen taslakları, en son silinen üstte */
  findTrash(userId: number): Promise<DailyReportWithRelations[]> {
    return prisma.dailyReport.findMany({
      where: { userId, status: "DELETED" },
      include: reportInclude,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    });
  }

  findTrashItem(
    userId: number,
    reportId: number,
  ): Promise<DailyReportWithRelations | null> {
    return prisma.dailyReport.findFirst({
      where: { id: reportId, userId, status: "DELETED" },
      include: reportInclude,
    });
  }

  /** Silinen taslağı geri alır (Taslaklar'a döner). */
  async restoreFromTrash(reportId: number, userId: number): Promise<boolean> {
    const result = await prisma.dailyReport.updateMany({
      where: { id: reportId, userId, status: "DELETED" },
      data: { status: "DRAFT" },
    });
    return result.count > 0;
  }

  /** Silinenlerdeki taslağı kalıcı siler (ekler, alıcılar cascade). */
  async purgeFromTrash(reportId: number): Promise<void> {
    await prisma.dailyReport.deleteMany({
      where: { id: reportId, status: "DELETED" },
    });
  }

  findRecent(userId: number, since: Date) {
    return prisma.dailyReport.findMany({
      // Taslaklar ne kadar eski olursa olsun listede kalır (silinene kadar)
      where: {
        userId,
        status: { not: "DELETED" },
        OR: [{ reportDate: { gte: since } }, { status: "DRAFT" }],
      },
      orderBy: [
        { reportDate: "desc" },
        { submittedAt: { sort: "desc", nulls: "first" } },
        // Aynı günün birden fazla taslağı: en son açılan üstte
        { id: "desc" },
      ],
      select: {
        id: true,
        reportDate: true,
        title: true,
        status: true,
        submittedAt: true,
        isImportant: true,
        _count: { select: { attachments: true, reads: true } },
      },
    });
  }

  /**
   * Kişinin kendi raporlarında arama: başlık, içerik (HTML etiketleri hariç)
   * ya da ek adı. pattern küçük harfe indirilmiş ILIKE kalıbıdır (I, İ, ı → i).
   * Türkçe büyük harfler sütunlarda translate ile küçültülür; böylece sonuç
   * veritabanının dil ayarına (collation) bağlı kalmaz.
   */
  searchOwn(userId: number, pattern: string, limit: number) {
    return prisma.$queryRaw<
      {
        id: number;
        reportDate: Date;
        title: string;
        body: string;
        status: "DRAFT" | "SUBMITTED";
        submittedAt: Date | null;
        isImportant: boolean;
        attachmentNames: string[];
      }[]
    >`
      SELECT
        r."id",
        r."reportDate",
        r."title",
        r."body",
        r."status"::text AS "status",
        r."submittedAt",
        r."isImportant",
        COALESCE(
          ARRAY(
            SELECT a."fileName" FROM "ReportAttachment" a
            WHERE a."reportId" = r."id"
            ORDER BY a."id"
          ),
          ARRAY[]::text[]
        ) AS "attachmentNames"
      FROM "DailyReport" r
      WHERE r."userId" = ${userId}
        AND r."status" <> 'DELETED'
        AND (
          translate(r."title", 'İIıŞĞÜÖÇÂÎÛ', 'iiişğüöçâîû') ILIKE ${pattern} ESCAPE '\\'
          OR translate(regexp_replace(r."body", '<[^>]*>', ' ', 'g'), 'İIıŞĞÜÖÇÂÎÛ', 'iiişğüöçâîû')
            ILIKE ${pattern} ESCAPE '\\'
          OR EXISTS (
            SELECT 1 FROM "ReportAttachment" a
            WHERE a."reportId" = r."id"
              AND translate(a."fileName", 'İIıŞĞÜÖÇÂÎÛ', 'iiişğüöçâîû') ILIKE ${pattern} ESCAPE '\\'
          )
        )
      ORDER BY r."reportDate" DESC, r."submittedAt" DESC NULLS FIRST
      LIMIT ${limit}
    `;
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

  /** Boş bir taslak açar (ilk dosya eklenince). Rapor id'sini döner. */
  async ensureDraft(
    userId: number,
    reportDate: Date,
    vehicleId: number | null,
  ): Promise<number> {
    const created = await prisma.dailyReport.create({
      data: { userId, reportDate, vehicleId },
      select: { id: true },
    });

    return created.id;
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

  // ---------- Müşteri ziyaretleri (rapora otomatik eklenir) ----------

  /** Kişilerin o günkü müşteri ziyaretleri, saat sırasıyla */
  /**
   * O günün müşteri ziyaretleri.
   * - Varsayılan (Gelen raporlar ekranı): yalnızca satışçının "Günü kapat ve
   *   gönder" dediği günler; taslaktaki ziyaretler gösterilmez.
   * - includeOpenDays (kişinin kendi günlük raporu): ziyaret kaydedildiği anda
   *   rapora düşer; günün kapatılması beklenmez.
   */
  async findSalesVisitsOfDay(
    userIds: number[],
    date: Date,
    options: { includeOpenDays?: boolean } = {},
  ) {
    if (userIds.length === 0) return [];

    let repIds = userIds;
    if (!options.includeOpenDays) {
      const submittedDays = await prisma.salesVisitDay.findMany({
        where: { userId: { in: userIds }, date, status: "SUBMITTED" },
        select: { userId: true },
      });
      repIds = submittedDays.map((day) => day.userId);
      if (repIds.length === 0) return [];
    }

    return prisma.salesVisit.findMany({
      where: { repId: { in: repIds }, date },
      orderBy: { visitedAt: "asc" },
      select: {
        id: true,
        repId: true,
        visitedAt: true,
        firmName: true,
        meetingType: true,
        contactName: true,
        contactTitle: true,
        // Görüşülen kişinin telefonu rapor metnine yazılır
        phone: true,
        services: true,
        otherService: true,
        notes: true,
        potentialJobs: true,
        createdAt: true,
      },
    });
  }

  /** Kişinin o gün (İstanbul saatiyle) sisteme girdiği teklifler */
  findOffersOfDay(userId: number, date: string) {
    const dayStart = istanbulDayStart(date);
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

    return prisma.offer.findMany({
      where: { createdById: userId, createdAt: { gte: dayStart, lt: dayEnd } },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        number: true,
        createdAt: true,
        customerName: true,
        contactName: true,
        contactPhone: true,
        price: true,
        totalPrice: true,
        priceUnit: true,
        details: true,
        area: { select: { name: true } },
        type: { select: { name: true } },
      },
    });
  }

  /** Henüz günlük rapora aktarılmamış Teşvik firma notları */
  findPendingTesvikNotes(userId: number, reportDate: Date) {
    return prisma.externalReportActivity.findMany({
      where: {
        source: "TESVIK_AKKAS",
        userId,
        reportDate: { lte: reportDate },
        reportId: null,
      },
      orderBy: [
        { activityAt: "asc" },
        { id: "asc" },
      ],
      select: {
        id: true,
        sourceId: true,
        companyName: true,
        note: true,
        activityAt: true,
        createdAt: true,
        updatedAt: true,
        sourceUpdatedAt: true,
        reportDate: true,
      },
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

  /** "Önceki raporlar" sorgularının ortak koşulu (görme kuralı getInbox ile aynı) */
  private historyWhere(options: {
    viewerId: number;
    isAdmin: boolean;
    authorId?: number;
  }): Prisma.DailyReportWhereInput {
    return {
      status: "SUBMITTED",
      ...(options.authorId ? { userId: options.authorId } : {}),
      ...(options.isAdmin
        ? {}
        : { recipients: { some: { userId: options.viewerId } } }),
    };
  }

  /**
   * Verilen günden önceki en yeni `take` raporun günleri (yeniden eskiye).
   * Sayfanın hangi güne kadar uzanacağını bulmak için; rapor içeriği gelmez.
   */
  async findHistoryDays(options: {
    before: Date;
    viewerId: number;
    isAdmin: boolean;
    authorId?: number;
    take: number;
  }): Promise<Date[]> {
    const rows = await prisma.dailyReport.findMany({
      where: { ...this.historyWhere(options), reportDate: { lt: options.before } },
      select: { reportDate: true },
      orderBy: [{ reportDate: "desc" }, { id: "desc" }],
      take: options.take,
    });
    return rows.map((row) => row.reportDate);
  }

  /** [from, before) aralığındaki raporların tamamı: bir gün asla yarıda kalmaz */
  findSubmittedBetween(options: {
    from: Date;
    before: Date;
    viewerId: number;
    isAdmin: boolean;
    authorId?: number;
  }): Promise<TeamReportWithRelations[]> {
    return prisma.dailyReport.findMany({
      where: {
        ...this.historyWhere(options),
        reportDate: { gte: options.from, lt: options.before },
      },
      include: teamReportInclude,
      orderBy: [{ reportDate: "desc" }, { submittedAt: "desc" }, { id: "desc" }],
    });
  }

  /** Bu günden önce (görebildiği) rapor kaldı mı? */
  async hasSubmittedBefore(options: {
    before: Date;
    viewerId: number;
    isAdmin: boolean;
    authorId?: number;
  }): Promise<boolean> {
    const row = await prisma.dailyReport.findFirst({
      where: { ...this.historyWhere(options), reportDate: { lt: options.before } },
      select: { id: true },
    });
    return !!row;
  }

  findTeamReport(id: number): Promise<TeamReportWithRelations | null> {
    return prisma.dailyReport.findUnique({
      where: { id },
      include: teamReportInclude,
    });
  }

  /** Okundu kaydı ekler; zaten okunmuşsa ilk okuma zamanı korunur. */
  async markRead(reportId: number, userId: number): Promise<void> {
    // upsert aynı anda gelen iki istekte ikisi de "yok" görüp eklemeye
    // çalışınca çakışma hatası verir. ON CONFLICT DO NOTHING tek adımdır;
    // kayıt varsa dokunmaz, ilk okuma zamanı korunur.
    await prisma.reportRead.createMany({
      data: [{ reportId, userId }],
      skipDuplicates: true,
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

  /**
   * Bu kişiye rapor göndermesi beklenenler: yönettiği ekiplerin üyeleri
   * ve verilen tarih aralığında ona en az bir rapor göndermiş olanlar
   */
  findUsualSenders(viewerId: number, from: Date, to: Date) {
    return prisma.user.findMany({
      where: {
        isActive: true,
        id: { not: viewerId },
        OR: [
          { teamMemberships: { some: { team: { managerId: viewerId } } } },
          {
            dailyReports: {
              some: {
                status: "SUBMITTED",
                reportDate: { gte: from, lt: to },
                recipients: { some: { userId: viewerId } },
              },
            },
          },
        ],
      },
      select: personSelect,
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });
  }

  /**
   * Kişinin henüz okumadığı gönderilmiş raporların sayısı.
   * onlyImportant: yalnız "Önemli" işaretli olanlar.
   */
  countUnread(viewerId: number, isAdmin: boolean, since: Date, onlyImportant = false) {
    return prisma.dailyReport.count({
      where: {
        status: "SUBMITTED",
        ...(onlyImportant ? { isImportant: true } : {}),
        reportDate: { gte: since },
        userId: { not: viewerId },
        reads: { none: { userId: viewerId } },
        ...(isAdmin ? {} : { recipients: { some: { userId: viewerId } } }),
      },
    });
  }

  /** Kişiye şimdiye kadar en az bir rapor gönderilmiş mi? ("Gelen raporlar" menüsü için) */
  async hasReceivedReport(userId: number): Promise<boolean> {
    const found = await prisma.reportRecipient.findFirst({
      where: { userId, report: { status: "SUBMITTED" } },
      select: { reportId: true },
    });

    return !!found;
  }

  // ---------- Cevaplar ----------

  /** Cevap yazma/okuma yetkisi için raporun sahibi, durumu ve alıcıları */
  findReportAccess(id: number) {
    return prisma.dailyReport.findUnique({
      where: { id },
      select: {
        id: true,
        userId: true,
        status: true,
        recipients: { select: { userId: true } },
        comments: { select: { authorId: true }, distinct: ["authorId"] },
      },
    });
  }

  /**
   * Raporun bu kişinin görebileceği cevapları, eskiden yeniye.
   * Normalde yalnızca kişinin yazdığı ve kendisine yazılan cevaplar gelir.
   * all = true (Admin): raporun bütün cevapları.
   */
  findComments(
    reportId: number,
    viewerId: number,
    all = false,
  ): Promise<ReportCommentWithAuthor[]> {
    return prisma.reportComment.findMany({
      where: all
        ? // Admin: kendisinden gizlenenler hariç bütün mesajlar
        { reportId, NOT: { hiddenFromIds: { has: viewerId } } }
        : {
          reportId,
          // Ortak mesajlar ve kişinin taraf olduğu eski özel mesajlar
          OR: [
            { isShared: true, NOT: { hiddenFromIds: { has: viewerId } } },
            { authorId: viewerId },
            { toUserId: viewerId },
          ],
        },
      include: commentInclude,
      orderBy: { createdAt: "asc" },
    });
  }

  async createComment(data: {
    reportId: number;
    authorId: number;
    body: string;
    toUserId: number | null;
    isShared?: boolean;
    hiddenFromIds?: number[];
  }): Promise<{ id: number }> {
    return prisma.reportComment.create({ data, select: { id: true } });
  }

  /**
   * Raporlardaki yazışma mesajı sayıları (rapor id → sayı).
   * Normalde kişinin taraf olduğu mesajlar; all = true (Admin) ise hepsi.
   */
  async countCommentsByReport(
    reportIds: number[],
    viewerId: number,
    all = false,
  ): Promise<Map<number, number>> {
    if (reportIds.length === 0) return new Map();

    const rows = await prisma.reportComment.groupBy({
      by: ["reportId"],
      where: {
        reportId: { in: reportIds },
        ...(all
          ? { NOT: { hiddenFromIds: { has: viewerId } } }
          : {
            OR: [
              { isShared: true, NOT: { hiddenFromIds: { has: viewerId } } },
              { authorId: viewerId },
              { toUserId: viewerId },
            ],
          }),
      },
      _count: { _all: true },
    });

    return new Map(rows.map((row) => [row.reportId, row._count._all]));
  }

  /** Admin kullanıcılar (Erkan Bey): yazışmada "Kime" listesinde gösterilir */
  findAdmins() {
    return prisma.user.findMany({
      where: { role: "ADMIN", isActive: true },
      select: { id: true, firstName: true, lastName: true },
      orderBy: { id: "asc" },
    });
  }

  /** Kişinin bu raporun cevaplarını şimdi gördüğünü kaydeder. */
  async markCommentsSeen(reportId: number, userId: number): Promise<void> {
    const now = new Date();

    await prisma.reportCommentSeen.upsert({
      where: { reportId_userId: { reportId, userId } },
      create: { reportId, userId, seenAt: now },
      update: { seenAt: now },
    });
  }

  /**
   * Kişinin henüz görmediği cevaplar: kendisine yazılmış ve
   * o raporun cevaplarını son açışından sonra gelenler.
   * isMine: cevap kişinin kendi raporuna mı yazılmış?
   */
  async countUnreadComments(
    userId: number,
    isAdmin = false,
  ): Promise<{ reportId: number; count: number; isMine: boolean }[]> {
    return prisma.$queryRaw<
      { reportId: number; count: number; isMine: boolean }[]
    >`
      SELECT
        c."reportId" AS "reportId",
        COUNT(*)::int AS "count",
        (r."userId" = ${userId}) AS "isMine"
      FROM "ReportComment" c
      JOIN "DailyReport" r ON r."id" = c."reportId"
      LEFT JOIN "ReportCommentSeen" s
        ON s."reportId" = c."reportId" AND s."userId" = ${userId}
      WHERE (
          c."toUserId" = ${userId}
          -- Ortak yazışma: raporun sahibi, alıcıları ve Admin için (kendi yazdıkları hariç)
          OR (
            c."isShared" = true
            AND c."authorId" <> ${userId}
            AND NOT (${userId} = ANY(c."hiddenFromIds"))
            AND (
              r."userId" = ${userId}
              OR ${isAdmin}::boolean
              OR EXISTS (
                SELECT 1 FROM "ReportRecipient" rr
                WHERE rr."reportId" = r."id" AND rr."userId" = ${userId}
              )
            )
          )
        )
        AND r."status" = 'SUBMITTED'
        AND (s."seenAt" IS NULL OR c."createdAt" > s."seenAt")
      GROUP BY c."reportId", r."userId"
    `;
  }

  // ---------- Ekip durumu (yöneticinin ekipleri) ----------

  /**
   * Ekipler ve aktif üyeleri (ekip adına, üyeler ada göre).
   * managerId verilirse yalnızca o kişinin yönettiği ekipler, verilmezse hepsi (Admin).
   */
  findTeamsWithMembers(managerId: number | null) {
    return prisma.team.findMany({
      where: managerId === null ? {} : { managerId },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        // Yönetici kendi ekibinin listesinde de görünür (ayrı "Yöneticiler" grubu yok)
        manager: {
          select: { ...personSelect, phone: true, email: true, isActive: true },
        },
        members: {
          where: {
            user: { isActive: true },
            ...(managerId === null ? {} : { userId: { not: managerId } }),
          },
          orderBy: { user: { firstName: "asc" } },
          select: {
            user: {
              select: { ...personSelect, phone: true, email: true },
            },
          },
        },
      },
    });
  }

  /**
   * Rapor takvimi: aralıktaki gönderilmiş raporlar. Admin herkesinkini;
   * diğerleri verilen kişilerinkini (ekipleri) ve kendisine gönderilenleri görür.
   * İçerik gelmez; yalnız başlık, önem ve izleyicinin açıp açamayacağı.
   */
  findCalendarReports(options: {
    viewerId: number;
    isAdmin: boolean;
    userIds: number[];
    from: Date;
    to: Date;
  }) {
    const { viewerId, isAdmin, userIds, from, to } = options;

    return prisma.dailyReport.findMany({
      where: {
        status: "SUBMITTED",
        reportDate: { gte: from, lte: to },
        ...(isAdmin
          ? {}
          : {
            OR: [
              { userId: { in: userIds } },
              { recipients: { some: { userId: viewerId } } },
            ],
          }),
      },
      select: {
        id: true,
        userId: true,
        reportDate: true,
        title: true,
        isImportant: true,
        submittedAt: true,
        user: { select: { id: true, firstName: true, lastName: true } },
        recipients: { where: { userId: viewerId }, select: { userId: true } },
        reads: { where: { userId: viewerId }, select: { userId: true } },
      },
      orderBy: [{ reportDate: "asc" }, { submittedAt: "asc" }],
    });
  }

  /** Verilen kişilerin o gün gönderdiği raporların gönderim saatleri */
  async findSubmittedTimesForDay(userIds: number[], reportDate: Date) {
    if (userIds.length === 0) return [];

    return prisma.dailyReport.findMany({
      where: { userId: { in: userIds }, reportDate, status: "SUBMITTED" },
      select: { userId: true, submittedAt: true },
      orderBy: { submittedAt: "asc" },
    });
  }

  /** Bütün ekip yöneticileri (Admin'in "Yöneticiler" grubu için) */
  findAllTeamManagers() {
    return prisma.user.findMany({
      where: { isActive: true, managedTeams: { some: {} } },
      select: { ...personSelect, phone: true, email: true },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });
  }

  /** Hiçbir ekibe üye ya da yönetici olmayan aktif kişiler (Admin'in "Ekipsiz" grubu) */
  findPeopleWithoutTeam() {
    return prisma.user.findMany({
      where: {
        isActive: true,
        teamMemberships: { none: {} },
        managedTeams: { none: {} },
        NOT: { roleAssignments: { some: { role: { isSystem: true } } } },
      },
      select: { ...personSelect, phone: true, email: true },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });
  }

  /** Kişi en az bir ekibin yöneticisi mi? */
  async managesAnyTeam(userId: number): Promise<boolean> {
    const count = await prisma.team.count({ where: { managerId: userId } });
    return count > 0;
  }

  /** Kişi, verilen kişinin üyesi olduğu bir ekibin yöneticisi mi? */
  async isManagerOf(managerId: number, userId: number): Promise<boolean> {
    const count = await prisma.team.count({
      where: { managerId, members: { some: { userId } } },
    });
    return count > 0;
  }

  // ---------- İzinler ----------

  /** Verilen kişilerin o güne denk gelen onaylı izinleri */
  findLeavesForDay(userIds: number[], day: Date) {
    if (userIds.length === 0) return Promise.resolve([]);

    return prisma.userLeave.findMany({
      where: {
        userId: { in: userIds },
        status: "APPROVED",
        startDate: { lte: day },
        endDate: { gte: day },
      },
      orderBy: { createdAt: "asc" },
    });
  }

  /**
   * Tarih aralığına denk gelen izinler (başlangıca göre).
   * userIds null ise herkesinki (Admin).
   */
  findLeavesInRange(
    userIds: number[] | null,
    from: Date,
    to: Date,
    /**
     * Son onaycı (Admin) için: yönetici aşamasını geçmemiş talepleri gizle.
     * Yalnızca kendi yönettiği kişilerinkini ve son onaya ulaşmış olanları görür.
     */
    finalViewer?: { viewerId: number; managedIds: number[] },
  ) {
    if (userIds !== null && userIds.length === 0) return Promise.resolve([]);

    const visibility: Prisma.UserLeaveWhereInput = finalViewer
      ? {
        OR: [
          { status: { in: ["APPROVED", "MANAGER_APPROVED"] } },
          { managerApprovedById: { not: null } },
          { decidedById: finalViewer.viewerId },
          { userId: { in: finalViewer.managedIds } },
        ],
      }
      : {};

    return prisma.userLeave.findMany({
      where: {
        ...(userIds === null ? {} : { userId: { in: userIds } }),
        startDate: { lte: to },
        endDate: { gte: from },
        ...visibility,
      },
      orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
      include: leaveListInclude,
    });
  }

  /**
   * Onayımı bekleyen talepler:
   * - memberIds: yöneticinin onayını bekleyen (PENDING) kişiler
   * - finalApproval: true ise son onay bekleyen (MANAGER_APPROVED) bütün talepler
   */
  findPendingLeaves(memberIds: number[], finalApproval: boolean) {
    const where = this.pendingWhere(memberIds, finalApproval);
    if (!where) return Promise.resolve([]);

    return prisma.userLeave.findMany({
      where,
      orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
      include: leaveListInclude,
    });
  }

  /** Kişinin verilen tarihlerle çakışan açık (bekleyen ya da onaylı) izinleri */
  findActiveLeavesOverlapping(userId: number, from: Date, to: Date) {
    return prisma.userLeave.findMany({
      where: {
        userId,
        status: { in: ["PENDING", "MANAGER_APPROVED", "APPROVED"] },
        startDate: { lte: to },
        endDate: { gte: from },
      },
    });
  }

  /* ---------- İK bildirimi: yeni onaylanan izinler ---------- */

  /** Bu kişinin "X izinli" bildirimlerini en son gördüğü zaman */
  async findLeaveInfoSeenAt(userId: number): Promise<Date | null> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { leaveInfoSeenAt: true },
    });
    return user?.leaveInfoSeenAt ?? null;
  }

  /** Tüm İzinler açıldı: bildirimler görüldü */
  async markLeaveInfoSeen(userId: number): Promise<void> {
    await prisma.user.update({
      where: { id: userId },
      data: { leaveInfoSeenAt: new Date() },
    });
  }

  /**
   * Bu tarihten sonra başkasına ait izinlerde olanlar:
   * - onaylanan (onu bu kişi onaylamadıysa)
   * - çalışanın kendisinin iptal ettiği ya da erken döndüğü onaylı izinler
   * userIds verilirse yalnızca o kişilerin izinleri (yöneticinin ekibi).
   */
  private leaveInfoWhere(
    viewerId: number,
    since: Date,
    userIds: number[] | null,
  ): Prisma.UserLeaveWhereInput {
    return {
      userId: userIds ? { in: userIds, not: viewerId } : { not: viewerId },
      OR: [
        {
          status: "APPROVED",
          decidedAt: { gt: since },
          OR: [{ decidedById: null }, { decidedById: { not: viewerId } }],
        },
        { ownerChangedAt: { gt: since } },
      ],
    };
  }

  countLeaveInfo(viewerId: number, since: Date, userIds: number[] | null): Promise<number> {
    return prisma.userLeave.count({ where: this.leaveInfoWhere(viewerId, since, userIds) });
  }

  findLeaveInfo(viewerId: number, since: Date, userIds: number[] | null) {
    return prisma.userLeave.findMany({
      where: this.leaveInfoWhere(viewerId, since, userIds),
      select: {
        id: true,
        type: true,
        period: true,
        startDate: true,
        endDate: true,
        startTime: true,
        endTime: true,
        workDays: true,
        note: true,
        status: true,
        decidedAt: true,
        ownerChangedAt: true,
        originalEndDate: true,
        user: { select: { id: true, firstName: true, lastName: true } },
        decidedBy: { select: { firstName: true, lastName: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 50,
    });
  }

  /** Çalışan sonuçlanan izinlerini gördü (bildirim rozeti sıfırlanır) */
  async markLeavesSeen(ids: number[]): Promise<void> {
    if (ids.length === 0) return;
    await prisma.userLeave.updateMany({
      where: { id: { in: ids } },
      data: { employeeSeenAt: new Date() },
    });
  }

  /** Çalışanın henüz görmediği sonuçlanmış (onay / red / iptal) izinleri */
  async findUnseenDecisions(userId: number) {
    const leaves = await prisma.userLeave.findMany({
      where: {
        userId,
        OR: [
          {
            status: { in: ["APPROVED", "REJECTED", "CANCELLED"] },
            decidedAt: { not: null },
            decidedById: { not: userId },
          },
          // Yıllık izinden düşüldü bildirimi
          { status: "APPROVED", deductAnnual: true, realizedAt: { not: null } },
        ],
      },
      select: {
        id: true,
        decidedAt: true,
        decidedById: true,
        deductAnnual: true,
        realizedAt: true,
        employeeSeenAt: true,
      },
    });
    return leaves.filter((leave) => {
      const marks = [
        leave.decidedById !== userId ? leave.decidedAt : null,
        leave.deductAnnual ? leave.realizedAt : null,
      ].filter((mark): mark is Date => mark !== null);
      return marks.some(
        (mark) => leave.employeeSeenAt === null || leave.employeeSeenAt < mark,
      );
    });
  }

  /** Kişinin kendi izinleri (son bir yıl ve sonrası), yeniden eskiye */
  findOwnLeaves(userId: number, since: Date) {
    return prisma.userLeave.findMany({
      where: { userId, endDate: { gte: since } },
      orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
      include: leaveListInclude,
    });
  }

  // ---------- İzin belgeleri ----------

  createLeaveAttachment(data: {
    leaveId: number;
    fileName: string;
    storedName: string;
    mimeType: string;
    size: number;
    uploadedById: number;
  }) {
    return prisma.leaveAttachment.create({ data });
  }

  countLeaveAttachments(leaveId: number) {
    return prisma.leaveAttachment.count({ where: { leaveId } });
  }

  findLeaveAttachment(id: number) {
    return prisma.leaveAttachment.findUnique({
      where: { id },
      include: { leave: { select: { id: true, userId: true, status: true } } },
    });
  }

  async deleteLeaveAttachment(id: number): Promise<void> {
    await prisma.leaveAttachment.delete({ where: { id } });
  }

  /** Kişinin (rolden ya da kendisine özel) bu izni var mı? Admin her şeye sahiptir. */
  async userHasPermission(userId: number, permission: string): Promise<boolean> {
    const count = await prisma.user.count({
      where: {
        id: userId,
        isActive: true,
        OR: [
          { role: "ADMIN" },
          ...permissionHolderWhere(permission),
        ],
      },
    });
    return count > 0;
  }

  // ---------- İzin e-posta bildirimleri ----------

  findLeaveForNotification(id: number) {
    return prisma.userLeave.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
        managerApprovedBy: { select: { firstName: true, lastName: true } },
        decidedBy: { select: { firstName: true, lastName: true } },
      },
    });
  }

  /** Kişinin ekip yöneticileri (kendisi hariç, aktif olanlar) */
  findTeamManagersOf(userId: number) {
    return prisma.user.findMany({
      where: {
        isActive: true,
        id: { not: userId },
        managedTeams: { some: { members: { some: { userId } } } },
      },
      select: { id: true, email: true },
    });
  }

  /** Son onay verebilenler: Admin ve "İzinlerde son onayı ver" yetkisi olanlar */
  findFinalApprovers() {
    const permission = "leaves:approve";
    return prisma.user.findMany({
      where: {
        isActive: true,
        OR: [
          { role: "ADMIN" },
          ...permissionHolderWhere(permission),
        ],
      },
      select: { id: true, email: true },
    });
  }

  /** İzin hesabı için kişi kartındaki işe başlama ve doğum tarihleri */
  async findLeaveProfiles(userIds: number[]): Promise<
    Map<
      number,
      {
        startDate: Date | null;
        birthDate: Date | null;
        openingDays: number | null;
        openingDate: Date | null;
        openingNote: string | null;
      }
    >
  > {
    if (userIds.length === 0) return new Map();
    const profiles = await prisma.personnelProfile.findMany({
      where: { userId: { in: userIds } },
      select: {
        userId: true,
        officialStartDate: true,
        actualStartDate: true,
        birthDate: true,
        leaveOpeningDays: true,
        leaveOpeningDate: true,
        leaveOpeningNote: true,
      },
    });
    return new Map(
      profiles.map((profile) => [
        profile.userId,
        {
          startDate: profile.officialStartDate ?? profile.actualStartDate,
          birthDate: profile.birthDate,
          openingDays: profile.leaveOpeningDays,
          openingDate: profile.leaveOpeningDate,
          openingNote: profile.leaveOpeningNote,
        },
      ]),
    );
  }

  /** İzin raporu: aktif çalışanlar (ids null → herkes) */
  findReportUsers(ids: number[] | null) {
    return prisma.user.findMany({
      where: { isActive: true, ...(ids ? { id: { in: ids } } : {}) },
      select: { id: true, firstName: true, lastName: true, email: true },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });
  }

  // ---------- Hatırlatma ve yıldönümü bildirimleri ----------

  /** Bu tarihten önce oluşturulmuş, hâlâ onay bekleyen, hatırlatılmamış talepler */
  findLeavesNeedingReminder(before: Date) {
    return prisma.userLeave.findMany({
      where: {
        status: { in: ["PENDING", "MANAGER_APPROVED"] },
        reminderSentAt: null,
        createdAt: { lt: before },
      },
      select: { id: true },
      take: 200,
    });
  }

  /** Aynı talebe iki kez hatırlatma gitmesin (true → bu çağrı gönderir) */
  async claimLeaveReminder(id: number): Promise<boolean> {
    const result = await prisma.userLeave.updateMany({
      where: { id, reminderSentAt: null },
      data: { reminderSentAt: new Date() },
    });
    return result.count === 1;
  }

  /** Kalan izni (devir) girilmiş aktif çalışanlar: yıldönümü bildirimi için */
  findOpeningProfiles() {
    return prisma.personnelProfile.findMany({
      where: {
        leaveOpeningDays: { not: null },
        leaveOpeningDate: { not: null },
        user: { isActive: true },
      },
      select: {
        userId: true,
        officialStartDate: true,
        actualStartDate: true,
        birthDate: true,
        leaveOpeningDate: true,
        leaveGrantNotifiedFor: true,
        user: { select: { email: true, firstName: true, lastName: true } },
      },
    });
  }

  setGrantNotified(userId: number, date: Date) {
    return prisma.personnelProfile.update({
      where: { userId },
      data: { leaveGrantNotifiedFor: date },
    });
  }

  /** Kişi kartı › İzinler: yıllık izin devrini (açılış bakiyesi) kaydeder */
  setLeaveOpening(
    userId: number,
    data: {
      days: number | null;
      date: Date | null;
      note: string | null;
      updatedById: number;
    },
  ) {
    const fields = {
      leaveOpeningDays: data.days,
      leaveOpeningDate: data.date,
      leaveOpeningNote: data.note,
      updatedById: data.updatedById,
    };
    return prisma.personnelProfile.upsert({
      where: { userId },
      create: { userId, ...fields },
      update: fields,
    });
  }

  async personExists(userId: number): Promise<boolean> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    return !!user;
  }

  /** Bir mazeret nedeniyle bu aralıkta başlayan izinler (iptal ve red hariç) */
  findExcuseLeaves(
    userId: number,
    excuseReason: string,
    from: Date,
    to: Date,
    excludeLeaveId?: number,
  ) {
    return prisma.userLeave.findMany({
      where: {
        userId,
        excuseReason,
        status: { in: ["PENDING", "MANAGER_APPROVED", "APPROVED"] },
        startDate: { gte: from, lte: to },
        ...(excludeLeaveId ? { id: { not: excludeLeaveId } } : {}),
      },
      select: { startDate: true, endDate: true, period: true, workDays: true },
      orderBy: { startDate: "asc" },
    });
  }

  /** Bir mazeret nedeniyle alınan / talep edilen iş günü toplamı (iptal ve red hariç) */
  async sumExcuseDays(
    userId: number,
    excuseReason: string,
    from: Date,
    to: Date,
    excludeLeaveId?: number,
  ): Promise<number> {
    const result = await prisma.userLeave.aggregate({
      where: {
        userId,
        excuseReason,
        status: { in: ["PENDING", "MANAGER_APPROVED", "APPROVED"] },
        startDate: { gte: from, lte: to },
        ...(excludeLeaveId ? { id: { not: excludeLeaveId } } : {}),
      },
      _sum: { workDays: true },
    });
    return result._sum.workDays ?? 0;
  }

  /** Onay bekleyen (yıllıktan düşülecek) iş günü toplamı */
  async sumPendingAnnualDays(userId: number, from: Date, to: Date): Promise<number> {
    const result = await prisma.userLeave.aggregate({
      where: {
        userId,
        status: { in: ["PENDING", "MANAGER_APPROVED"] },
        deductAnnual: true,
        startDate: { gte: from, lte: to },
      },
      _sum: { workDays: true },
    });
    return result._sum.workDays ?? 0;
  }

  /** Kişinin bir yılda kullandığı (onaylı, yıllıktan düşülen) iş günü toplamı */
  /** Planlanan: onaylı ama günü henüz geçmemiş (kullanılan sayılmayan) yıllık izin */
  async sumPlannedAnnualDays(userId: number, from: Date, to: Date): Promise<number> {
    const result = await prisma.userLeave.aggregate({
      where: {
        userId,
        status: "APPROVED",
        deductAnnual: true,
        realizedAt: null,
        startDate: { gte: from, lte: to },
      },
      _sum: { workDays: true },
    });
    return result._sum.workDays ?? 0;
  }

  // ---------- Gün sonu kontrolü (izin gerçekleşti mi?) ----------

  /** Günleri geçmiş, henüz kontrol edilmemiş onaylı izinler */
  findLeavesToCheck(today: Date) {
    return prisma.userLeave.findMany({
      where: {
        status: "APPROVED",
        realizedAt: null,
        attendanceCheckedAt: null,
        endDate: { lt: today },
      },
      select: {
        id: true,
        userId: true,
        startDate: true,
        endDate: true,
        period: true,
        deductAnnual: true,
      },
      orderBy: { endDate: "asc" },
      take: 200,
    });
  }

  /** Aynı izni iki kez işlememek için: kontrolü üstlen (true → bu çağrı işler) */
  async claimAttendanceCheck(id: number): Promise<boolean> {
    const result = await prisma.userLeave.updateMany({
      where: { id, attendanceCheckedAt: null },
      data: { attendanceCheckedAt: new Date() },
    });
    return result.count === 1;
  }

  setAttendance(
    id: number,
    data: {
      attendanceStatus: string;
      attendanceDetail?: string | null;
      attendanceResolvedById?: number;
      attendanceResolvedAt?: Date;
      realizedAt?: Date | null;
    },
  ) {
    return prisma.userLeave.update({ where: { id }, data });
  }

  /** Kişinin bu aralıkla kesişen PDKS mesaileri */
  findPdksSessionsBetween(userId: number, start: Date, end: Date) {
    return prisma.pdksWorkSession.findMany({
      where: {
        userId,
        startedAt: { lt: end },
        OR: [{ endedAt: null }, { endedAt: { gt: start } }],
      },
      select: { startedAt: true, endedAt: true, isRemote: true },
      orderBy: { startedAt: "asc" },
    });
  }

  /** Kişinin bu aralıkta gönderdiği günlük raporların tarihleri */
  async findSubmittedReportDates(userId: number, from: Date, to: Date): Promise<Date[]> {
    const reports = await prisma.dailyReport.findMany({
      where: { userId, reportDate: { gte: from, lte: to }, submittedAt: { not: null } },
      select: { reportDate: true },
      orderBy: { reportDate: "asc" },
    });
    return reports.map((report) => report.reportDate);
  }

  /** Yönetici kararı bekleyen uyumsuzluklar (izinli günde PDKS kaydı) */
  findAttendanceConflicts() {
    return prisma.userLeave.findMany({
      where: { status: "APPROVED", attendanceStatus: "CONFLICT" },
      orderBy: [{ startDate: "asc" }, { id: "asc" }],
      include: leaveListInclude,
    });
  }

  async sumAnnualDays(userId: number, from: Date, to: Date): Promise<number> {
    const result = await prisma.userLeave.aggregate({
      where: {
        userId,
        status: "APPROVED",
        deductAnnual: true,
        // Kullanılan: günü geçmiş ve gün sonu kontrolünden geçmiş izinler
        realizedAt: { not: null },
        startDate: { gte: from, lte: to },
      },
      _sum: { workDays: true },
    });
    return result._sum.workDays ?? 0;
  }

  /** Bekleyen talep sayısı (menü rozeti için) */
  countPendingLeaves(memberIds: number[], finalApproval: boolean) {
    const where = this.pendingWhere(memberIds, finalApproval);
    if (!where) return Promise.resolve(0);
    return prisma.userLeave.count({ where });
  }

  private pendingWhere(
    memberIds: number[],
    finalApproval: boolean,
  ): Prisma.UserLeaveWhereInput | null {
    const or: Prisma.UserLeaveWhereInput[] = [];
    if (memberIds.length > 0) {
      or.push({ status: "PENDING", userId: { in: memberIds } });
    }
    if (finalApproval) or.push({ status: "MANAGER_APPROVED" });
    return or.length > 0 ? { OR: or } : null;
  }

  /**
   * Yöneticisi olmayanların (ekip yöneticileri, ekipsizler) izinlerini onaylar mı?
   * Yetkilendirme'deki "Yöneticisi olmayanların izinlerini onayla" yetkisi.
   */
  async isFinalLeaveApprover(userId: number): Promise<boolean> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: PERMISSION_SOURCES,
    });
    if (!user) return false;
    return (collectPermissions(user) as readonly string[]).includes("leaves:final-approve");
  }

  /** Kişinin kendisinden başka bir yöneticisi var mı? (ekip yöneticisi) */
  async hasManager(userId: number): Promise<boolean> {
    const count = await prisma.teamMember.count({
      where: { userId, team: { managerId: { not: userId } } },
    });
    return count > 0;
  }

  updateLeaveStatus(
    id: number,
    data: {
      status: LeaveStatus;
      decidedById?: number;
      decidedAt?: Date;
      decisionNote?: string | null;
      managerApprovedById?: number;
      managerApprovedAt?: Date;
    },
  ) {
    return prisma.userLeave.update({ where: { id }, data });
  }

  /** Çalışan onaylı iznini iptal etti ya da işe erken döndü */
  ownerChangeLeave(
    id: number,
    data:
      | { status: "CANCELLED"; ownerChangedAt: Date }
      | {
        endDate: Date;
        workDays: number;
        originalEndDate: Date;
        ownerChangedAt: Date;
      },
  ) {
    return prisma.userLeave.update({ where: { id }, data });
  }

  /** Yöneticinin yönettiği ekiplerdeki kişilerin id'leri */
  async findManagedMemberIds(managerId: number): Promise<number[]> {
    const members = await prisma.teamMember.findMany({
      where: { team: { managerId }, userId: { not: managerId } },
      select: { userId: true },
      distinct: ["userId"],
    });
    return members.map((member) => member.userId);
  }

  findLeave(id: number) {
    return prisma.userLeave.findUnique({ where: { id } });
  }

  createLeave(data: {
    userId: number;
    type: LeaveType | null;
    status: LeaveStatus;
    deductAnnual: boolean;
    workDays: number;
    period: LeavePeriod;
    startDate: Date;
    endDate: Date;
    startTime: string | null;
    endTime: string | null;
    note: string | null;
    isDoctorVisit?: boolean;
    excuseReason?: string | null;
    createdById: number;
    decidedById?: number;
    decidedAt?: Date;
    managerApprovedById?: number;
    managerApprovedAt?: Date;
  }) {
    return prisma.userLeave.create({ data });
  }

  async deleteLeave(id: number): Promise<void> {
    await prisma.userLeave.delete({ where: { id } });
  }
}
