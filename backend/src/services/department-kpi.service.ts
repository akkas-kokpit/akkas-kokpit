import { prisma } from "../config/env.js";
import {
  DEPARTMENT_KPI_TEMPLATES,
  defaultScaleTarget,
  type KpiTemplateItem,
} from "../constants/department-kpi-templates.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { getDayRange, getIstanbulDate } from "./pdks.service.js";
import {
  fail,
  forbidden,
  has,
  notFound,
  performanceService,
  round1,
  type OrgChart,
  type PerformanceActor,
} from "./performance.service.js";
import { taskStatsFor, type TaskStats } from "./performance-auto.service.js";
import { scaleMonthly } from "./performance-period.js";
import { workScoresFor } from "./performance-work.service.js";

/**
 * Departman KPI'ları (KPI önerisinin 2. katmanı).
 *
 * - Her ekibin 5-7 KPI'sı olur; şablondan kopyalanır ya da elle eklenir.
 * - Her KPI'nın aylık hedefi vardır (dönem için değiştirilebilir).
 * - Gerçekleşen: otomatik kaynaklılarda ekip üyeleri + yöneticinin sistem
 *   kayıtlarından hesaplanır, diğerlerini ekip yöneticisi girer.
 * - Gerçekleşme: yüksek iyi ise gerçekleşen / hedef, düşük iyi ise
 *   hedef / gerçekleşen; en fazla 100. Departman puanı ağırlıklı ortalamadır
 *   (gerçekleşeni girilmemiş KPI hesaba katılmaz).
 *
 * Görme: tüm personeli gören herkesi, ekip yöneticisi kendi ekibini (girer),
 * ekip üyeleri kendi ekibini (yalnızca görür). Tanımlama: kpi:manage.
 */

type Source = KpiTemplateItem["source"];
type Direction = KpiTemplateItem["direction"];

export type KpiInput = {
  name: string;
  description?: string | null;
  unit: string;
  direction: Direction;
  source: Source;
  target: number;
  weight: number;
  /** Hedef dönemin uzunluğuyla çarpılsın mı; verilmezse birime göre */
  scaleTarget?: boolean;
  isActive?: boolean;
};

const num = (value: unknown) => (value === null || value === undefined ? null : Number(value));

/** Gerçekleşme yüzdesi (0-100) */
export function achievementOf(direction: Direction, target: number, actual: number | null) {
  if (actual === null || target <= 0) return null;
  const ratio =
    direction === "HIGHER_IS_BETTER" ? actual / target : actual <= 0 ? 1 : target / actual;
  return round1(Math.max(0, Math.min(1, ratio)) * 100);
}

/**
 * Otomatik kaynaklı KPI'ların grup bazında gerçekleşenleri. Grup bir ekip
 * (yönetici + üyeler) ya da tek kişi (kişisel KPI) olabilir.
 */
export async function autoActuals(
  period: { startDate: Date; endDate: Date },
  groups: { id: number; memberIds: number[] }[],
  sources: Set<Source>,
) {
  const result = new Map<number, Partial<Record<Source, number | null>>>();
  if (!groups.length || !sources.size) return result;

  const today = getIstanbulDate(new Date());
  const first = period.startDate.toISOString().slice(0, 10);
  const periodLast = period.endDate.toISOString().slice(0, 10);
  const last = periodLast < today ? periodLast : today;
  if (last < first) return result;

  const allIds = [...new Set(groups.flatMap((group) => group.memberIds))];
  const needsTasks = sources.has("TASK_DONE_COUNT") || sources.has("TASK_ON_TIME_RATE");

  const [offers, visits, settings, tasks] = await Promise.all([
    sources.has("OFFER_COUNT") || sources.has("OFFER_CONVERSION")
      ? prisma.offer.findMany({
          where: {
            createdById: { in: allIds },
            deactivatedAt: null,
            createdAt: { gte: getDayRange(first).start, lt: getDayRange(last).end },
          },
          select: { createdById: true, status: true },
        })
      : Promise.resolve([]),
    sources.has("VISIT_COUNT")
      ? prisma.salesVisit.findMany({
          where: {
            repId: { in: allIds },
            date: {
              gte: new Date(`${first}T00:00:00Z`),
              lte: new Date(`${last}T00:00:00Z`),
            },
          },
          select: { repId: true },
        })
      : Promise.resolve([]),
    performanceService.getSettings(),
    needsTasks ? taskStatsFor(period, allIds) : Promise.resolve(new Map<number, TaskStats>()),
  ]);
  const work = sources.has("REPORT_RATE")
    ? await workScoresFor(period, allIds, settings)
    : new Map();

  for (const group of groups) {
    const ids = new Set(group.memberIds);
    const groupOffers = offers.filter((offer) => ids.has(offer.createdById));
    const reportScores = [...ids]
      .map((id) => work.get(id)?.reports?.score)
      .filter((value): value is number => typeof value === "number");
    const groupTasks = [...ids].map((id) => tasks.get(id)).filter((item) => !!item);
    const due = groupTasks.reduce((sum, item) => sum + item.due, 0);
    const onTime = groupTasks.reduce((sum, item) => sum + item.onTime, 0);
    result.set(group.id, {
      OFFER_COUNT: groupOffers.length,
      OFFER_CONVERSION: groupOffers.length
        ? round1(
            (groupOffers.filter((offer) => offer.status === "CONTRACTED").length /
              groupOffers.length) *
              100,
          )
        : null,
      VISIT_COUNT: visits.filter((visit) => ids.has(visit.repId)).length,
      REPORT_RATE: reportScores.length
        ? round1(reportScores.reduce((a, b) => a + b, 0) / reportScores.length)
        : null,
      TASK_DONE_COUNT: groupTasks.reduce((sum, item) => sum + item.delivered, 0),
      TASK_ON_TIME_RATE: due ? round1((onTime / due) * 100) : null,
    });
  }
  return result;
}

export class DepartmentKpiService {
  templates() {
    return DEPARTMENT_KPI_TEMPLATES;
  }

  private canEdit(actor: PerformanceActor, org: OrgChart, teamId: number) {
    return has(actor, "kpi:manage") || org.managedTeamIds(actor.id).has(teamId);
  }

  /** Ekiplerin KPI tabloları ve departman puanları */
  private async build(periodId: number, teamIds: number[], org: OrgChart) {
    const period = await performanceService.findPeriod(periodId);
    const teams = org.teams.filter((team) => teamIds.includes(team.id));
    const kpis = await prisma.departmentKpi.findMany({
      where: { teamId: { in: teams.map((team) => team.id) }, isActive: true },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      include: {
        results: {
          where: { periodId },
          include: { enteredBy: { select: { firstName: true, lastName: true } } },
        },
      },
    });
    const sources = new Set(
      kpis.filter((kpi) => kpi.source !== "MANUAL").map((kpi) => kpi.source as Source),
    );
    const auto = await autoActuals(
      period,
      teams.map((team) => ({ id: team.id, memberIds: [...new Set([team.managerId, ...team.memberIds])] })),
      sources,
    );

    return {
      period,
      teams: teams.map((team) => {
        const rows = kpis
          .filter((kpi) => kpi.teamId === team.id)
          .map((kpi) => {
            const result = kpi.results[0];
            // Dönem için girilmiş hedef yoksa aylık hedef, gerekirse dönemin ay sayısıyla çarpılır
            const defaultTarget = kpi.scaleTarget
              ? scaleMonthly(Number(kpi.target), period)
              : Number(kpi.target);
            const target = num(result?.target) ?? defaultTarget;
            const isAuto = kpi.source !== "MANUAL";
            const actual = isAuto
              ? (auto.get(team.id)?.[kpi.source as Source] ?? null)
              : num(result?.actual);
            const achievement = achievementOf(kpi.direction, target, actual);
            return {
              id: kpi.id,
              name: kpi.name,
              description: kpi.description,
              unit: kpi.unit,
              direction: kpi.direction,
              source: kpi.source,
              auto: isAuto,
              weight: kpi.weight,
              monthlyTarget: Number(kpi.target),
              scaleTarget: kpi.scaleTarget,
              defaultTarget,
              target,
              actual,
              achievement,
              note: result?.note ?? null,
              enteredBy: result?.enteredBy
                ? `${result.enteredBy.firstName} ${result.enteredBy.lastName}`
                : null,
              updatedAt: result?.updatedAt ?? null,
            };
          });
        const scored = rows.filter((row) => row.achievement !== null && row.weight > 0);
        const totalWeight = scored.reduce((sum, row) => sum + row.weight, 0);
        return {
          teamId: team.id,
          name: team.name,
          managerId: team.managerId,
          weightTotal: rows.reduce((sum, row) => sum + row.weight, 0),
          score: totalWeight
            ? round1(
                scored.reduce((sum, row) => sum + row.achievement! * row.weight, 0) /
                  totalWeight,
              )
            : null,
          measured: scored.length,
          kpis: rows,
        };
      }),
    };
  }

  async overview(actor: PerformanceActor, periodId: number) {
    const org = await performanceService.loadOrg();
    const viewAll = has(actor, "kpi:view-all") || has(actor, "kpi:manage");
    const managed = org.managedTeamIds(actor.id);
    const own = org.teamIdsOf(actor.id);
    const teamIds = org.teams
      .filter((team) => viewAll || managed.has(team.id) || own.has(team.id))
      .map((team) => team.id);
    const { period, teams } = await this.build(periodId, teamIds, org);
    return {
      period: performanceService.serializePeriod(period),
      canDefine: has(actor, "kpi:manage"),
      templates: has(actor, "kpi:manage") ? DEPARTMENT_KPI_TEMPLATES : [],
      teams: teams
        .map((team) => ({
          ...team,
          isMine: own.has(team.teamId),
          canEdit: period.status !== "LOCKED" && this.canEdit(actor, org, team.teamId),
        }))
        .sort((a, b) => Number(b.isMine) - Number(a.isMine) || a.name.localeCompare(b.name, "tr")),
    };
  }

  /** Departman puanları (yönetici KPI önerisi ve karne için) */
  async scores(periodId: number, teamIds: number[]) {
    if (!teamIds.length) return new Map<number, number | null>();
    const org = await performanceService.loadOrg();
    const { teams } = await this.build(periodId, teamIds, org);
    return new Map(teams.map((team) => [team.teamId, team.score]));
  }

  async applyTemplate(teamId: number, key: string) {
    const template = DEPARTMENT_KPI_TEMPLATES.find((item) => item.key === key);
    if (!template) throw notFound("Şablon bulunamadı.");
    const team = await prisma.team.findUnique({ where: { id: teamId }, select: { id: true } });
    if (!team) throw notFound("Departman bulunamadı.");
    await prisma.$transaction([
      // Eski KPI'lar silinmez, pasife alınır (geçmiş dönem sonuçları kalır)
      prisma.departmentKpi.updateMany({ where: { teamId, isActive: true }, data: { isActive: false } }),
      prisma.departmentKpi.createMany({
        data: template.items.map((item, index) => ({
          teamId,
          name: item.name,
          description: item.description,
          unit: item.unit,
          direction: item.direction,
          source: item.source,
          target: item.target,
          weight: item.weight,
          scaleTarget: item.scaleTarget ?? defaultScaleTarget(item.unit),
          sortOrder: (index + 1) * 10,
        })),
      }),
    ]);
  }

  async createKpi(teamId: number, input: KpiInput) {
    const team = await prisma.team.findUnique({ where: { id: teamId }, select: { id: true } });
    if (!team) throw notFound("Departman bulunamadı.");
    const last = await prisma.departmentKpi.aggregate({
      where: { teamId },
      _max: { sortOrder: true },
    });
    return prisma.departmentKpi.create({
      data: {
        teamId,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        unit: input.unit.trim(),
        direction: input.direction,
        source: input.source,
        target: input.target,
        weight: input.weight,
        scaleTarget: input.scaleTarget ?? defaultScaleTarget(input.unit),
        sortOrder: (last._max.sortOrder ?? 0) + 10,
      },
    });
  }

  async updateKpi(kpiId: number, input: Partial<KpiInput>) {
    const kpi = await prisma.departmentKpi.findUnique({ where: { id: kpiId } });
    if (!kpi) throw notFound("KPI bulunamadı.");
    return prisma.departmentKpi.update({
      where: { id: kpiId },
      data: {
        ...input,
        name: input.name?.trim(),
        unit: input.unit?.trim(),
        description:
          input.description === undefined ? undefined : input.description?.trim() || null,
      },
    });
  }

  /** Dönem hedefi / gerçekleşen / not (ekip yöneticisi ya da kpi:manage) */
  async saveResult(
    actor: PerformanceActor,
    kpiId: number,
    periodId: number,
    input: { actual?: number | null; target?: number | null; note?: string | null },
  ) {
    const kpi = await prisma.departmentKpi.findUnique({
      where: { id: kpiId },
      select: { id: true, teamId: true, source: true },
    });
    if (!kpi) throw notFound("KPI bulunamadı.");
    const period = await performanceService.findPeriod(periodId);
    if (period.status === "LOCKED") {
      throw fail(HTTP_STATUS.CONFLICT, "PERFORMANCE_PERIOD_LOCKED", "Kilitli dönem değiştirilemez.");
    }
    const org = await performanceService.loadOrg();
    if (!this.canEdit(actor, org, kpi.teamId)) {
      throw forbidden("Bu departmanın KPI'larını ekip yöneticisi ya da İK girer.");
    }
    const data = {
      ...(input.actual !== undefined && kpi.source === "MANUAL" ? { actual: input.actual } : {}),
      ...(input.target !== undefined ? { target: input.target } : {}),
      ...(input.note !== undefined ? { note: input.note?.trim() || null } : {}),
      enteredById: actor.id,
    };
    await prisma.departmentKpiResult.upsert({
      where: { kpiId_periodId: { kpiId, periodId } },
      update: data,
      create: { kpiId, periodId, ...data },
    });
  }
}

export const departmentKpiService = new DepartmentKpiService();
