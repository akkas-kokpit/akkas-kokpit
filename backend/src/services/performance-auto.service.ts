import { prisma } from "../config/env.js";
import { getDayRange, getIstanbulDate } from "./pdks.service.js";
import type { WorkScore } from "./performance-work.service.js";

/**
 * Kriterlerin (ortak KPI'lar ve yönetici KPI'ları) sistemden puanlanması.
 *
 * Her kriter bir otomatik kaynağa bağlanabilir (PerformanceCompetency.systemHint).
 * Kaynak bir 0-100 puan ve kısa bir açıklama verir. Veri yoksa (ör. kişiye hiç
 * talep atanmamışsa) puan boştur; o kriteri yönetici puanlar.
 *
 * Talepler (Talepler modülü, kişiye atanan):
 * - Tamamlama: termini dönemde olan taleplerden sonuçlandırılanlar / tümü
 * - Zamanında: termini dönemde olan taleplerden termininde kapatılanlar / tümü
 * - Kalite: dönemde çözülen taleplerden yeniden açılmayanların oranı
 * Geri çekilen talepler sayılmaz. Dönem sürerken bugüne kadarki terminler sayılır.
 */

export type AutoSourceScope = "EMPLOYEE" | "LEADER";

export const AUTO_SOURCES: Record<string, { label: string; scope: AutoSourceScope }> = {
  TASK_COMPLETION: { label: "Talepler: tamamlama oranı", scope: "EMPLOYEE" },
  TASK_ON_TIME: { label: "Talepler: termininde kapatma oranı", scope: "EMPLOYEE" },
  TASK_QUALITY: { label: "Talepler: yeniden açılmayan iş oranı", scope: "EMPLOYEE" },
  WORK_TARGETS: { label: "İş hedefleri (rapor, ziyaret, teklif)", scope: "EMPLOYEE" },
  REPORT_RATE: { label: "Günlük rapor gönderme oranı", scope: "EMPLOYEE" },
  PUNCTUALITY: { label: "Dakiklik (geç kalma)", scope: "EMPLOYEE" },
  PEER_RATING: { label: "Departmanlar arası puan", scope: "EMPLOYEE" },
  DEVELOPMENT_GOAL: { label: "Kişisel gelişim hedefi puanı", scope: "EMPLOYEE" },
  PERSONAL_KPI: { label: "Kişisel KPI puanı", scope: "EMPLOYEE" },
  DEPARTMENT_KPI: { label: "Departman KPI puanı", scope: "LEADER" },
  TEAM_WORK: { label: "Ekibin iş hedefleri ortalaması", scope: "LEADER" },
  TEAM_TASK_ON_TIME: { label: "Ekibin talepleri termininde kapatma oranı", scope: "LEADER" },
  TEAM_DEVELOPMENT: { label: "Ekibin gelişim hedefi puanı ortalaması", scope: "LEADER" },
  DEPARTMENT_RATING: { label: "Diğer departmanların verdiği puan", scope: "LEADER" },
};

export const isAutoSource = (value: string | null | undefined): value is string =>
  !!value && value in AUTO_SOURCES;

export type AutoValue = { value: number | null; label: string };
export type AutoValues = Record<string, AutoValue>;

const round1 = (value: number) => Math.round(value * 10) / 10;
const pct = (part: number, total: number) => (total ? round1((part / total) * 100) : null);
const avg = (values: (number | null | undefined)[]) => {
  const list = values.filter((value): value is number => typeof value === "number");
  return list.length ? round1(list.reduce((a, b) => a + b, 0) / list.length) : null;
};

export type TaskStats = {
  /** Termini dönemde olan talep sayısı */
  due: number;
  /** Bunlardan sonuçlandırılan */
  closed: number;
  /** Bunlardan termininde kapatılan */
  onTime: number;
  /** Dönemde çözülen (Çözüldü'ye geçen) */
  delivered: number;
  /** Dönemde Çözüldü'den yeniden açılan */
  reopened: number;
};

const emptyStats = (): TaskStats => ({ due: 0, closed: 0, onTime: 0, delivered: 0, reopened: 0 });

/** Kişilere atanan taleplerin dönem istatistikleri */
export async function taskStatsFor(
  period: { startDate: Date; endDate: Date },
  userIds: number[],
): Promise<Map<number, TaskStats>> {
  const result = new Map<number, TaskStats>(userIds.map((id) => [id, emptyStats()]));
  if (!userIds.length) return result;
  const today = getIstanbulDate(new Date());
  const first = period.startDate.toISOString().slice(0, 10);
  const periodLast = period.endDate.toISOString().slice(0, 10);
  const last = periodLast < today ? periodLast : today;
  if (last < first) return result;
  const from = getDayRange(first).start;
  const to = getDayRange(last).end;

  const [due, events] = await Promise.all([
    prisma.request.findMany({
      where: {
        assigneeId: { in: userIds },
        status: { not: "CANCELLED" },
        dueAt: { gte: from, lt: to },
      },
      select: { assigneeId: true, status: true, dueAt: true, closedAt: true },
    }),
    prisma.requestEvent.findMany({
      where: {
        type: "STATUS_CHANGED",
        createdAt: { gte: from, lt: to },
        OR: [{ toValue: "DONE" }, { fromValue: "DONE" }],
        request: { assigneeId: { in: userIds } },
      },
      select: { fromValue: true, toValue: true, request: { select: { assigneeId: true } } },
    }),
  ]);

  for (const request of due) {
    const stats = result.get(request.assigneeId!);
    if (!stats) continue;
    stats.due += 1;
    const isClosed = request.status === "DONE" || request.status === "REJECTED";
    if (isClosed && request.closedAt) {
      stats.closed += 1;
      if (request.closedAt <= request.dueAt) stats.onTime += 1;
    }
  }
  for (const event of events) {
    const stats = result.get(event.request.assigneeId!);
    if (!stats) continue;
    if (event.toValue === "DONE") stats.delivered += 1;
    if (event.fromValue === "DONE") stats.reopened += 1;
  }
  return result;
}

const sumStats = (list: (TaskStats | undefined)[]) =>
  list.reduce<TaskStats>((sum, item) => {
    if (!item) return sum;
    sum.due += item.due;
    sum.closed += item.closed;
    sum.onTime += item.onTime;
    sum.delivered += item.delivered;
    sum.reopened += item.reopened;
    return sum;
  }, emptyStats());

function taskValues(stats: TaskStats) {
  return {
    TASK_COMPLETION: {
      value: pct(stats.closed, stats.due),
      label: stats.due
        ? `${stats.closed}/${stats.due} talep sonuçlandırıldı`
        : "Termini bu dönemde olan talep yok",
    },
    TASK_ON_TIME: {
      value: pct(stats.onTime, stats.due),
      label: stats.due
        ? `${stats.onTime}/${stats.due} talep termininde kapatıldı`
        : "Termini bu dönemde olan talep yok",
    },
    TASK_QUALITY: {
      value: stats.delivered
        ? round1(Math.max(0, 1 - stats.reopened / stats.delivered) * 100)
        : null,
      label: stats.delivered
        ? `${stats.delivered} çözülen talepten ${stats.reopened} tanesi yeniden açıldı`
        : "Bu dönemde çözülen talep yok",
    },
  } satisfies AutoValues;
}

export type AutoContext = {
  period: { id: number; startDate: Date; endDate: Date };
  peerMinCount: number;
  /** Kişi ve (yöneticiler için) ekip üyelerinin iş hedefleri */
  work: Map<number, WorkScore>;
  punctuality: Map<number, { score: number | null; lateDays: number } | undefined>;
  /** Gizlilik eşiğini geçmiş departmanlar arası puan (0-100) */
  peer: Map<number, number | null>;
  /** Kişisel KPI puanı (0-100) */
  personalKpi: Map<number, number | null>;
  /** Yöneticiler: yönettiği ekip üyeleri ve ekipler */
  leaders: Map<number, { teamIds: number[]; memberIds: number[] }>;
};

/**
 * Kişilerin tüm otomatik kaynak puanları. Yöneticiler için ekip kaynakları da
 * hesaplanır. Ekip üyelerinin iş hedefleri context.work içinde olmalıdır.
 */
export async function autoValuesFor(
  userIds: number[],
  context: AutoContext,
): Promise<Map<number, AutoValues>> {
  const result = new Map<number, AutoValues>();
  if (!userIds.length) return result;
  const { period } = context;

  const leaderIds = userIds.filter((id) => context.leaders.has(id));
  const memberIds = [
    ...new Set(leaderIds.flatMap((id) => context.leaders.get(id)!.memberIds)),
  ];
  const teamIds = [...new Set(leaderIds.flatMap((id) => context.leaders.get(id)!.teamIds))];
  const statIds = [...new Set([...userIds, ...memberIds])];

  const [tasks, goals, departmentScores, ratings] = await Promise.all([
    taskStatsFor(period, statIds),
    prisma.developmentGoal.findMany({
      where: { periodId: period.id, userId: { in: statIds }, score: { not: null } },
      select: { userId: true, score: true },
    }),
    teamIds.length
      ? import("./department-kpi.service.js").then(({ departmentKpiService }) =>
          departmentKpiService.scores(period.id, teamIds),
        )
      : Promise.resolve(new Map<number, number | null>()),
    teamIds.length
      ? prisma.departmentRating.findMany({
          where: { periodId: period.id, status: "SUBMITTED", teamId: { in: teamIds } },
          select: { teamId: true, averageScore: true },
        })
      : Promise.resolve([]),
  ]);

  const goalScore = (ids: number[]) =>
    avg(goals.filter((goal) => ids.includes(goal.userId)).map((goal) => goal.score));

  for (const id of userIds) {
    const work = context.work.get(id);
    const late = context.punctuality.get(id);
    const peer = context.peer.get(id) ?? null;
    const ownGoal = goalScore([id]);
    const personal = context.personalKpi.get(id) ?? null;
    const values: AutoValues = {
      ...taskValues(tasks.get(id) ?? emptyStats()),
      WORK_TARGETS: {
        value: work?.score ?? null,
        label: work ? "Rapor, ziyaret ve teklif hedeflerinin ortalaması" : "İş hedefi verisi yok",
      },
      REPORT_RATE: {
        value: work?.reports?.score ?? null,
        label: work?.reports
          ? `${work.reports.actual}/${work.reports.expected} iş gününde rapor gönderildi`
          : "Beklenen rapor günü yok",
      },
      PUNCTUALITY: {
        value: late?.score ?? null,
        label: late ? `${late.lateDays} gün geç kalındı` : "ÇSYS girişi yok",
      },
      PEER_RATING: {
        value: peer,
        label: peer === null ? "Departmanlar arası yeterli puan yok" : "Diğer departmanların ortalaması",
      },
      DEVELOPMENT_GOAL: {
        value: ownGoal,
        label: ownGoal === null ? "Puanlanmış gelişim hedefi yok" : "Gelişim hedeflerinin puanı",
      },
      PERSONAL_KPI: {
        value: personal,
        label: personal === null ? "Kişisel KPI tanımlı değil" : "Kişisel KPI'ların gerçekleşmesi",
      },
    };

    const leader = context.leaders.get(id);
    if (leader) {
      const members = leader.memberIds;
      const teamTasks = sumStats(members.map((member) => tasks.get(member)));
      const teamRatings = ratings.filter(
        (rating) => rating.teamId !== null && leader.teamIds.includes(rating.teamId),
      );
      const enoughRatings = teamRatings.length >= context.peerMinCount;
      const teamGoal = goalScore(members);
      values.DEPARTMENT_KPI = {
        value: avg(leader.teamIds.map((teamId) => departmentScores.get(teamId))),
        label: "Departman KPI puanı",
      };
      values.TEAM_WORK = {
        value: avg(members.map((member) => context.work.get(member)?.score)),
        label: "Ekibin iş hedefleri ortalaması",
      };
      values.TEAM_TASK_ON_TIME = {
        value: pct(teamTasks.onTime, teamTasks.due),
        label: teamTasks.due
          ? `Ekip: ${teamTasks.onTime}/${teamTasks.due} talep termininde kapatıldı`
          : "Ekibin termini bu dönemde olan talebi yok",
      };
      values.TEAM_DEVELOPMENT = {
        value: teamGoal,
        label: teamGoal === null ? "Ekipte puanlanmış gelişim hedefi yok" : "Ekibin gelişim hedefi puanı",
      };
      values.DEPARTMENT_RATING = {
        value: enoughRatings
          ? avg(teamRatings.map((rating) => Number(rating.averageScore) * 20))
          : null,
        label: enoughRatings
          ? "Diğer departmanların verdiği puan"
          : `Diğer departmanlardan yeterli puan yok (${teamRatings.length})`,
      };
    }
    result.set(id, values);
  }
  return result;
}
