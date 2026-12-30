import { prisma } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";
import { AppError } from "../errors/app-error.js";

/** OSGB Akkaş'tan gelen olayların kaynağı (ExternalReportActivity.source) */
export const OSGB_SOURCE = "OSGB_AKKAS";

/** Avukatların Hukuk Takip'teki dosya işlemleri (legal-report-activity.service.ts) */
export const LEGAL_REPORT_SOURCE = "HUKUK_TAKIP";

const pendingSelect = {
  id: true,
  sourceId: true,
  companyName: true,
  note: true,
  activityType: true,
  details: true,
  activityAt: true,
  reportDate: true,
} satisfies Prisma.ExternalReportActivitySelect;

/**
 * OSGB olaylarının günlük rapora aktarımı. Teşvik notlarıyla aynı tabloyu
 * (ExternalReportActivity) kullanır ama yalnızca kendi kaynağının (source)
 * kayıtlarına dokunur; hukuki dosya hareketleri de bu sınıfı kullanır. Teşvik kodu daily-report.repository.ts içinde ayrı durur.
 */
export class OsgbReportActivityRepository {
  constructor(private readonly source: string = OSGB_SOURCE) {}

  /**
   * OSGB aksiyon raporundan çekilen hareketleri yazar. Aynı kayıt
   * (source + sourceId) ikinci kez gelirse atlanır; rapora bağlanmış
   * hareketler de bu yüzden tekrar eklenmez.
   */
  async insertMany(
    rows: Prisma.ExternalReportActivityCreateManyInput[],
  ): Promise<number> {
    if (rows.length === 0) return 0;

    const result = await prisma.externalReportActivity.createMany({
      data: rows,
      skipDuplicates: true,
    });

    return result.count;
  }

  /** Henüz günlük rapora aktarılmamış OSGB olayları ("Günlük Raporum" önizlemesi) */
  findPending(userId: number, reportDate: Date) {
    return prisma.externalReportActivity.findMany({
      where: {
        source: this.source,
        userId,
        reportDate: { lte: reportDate },
        reportId: null,
      },
      orderBy: [{ activityAt: "asc" }, { id: "asc" }],
      select: pendingSelect,
    });
  }

  /**
   * Rapor gönderilirken bekleyen OSGB olaylarını kilitleyip döner.
   * Raporu kaydeden işlemin (tx) içinde çağrılmalı: aynı olay iki rapora girmez.
   */
  async lockPendingForReport(
    tx: Prisma.TransactionClient,
    userId: number,
    reportDate: Date,
  ) {
    const locked = await tx.$queryRaw<{ id: number }[]>`
      SELECT id
      FROM "ExternalReportActivity"
      WHERE source = ${this.source}
        AND "userId" = ${userId}
        AND "reportDate" <= ${reportDate}::date
        AND "reportId" IS NULL
      ORDER BY id
      FOR UPDATE
    `;

    if (locked.length === 0) return [];

    return tx.externalReportActivity.findMany({
      where: {
        id: { in: locked.map((row) => row.id) },
        userId,
        source: this.source,
        reportId: null,
      },
      orderBy: [{ activityAt: "asc" }, { id: "asc" }],
      select: pendingSelect,
    });
  }

  /** Gönderilen rapora bağlar; bir sonraki raporda tekrar çıkmazlar. */
  async linkToReport(
    tx: Prisma.TransactionClient,
    activityIds: number[],
    userId: number,
    reportId: number,
  ): Promise<void> {
    if (activityIds.length === 0) return;

    const linked = await tx.externalReportActivity.updateMany({
      where: {
        id: { in: activityIds },
        userId,
        source: this.source,
        reportId: null,
      },
      data: { reportId },
    });

    if (linked.count !== activityIds.length) {
      throw new AppError("Otomatik kayıtların rapora aktarımı tamamlanamadı.", {
        statusCode: 409,
        code: "OSGB_ACTIVITY_CONFLICT",
      });
    }
  }
}
