import { prisma } from "../config/env.js";
import { defaultScaleTarget } from "../constants/department-kpi-templates.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { achievementOf, autoActuals, type KpiInput } from "./department-kpi.service.js";
import { scaleMonthly } from "./performance-period.js";
import {
  cleanText,
  fail,
  forbidden,
  has,
  notFound,
  performanceService,
  round1,
  type OrgChart,
  type PerformanceActor,
} from "./performance.service.js";

/**
 * Kişisel KPI'lar: kişiye özel hedefler. Ekip yöneticisi (ya da kpi:manage)
 * tanımlar veya kişinin departman KPI'larından kopyalar. Otomatik kaynaklılar
 * (teklif, ziyaret, rapor, talepler) kişinin kendi kayıtlarından hesaplanır;
 * elle olanların gerçekleşenini yönetici girer.
 *
 * Kişisel KPI puanı = gerçekleşme oranlarının ağırlıklı ortalaması. Kişinin
 * aktif KPI'sı varsa karnedeki "İş hedefleri" bileşeni bu puandır.
 */

type Period = { id: number; startDate: Date; endDate: Date; status: string };

const num = (value: unknown) => (value === null || value === undefined ? null : Number(value));

export type PersonalKpiScore = { score: number | null; measured: number; total: number };

export class PersonalKpiService {
  private canView(actor: PerformanceActor, org: OrgChart, userId: number) {
    return (
      actor.id === userId ||
      has(actor, "kpi:view-all") ||
      has(actor, "kpi:manage") ||
      org.isManagerOf(actor.id, userId)
    );
  }

  private canEdit(actor: PerformanceActor, org: OrgChart, userId: number) {
    return has(actor, "kpi:manage") || org.isManagerOf(actor.id, userId);
  }

  /** Kişilerin dönem KPI satırları (gerçekleşen ve gerçekleşme hesaplanmış) */
  private async rows(period: Period, userIds: number[]) {
    const kpis = await prisma.personalKpi.findMany({
      where: { userId: { in: userIds }, isActive: true },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      include: {
        results: {
          where: { periodId: period.id },
          include: { enteredBy: { select: { firstName: true, lastName: true } } },
        },
      },
    });
    const sources = new Set(kpis.filter((kpi) => kpi.source !== "MANUAL").map((kpi) => kpi.source));
    const owners = [...new Set(kpis.filter((kpi) => kpi.source !== "MANUAL").map((kpi) => kpi.userId))];
    const auto = await autoActuals(
      period,
      owners.map((id) => ({ id, memberIds: [id] })),
      sources as Parameters<typeof autoActuals>[2],
    );

    return kpis.map((kpi) => {
      const result = kpi.results[0];
      const defaultTarget = kpi.scaleTarget
        ? scaleMonthly(Number(kpi.target), period)
        : Number(kpi.target);
      const target = num(result?.target) ?? defaultTarget;
      const isAuto = kpi.source !== "MANUAL";
      const actual = isAuto
        ? (auto.get(kpi.userId)?.[kpi.source] ?? null)
        : num(result?.actual);
      return {
        id: kpi.id,
        userId: kpi.userId,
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
        achievement: achievementOf(kpi.direction, target, actual),
        note: result?.note ?? null,
        enteredBy: result?.enteredBy
          ? `${result.enteredBy.firstName} ${result.enteredBy.lastName}`
          : null,
        updatedAt: result?.updatedAt ?? null,
      };
    });
  }

  private scoreOf(rows: Awaited<ReturnType<PersonalKpiService["rows"]>>): PersonalKpiScore {
    const scored = rows.filter((row) => row.achievement !== null && row.weight > 0);
    const totalWeight = scored.reduce((sum, row) => sum + row.weight, 0);
    return {
      score: totalWeight
        ? round1(scored.reduce((sum, row) => sum + row.achievement! * row.weight, 0) / totalWeight)
        : null,
      measured: scored.length,
      total: rows.length,
    };
  }

  /** Karne için: aktif kişisel KPI'sı olanların puanı (olmayanlar listede yok) */
  async scores(period: Period, userIds: number[]): Promise<Map<number, PersonalKpiScore>> {
    const result = new Map<number, PersonalKpiScore>();
    if (!userIds.length) return result;
    const rows = await this.rows(period, userIds);
    for (const id of new Set(rows.map((row) => row.userId))) {
      result.set(id, this.scoreOf(rows.filter((row) => row.userId === id)));
    }
    return result;
  }

  async list(actor: PerformanceActor, periodId: number, userId: number) {
    const org = await performanceService.loadOrg();
    if (!this.canView(actor, org, userId)) throw forbidden();
    const period = await performanceService.findPeriod(periodId);
    const rows = await this.rows(period, [userId]);
    const canEdit = period.status !== "LOCKED" && this.canEdit(actor, org, userId);
    const teams = this.teamsOf(org, userId);
    return {
      period: performanceService.serializePeriod(period),
      userId,
      canEdit,
      ...this.scoreOf(rows),
      weightTotal: rows.reduce((sum, row) => sum + row.weight, 0),
      departments: canEdit ? teams.map((team) => ({ id: team.id, name: team.name })) : [],
      kpis: rows,
    };
  }

  /** Kişinin üyesi olduğu ekipler; hiçbirine üye değilse yönettikleri */
  private teamsOf(org: OrgChart, userId: number) {
    const member = org.teams.filter((team) => team.memberIds.includes(userId));
    return member.length ? member : org.teams.filter((team) => team.managerId === userId);
  }

  private async assertEditable(actor: PerformanceActor, userId: number) {
    const org = await performanceService.loadOrg();
    if (!this.canEdit(actor, org, userId)) {
      throw forbidden("Kişisel KPI'ları ekip yöneticisi ya da İK tanımlar.");
    }
    return org;
  }

  async create(actor: PerformanceActor, userId: number, input: KpiInput) {
    await this.assertEditable(actor, userId);
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) throw notFound("Personel bulunamadı.");
    const last = await prisma.personalKpi.aggregate({ where: { userId }, _max: { sortOrder: true } });
    return prisma.personalKpi.create({
      data: {
        userId,
        name: input.name.trim(),
        description: cleanText(input.description),
        unit: input.unit.trim(),
        direction: input.direction,
        source: input.source,
        target: input.target,
        weight: input.weight,
        scaleTarget: input.scaleTarget ?? defaultScaleTarget(input.unit),
        sortOrder: (last._max.sortOrder ?? 0) + 10,
        createdById: actor.id,
      },
    });
  }

  async update(actor: PerformanceActor, kpiId: number, input: Partial<KpiInput>) {
    const kpi = await prisma.personalKpi.findUnique({ where: { id: kpiId }, select: { userId: true } });
    if (!kpi) throw notFound("KPI bulunamadı.");
    await this.assertEditable(actor, kpi.userId);
    return prisma.personalKpi.update({
      where: { id: kpiId },
      data: {
        ...input,
        name: input.name?.trim(),
        unit: input.unit?.trim(),
        description: input.description === undefined ? undefined : cleanText(input.description),
      },
    });
  }

  /**
   * Departmanın aktif KPI'larını kişiye kopyalar. Aynı adlı aktif kişisel KPI
   * varsa atlanır. Hedefler olduğu gibi gelir; yönetici kişiye göre düzeltir.
   */
  async copyFromDepartment(actor: PerformanceActor, userId: number, teamId: number) {
    const org = await this.assertEditable(actor, userId);
    if (!this.teamsOf(org, userId).some((team) => team.id === teamId)) {
      throw fail(
        HTTP_STATUS.UNPROCESSABLE_ENTITY,
        "PERSONAL_KPI_TEAM",
        "Kişi bu departmanda değil.",
      );
    }
    const [source, existing, last] = await Promise.all([
      prisma.departmentKpi.findMany({
        where: { teamId, isActive: true },
        orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
      }),
      prisma.personalKpi.findMany({ where: { userId, isActive: true }, select: { name: true } }),
      prisma.personalKpi.aggregate({ where: { userId }, _max: { sortOrder: true } }),
    ]);
    if (!source.length) {
      throw fail(
        HTTP_STATUS.UNPROCESSABLE_ENTITY,
        "PERSONAL_KPI_EMPTY",
        "Bu departmana KPI tanımlanmamış.",
      );
    }
    const names = new Set(existing.map((item) => item.name.toLocaleLowerCase("tr-TR")));
    const items = source.filter((item) => !names.has(item.name.toLocaleLowerCase("tr-TR")));
    let order = last._max.sortOrder ?? 0;
    await prisma.personalKpi.createMany({
      data: items.map((item) => ({
        userId,
        name: item.name,
        description: item.description,
        unit: item.unit,
        direction: item.direction,
        source: item.source,
        target: item.target,
        scaleTarget: item.scaleTarget,
        weight: item.weight,
        sortOrder: (order += 10),
        createdById: actor.id,
      })),
    });
    return { copied: items.length, skipped: source.length - items.length };
  }

  /** Dönem hedefi / gerçekleşen / not */
  async saveResult(
    actor: PerformanceActor,
    kpiId: number,
    periodId: number,
    input: { actual?: number | null; target?: number | null; note?: string | null },
  ) {
    const kpi = await prisma.personalKpi.findUnique({
      where: { id: kpiId },
      select: { userId: true, source: true },
    });
    if (!kpi) throw notFound("KPI bulunamadı.");
    const period = await performanceService.findPeriod(periodId);
    if (period.status === "LOCKED") {
      throw fail(HTTP_STATUS.CONFLICT, "PERFORMANCE_PERIOD_LOCKED", "Kilitli dönem değiştirilemez.");
    }
    await this.assertEditable(actor, kpi.userId);
    const data = {
      ...(input.actual !== undefined && kpi.source === "MANUAL" ? { actual: input.actual } : {}),
      ...(input.target !== undefined ? { target: input.target } : {}),
      ...(input.note !== undefined ? { note: cleanText(input.note) } : {}),
      enteredById: actor.id,
    };
    await prisma.personalKpiResult.upsert({
      where: { kpiId_periodId: { kpiId, periodId } },
      update: data,
      create: { kpiId, periodId, ...data },
    });
    return this.list(actor, periodId, kpi.userId);
  }
}

export const personalKpiService = new PersonalKpiService();
