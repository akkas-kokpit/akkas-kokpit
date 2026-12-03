import { prisma } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";
import { AppError } from "../errors/app-error.js";

/** OSGB Akkaş'tan gelen olayların kaynağı (ExternalReportActivity.source) */
export const OSGB_SOURCE = "OSGB_AKKAS";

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
 * (ExternalReportActivity) kullanır ama yalnızca OSGB_AKKAS kayıtlarına
 * dokunur; Teşvik kodu daily-report.repository.ts içinde ayrı durur.
 */
export class OsgbReportActivityRepository {
  /** Henüz günlük rapora aktarılmamış OSGB olayları ("Günlük Raporum" önizlemesi) */
  findPending(userId: number, reportDate: Date) {
    return prisma.externalReportActivity.findMany({
      where: {
        source: OSGB_SOURCE,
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
      WHERE source = ${OSGB_SOURCE}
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
        source: OSGB_SOURCE,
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
        source: OSGB_SOURCE,
        reportId: null,
      },
      data: { reportId },
    });

    if (linked.count !== activityIds.length) {
      throw new AppError("OSGB hareketlerinin rapora aktarımı tamamlanamadı.", {
        statusCode: 409,
        code: "OSGB_ACTIVITY_CONFLICT",
      });
    }
  }
}
