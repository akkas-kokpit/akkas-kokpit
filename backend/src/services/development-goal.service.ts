import { prisma } from "../config/env.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
  cleanText,
  fail,
  forbidden,
  has,
  notFound,
  performanceService,
  type PerformanceActor,
} from "./performance.service.js";

/**
 * Kişisel gelişim hedefi (KPI önerisi: "her çalışanın bir de kişisel gelişim
 * hedefi olmalı"). Ör. yazılımcı yeni bir teknoloji öğrenir, satışçı dönüşüm
 * oranını artırır.
 *
 * - Hedefi çalışan kendisi ya da yöneticisi koyar (dönem AÇIK iken), kişi
 *   başına dönemde en fazla 3 hedef.
 * - Çalışan ilerleme notu yazar; yönetici dönem sonunda 0-100 puanlar ve
 *   yorum yazar (dönem kilitlenene kadar).
 * - Genel puana girmez; karnede ayrı gösterilir.
 *
 * Yetki: kişinin kendisi, ekip yöneticisi ya da kpi:manage.
 */

const MAX_GOALS = 3;

type Role = { self: boolean; manager: boolean };

export class DevelopmentGoalService {
  private async roleOf(actor: PerformanceActor, userId: number): Promise<Role> {
    const self = actor.id === userId;
    const org = await performanceService.loadOrg();
    // Kimse kendi hedefini puanlayamaz (İK yetkisi olsa da)
    const manager = !self && (org.isManagerOf(actor.id, userId) || has(actor, "kpi:manage"));
    if (!self && !manager && !has(actor, "kpi:view-all")) throw forbidden();
    return { self, manager };
  }

  async list(actor: PerformanceActor, periodId: number, userId: number) {
    const role = await this.roleOf(actor, userId);
    const goals = await prisma.developmentGoal.findMany({
      where: { periodId, userId },
      orderBy: { id: "asc" },
      include: { createdBy: { select: { firstName: true, lastName: true } } },
    });
    return {
      canAdd: goals.length < MAX_GOALS && (role.self || role.manager),
      canScore: role.manager,
      goals: goals.map((goal) => ({
        id: goal.id,
        title: goal.title,
        description: goal.description,
        employeeNote: goal.employeeNote,
        score: goal.score,
        managerComment: goal.managerComment,
        createdBy: `${goal.createdBy.firstName} ${goal.createdBy.lastName}`,
        updatedAt: goal.updatedAt,
      })),
    };
  }

  async create(
    actor: PerformanceActor,
    periodId: number,
    userId: number,
    input: { title: string; description?: string | null },
  ) {
    const role = await this.roleOf(actor, userId);
    if (!role.self && !role.manager) throw forbidden();
    const period = await performanceService.findPeriod(periodId);
    performanceService.assertOpen(period.status);
    const count = await prisma.developmentGoal.count({ where: { periodId, userId } });
    if (count >= MAX_GOALS) {
      throw fail(
        HTTP_STATUS.UNPROCESSABLE_ENTITY,
        "DEVELOPMENT_GOAL_LIMIT",
        `Bir dönemde en fazla ${MAX_GOALS} gelişim hedefi konabilir.`,
      );
    }
    return prisma.developmentGoal.create({
      data: {
        periodId,
        userId,
        title: input.title.trim(),
        description: cleanText(input.description),
        createdById: actor.id,
      },
    });
  }

  async update(
    actor: PerformanceActor,
    goalId: number,
    input: {
      title?: string;
      description?: string | null;
      employeeNote?: string | null;
      score?: number | null;
      managerComment?: string | null;
    },
  ) {
    const goal = await prisma.developmentGoal.findUnique({
      where: { id: goalId },
      include: { period: { select: { status: true } } },
    });
    if (!goal) throw notFound("Gelişim hedefi bulunamadı.");
    const role = await this.roleOf(actor, goal.userId);
    if (goal.period.status === "LOCKED") {
      throw fail(HTTP_STATUS.CONFLICT, "PERFORMANCE_PERIOD_LOCKED", "Kilitli dönem değiştirilemez.");
    }
    const touchesScore = input.score !== undefined || input.managerComment !== undefined;
    if (touchesScore && !role.manager) {
      throw forbidden("Gelişim hedefini yöneticiniz puanlar.");
    }
    const touchesText = input.title !== undefined || input.description !== undefined;
    if (touchesText && goal.period.status !== "OPEN") {
      throw fail(
        HTTP_STATUS.CONFLICT,
        "PERFORMANCE_PERIOD_NOT_OPEN",
        "Dönem kapandı; hedef değiştirilemez.",
      );
    }
    if ((touchesText || input.employeeNote !== undefined) && !role.self && !role.manager) {
      throw forbidden();
    }
    return prisma.developmentGoal.update({
      where: { id: goalId },
      data: {
        title: input.title?.trim(),
        description: input.description === undefined ? undefined : cleanText(input.description),
        employeeNote: input.employeeNote === undefined ? undefined : cleanText(input.employeeNote),
        score: input.score,
        managerComment:
          input.managerComment === undefined ? undefined : cleanText(input.managerComment),
      },
    });
  }

  async remove(actor: PerformanceActor, goalId: number) {
    const goal = await prisma.developmentGoal.findUnique({
      where: { id: goalId },
      include: { period: { select: { status: true } } },
    });
    if (!goal) throw notFound("Gelişim hedefi bulunamadı.");
    const role = await this.roleOf(actor, goal.userId);
    if (!role.self && !role.manager) throw forbidden();
    performanceService.assertOpen(goal.period.status);
    if (goal.score !== null) {
      throw fail(HTTP_STATUS.CONFLICT, "DEVELOPMENT_GOAL_SCORED", "Puanlanmış hedef silinemez.");
    }
    await prisma.developmentGoal.delete({ where: { id: goalId } });
  }
}

export const developmentGoalService = new DevelopmentGoalService();
