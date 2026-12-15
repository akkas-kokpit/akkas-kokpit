import { prisma } from "../config/env.js";
import { collectPermissions, PERMISSION_SOURCES } from "../utils/effective-permissions.js";
import { getDayRange, getIstanbulDate, isLateCheckDay } from "./pdks.service.js";
import { monthFactor } from "./performance-period.js";

/**
 * İş hedefleri (karnedeki "KPI hedefleri" bileşeni), sistem kayıtlarından:
 *
 * - Günlük rapor (herkes; Günlük Raporum herkese açık):
 *   gönderilen rapor günü / beklenen iş günü × 100
 * - Müşteri ziyareti (yalnızca Müşteri Ziyaret Raporum izni olanlar,
 *   sales-visits:write): ziyaret / aylık hedef × 100, en fazla 100
 * - Teklif (yalnızca Teklifler izni olanlar, offers:create):
 *   teklif / aylık hedef × 100, en fazla 100
 *
 * Kişiye hangi ölçüler uygulanıyorsa onların ortalaması iş hedefleri puanıdır;
 * satış sayfalarına erişimi olmayan kişi ziyaret / teklif ile ölçülmez.
 *
 * Beklenen iş günü: hafta içi, tam gün resmi tatil değil, tam gün onaylı izin
 * değil. Dönem sürerken bugüne kadarki günler sayılır. Ziyaret ve teklif hedefi
 * aylık tanımlanır, dönemin ay sayısıyla çarpılır (3 aylık dönemde 3 katı,
 * haftalıkta yaklaşık dörtte biri) ve kişinin çalışabildiği gün sayısına
 * oranlanır (izin günleri hedeften düşer).
 */

export type WorkMetric = {
  /** Gerçekleşen */
  actual: number;
  /** Beklenen (rapor günü ya da oranlanmış hedef) */
  expected: number;
  /** 0-100 */
  score: number;
};

export type WorkScore = {
  /** Uygulanan ölçülerin ortalaması; hiçbiri ölçülemiyorsa null */
  score: number | null;
  reports: WorkMetric | null;
  visits: WorkMetric | null;
  offers: WorkMetric | null;
};

const DAY_MS = 86_400_000;

function workdays(from: string, to: string): string[] {
  const days: string[] = [];
  for (
    let ms = Date.parse(`${from}T12:00:00Z`);
    ms <= Date.parse(`${to}T12:00:00Z`);
    ms += DAY_MS
  ) {
    const date = new Date(ms).toISOString().slice(0, 10);
    if (isLateCheckDay(date)) days.push(date);
  }
  return days;
}

const metric = (actual: number, expected: number): WorkMetric | null =>
  expected > 0
    ? {
        actual,
        expected: Math.round(expected * 10) / 10,
        score: Math.round(Math.min(100, (actual / expected) * 100) * 10) / 10,
      }
    : null;

export async function workScoresFor(
  period: { startDate: Date; endDate: Date },
  userIds: number[],
  targets: { visitTargetMonthly: number; offerTargetMonthly: number },
): Promise<Map<number, WorkScore>> {
  const result = new Map<number, WorkScore>();
  if (!userIds.length) return result;

  const today = getIstanbulDate(new Date());
  const first = period.startDate.toISOString().slice(0, 10);
  const periodLast = period.endDate.toISOString().slice(0, 10);
  const last = periodLast < today ? periodLast : today;
  if (last < first) return result;

  const factor = monthFactor(period);
  const allDays = workdays(first, periodLast);
  const days = workdays(first, last);
  if (!days.length || !allDays.length) return result;

  const [users, leaves, reports, visits, offers] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, ...PERMISSION_SOURCES },
    }),
    prisma.userLeave.findMany({
      where: {
        userId: { in: userIds },
        status: "APPROVED",
        period: "FULL_DAY",
        startDate: { lte: new Date(`${last}T00:00:00Z`) },
        endDate: { gte: new Date(`${first}T00:00:00Z`) },
      },
      select: { userId: true, startDate: true, endDate: true },
    }),
    prisma.dailyReport.findMany({
      where: {
        userId: { in: userIds },
        status: "SUBMITTED",
        reportDate: {
          gte: new Date(`${first}T00:00:00Z`),
          lte: new Date(`${last}T00:00:00Z`),
        },
      },
      select: { userId: true, reportDate: true },
    }),
    prisma.salesVisit.groupBy({
      by: ["repId"],
      where: {
        repId: { in: userIds },
        date: {
          gte: new Date(`${first}T00:00:00Z`),
          lte: new Date(`${last}T00:00:00Z`),
        },
      },
      _count: { _all: true },
    }),
    prisma.offer.groupBy({
      by: ["createdById"],
      where: {
        createdById: { in: userIds },
        deactivatedAt: null,
        createdAt: { gte: getDayRange(first).start, lt: getDayRange(last).end },
      },
      _count: { _all: true },
    }),
  ]);

  const visitCount = new Map(visits.map((row) => [row.repId, row._count._all]));
  const offerCount = new Map(offers.map((row) => [row.createdById, row._count._all]));

  for (const user of users) {
    const permissions = collectPermissions(user) as string[];
    const onLeave = (date: string) => {
      const day = new Date(`${date}T00:00:00Z`);
      return leaves.some(
        (leave) => leave.userId === user.id && leave.startDate <= day && leave.endDate >= day,
      );
    };
    const expectedDays = days.filter((date) => !onLeave(date));
    const expectedSet = new Set(expectedDays);
    const reportDays = new Set(
      reports
        .filter((report) => report.userId === user.id)
        .map((report) => report.reportDate.toISOString().slice(0, 10))
        .filter((date) => expectedSet.has(date)),
    );

    // Hedef: aylık hedef × dönemin ay sayısı (3 aylık = 3, haftalık ≈ 0,23),
    // sonra çalışabildiği gün / dönemin tüm iş günleri oranında
    const share = (expectedDays.length / allDays.length) * factor;
    const reportsMetric = metric(reportDays.size, expectedDays.length);
    const visitsMetric = permissions.includes("sales-visits:write")
      ? metric(visitCount.get(user.id) ?? 0, targets.visitTargetMonthly * share)
      : null;
    const offersMetric = permissions.includes("offers:create")
      ? metric(offerCount.get(user.id) ?? 0, targets.offerTargetMonthly * share)
      : null;

    const applied = [reportsMetric, visitsMetric, offersMetric].filter(
      (item): item is WorkMetric => item !== null,
    );
    result.set(user.id, {
      score: applied.length
        ? Math.round((applied.reduce((sum, item) => sum + item.score, 0) / applied.length) * 10) / 10
        : null,
      reports: reportsMetric,
      visits: visitsMetric,
      offers: offersMetric,
    });
  }
  return result;
}
