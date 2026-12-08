import { prisma } from "../config/env.js";
import {
  forbidden,
  has,
  notFound,
  performanceService,
  type PerformanceActor,
} from "./performance.service.js";

/**
 * Çalışanın haftalık / aylık iş hareketleri (grafikler için).
 * Doğrudan kaynak kayıtlardan sayılır; KPI doğrulamasını beklemez:
 * - Çalışılan süre: ÇSYS (PDKS) oturumları, başladığı güne yazılır.
 *   Kapanmamış oturum şu ana kadar, tek oturum en fazla 16 saat sayılır.
 * - Günlük rapor: gönderilmiş (SUBMITTED) raporların gün sayısı
 * - Müşteri görüşmesi: satış ziyaret kayıtları
 * - Teklif: hazırlanan ve pasife alınmamış teklifler
 *
 * Kim görür: kişinin kendisi, ekip yöneticisi, tüm personeli görenler.
 * Saatler İstanbul'a göre (UTC+3, yaz saati yok).
 */

const ISTANBUL_OFFSET_MS = 3 * 60 * 60 * 1000;
const MAX_SESSION_MS = 16 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;

const MONTHS_SHORT = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

export type ActivityRange = "week" | "month";

type Bucket = {
  key: string;
  label: string;
  start: string;
  end: string;
  workedMinutes: number;
  reportDays: number;
  visits: number;
  offers: number;
};

/** UTC anını İstanbul takvim gününe çevirir (YYYY-MM-DD) */
const istanbulDay = (date: Date) =>
  new Date(date.getTime() + ISTANBUL_OFFSET_MS).toISOString().slice(0, 10);

/** İstanbul gün başlangıcının UTC karşılığı */
const istanbulStart = (day: string) =>
  new Date(new Date(`${day}T00:00:00Z`).getTime() - ISTANBUL_OFFSET_MS);

const addDays = (day: string, days: number) =>
  new Date(new Date(`${day}T00:00:00Z`).getTime() + days * DAY_MS)
    .toISOString()
    .slice(0, 10);

function buildBuckets(range: ActivityRange, today: string): Bucket[] {
  const empty = { workedMinutes: 0, reportDays: 0, visits: 0, offers: 0 };
  if (range === "week") {
    const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // Pzt = 0
    const thisMonday = addDays(today, -weekday);
    return Array.from({ length: 12 }, (_, i) => {
      const start = addDays(thisMonday, (i - 11) * 7);
      const end = addDays(start, 6);
      const [, m, d] = start.split("-").map(Number);
      return { key: start, label: `${d} ${MONTHS_SHORT[m - 1]}`, start, end, ...empty };
    });
  }
  const [year, month] = today.split("-").map(Number);
  return Array.from({ length: 6 }, (_, i) => {
    const first = new Date(Date.UTC(year, month - 1 - (5 - i), 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
    const start = first.toISOString().slice(0, 10);
    return {
      key: start.slice(0, 7),
      label: `${MONTHS_SHORT[first.getUTCMonth()]} ${String(first.getUTCFullYear()).slice(2)}`,
      start,
      end: last.toISOString().slice(0, 10),
      ...empty,
    };
  });
}

export class PerformanceActivityService {
  async activity(actor: PerformanceActor, userId: number, range: ActivityRange) {
    if (actor.id !== userId && !has(actor, "kpi:view-all")) {
      const org = await performanceService.loadOrg();
      if (!org.isManagerOf(actor.id, userId)) throw forbidden();
    }
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!user) throw notFound("Personel bulunamadı.");

    const now = new Date();
    const today = istanbulDay(now);
    const buckets = buildBuckets(range, today);
    const from = istanbulStart(buckets[0].start);
    const to = istanbulStart(addDays(buckets[buckets.length - 1].end, 1));
    const fromDay = new Date(`${buckets[0].start}T00:00:00Z`);
    const toDay = new Date(`${buckets[buckets.length - 1].end}T00:00:00Z`);

    const [sessions, reports, visits, offers] = await Promise.all([
      prisma.pdksWorkSession.findMany({
        where: { userId, startedAt: { gte: from, lt: to } },
        select: { startedAt: true, endedAt: true },
      }),
      prisma.dailyReport.findMany({
        where: {
          userId,
          status: "SUBMITTED",
          reportDate: { gte: fromDay, lte: toDay },
        },
        select: { reportDate: true },
      }),
      prisma.salesVisit.findMany({
        where: { repId: userId, date: { gte: fromDay, lte: toDay } },
        select: { date: true },
      }),
      prisma.offer.findMany({
        where: {
          createdById: userId,
          deactivatedAt: null,
          createdAt: { gte: from, lt: to },
        },
        select: { createdAt: true },
      }),
    ]);

    const bucketOf = (day: string) =>
      buckets.find((bucket) => bucket.start <= day && day <= bucket.end);

    for (const session of sessions) {
      const bucket = bucketOf(istanbulDay(session.startedAt));
      if (!bucket) continue;
      const end = session.endedAt ?? now;
      const ms = Math.min(
        Math.max(0, end.getTime() - session.startedAt.getTime()),
        MAX_SESSION_MS,
      );
      bucket.workedMinutes += Math.round(ms / 60000);
    }
    const reportDays = new Map<string, Set<string>>();
    for (const report of reports) {
      const day = report.reportDate.toISOString().slice(0, 10);
      const bucket = bucketOf(day);
      if (!bucket) continue;
      const set = reportDays.get(bucket.key) ?? new Set<string>();
      set.add(day);
      reportDays.set(bucket.key, set);
    }
    for (const bucket of buckets) {
      bucket.reportDays = reportDays.get(bucket.key)?.size ?? 0;
    }
    for (const visit of visits) {
      const bucket = bucketOf(visit.date.toISOString().slice(0, 10));
      if (bucket) bucket.visits += 1;
    }
    for (const offer of offers) {
      const bucket = bucketOf(istanbulDay(offer.createdAt));
      if (bucket) bucket.offers += 1;
    }

    const total = (pick: (bucket: Bucket) => number) =>
      buckets.reduce((sum, bucket) => sum + pick(bucket), 0);

    return {
      range,
      today,
      /** Son kova henüz bitmedi (bu hafta / bu ay) */
      currentKey: buckets[buckets.length - 1].key,
      buckets,
      totals: {
        workedMinutes: total((bucket) => bucket.workedMinutes),
        reportDays: total((bucket) => bucket.reportDays),
        visits: total((bucket) => bucket.visits),
        offers: total((bucket) => bucket.offers),
      },
    };
  }
}

export const performanceActivityService = new PerformanceActivityService();
