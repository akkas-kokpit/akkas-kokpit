
import { prisma } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";
import { KPI_DEFINITIONS } from "../constants/kpi-definitions.js";

type KpiDatabase = typeof prisma | Prisma.TransactionClient;

export class KpiRepository {
  syncDefinitions() {
    return prisma.$transaction(
      KPI_DEFINITIONS.map((definition) =>
        prisma.kpiDefinition.upsert({
          where: { code: definition.code },
          create: { ...definition, isActive: true },
          update: {},
        }),
      ),
    );
  }

  listDefinitions(activeOnly = true, tx: KpiDatabase = prisma) {
    return tx.kpiDefinition.findMany({
      where: activeOnly ? { isActive: true } : {},
      orderBy: [{ category: "asc" }, { id: "asc" }],
    });
  }

  findDefinition(id: number, tx: KpiDatabase = prisma) {
    return tx.kpiDefinition.findUnique({
      where: { id },
    });
  }

  findDefinitionByCode(code: string, tx: KpiDatabase = prisma) {
    return tx.kpiDefinition.findUnique({
      where: { code },
    });
  }

  listPeriods(tx: KpiDatabase = prisma) {
    return tx.kpiPeriod.findMany({
      orderBy: [{ startDate: "desc" }, { id: "desc" }],
    });
  }

  findPeriod(id: number, tx: KpiDatabase = prisma) {
    return tx.kpiPeriod.findUnique({
      where: { id },
    });
  }

  findPeriodByDates(
    startDate: Date,
    endDate: Date,
    tx: KpiDatabase = prisma,
  ) {
    return tx.kpiPeriod.findUnique({
      where: {
        startDate_endDate: { startDate, endDate },
      },
    });
  }

  listAssignments(
    userId: number,
    periodId: number,
    tx: KpiDatabase = prisma,
  ) {
    return tx.kpiAssignment.findMany({
      where: { userId, periodId, isActive: true },
      include: { definition: true, period: true },
      orderBy: { id: "asc" },
    });
  }

  listPeriodAssignments(
    periodId: number,
    tx: KpiDatabase = prisma,
  ) {
    return tx.kpiAssignment.findMany({
      where: { periodId, isActive: true },
      include: {
        definition: true,
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
          },
        },
      },
      orderBy: [{ userId: "asc" }, { id: "asc" }],
    });
  }

  findEvaluation(
    userId: number,
    periodId: number,
    tx: KpiDatabase = prisma,
  ) {
    return tx.kpiEvaluation.findUnique({
      where: {
        userId_periodId: { userId, periodId },
      },
      include: {
        period: true,
        items: { orderBy: { id: "asc" } },
        adjustments: { orderBy: { createdAt: "desc" } },
      },
    });
  }

  listPeriodEvaluations(
    periodId: number,
    tx: KpiDatabase = prisma,
  ) {
    return tx.kpiEvaluation.findMany({
      where: { periodId },
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
          },
        },
        items: true,
      },
      orderBy: { userId: "asc" },
    });
  }
}

export const kpiRepository = new KpiRepository();

