import { prisma } from "../config/env.js";
import { Prisma } from "../generated/prisma/client.js";

import {
  kpiRepository,
} from "../repositories/kpi.repository.js";

export interface CreateKpiPeriodInput {
  name: string;
  startDate: string;
  endDate: string;
}

export class KpiPeriodService {
  private parseDate(value: string): Date {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new Error("Invalid KPI date format.");
    }

    const date = new Date(
      `${value}T00:00:00Z`,
    );

    if (
      !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== value
    ) {
      throw new Error("Invalid KPI date.");
    }

    return date;
  }

  validateInput(input: CreateKpiPeriodInput) {
    const name = input.name.trim();

    if (!name || name.length > 120) {
      throw new Error("Invalid KPI period name.");
    }

    const startDate = this.parseDate(
      input.startDate,
    );

    const endDate = this.parseDate(
      input.endDate,
    );

    if (startDate > endDate) {
      throw new Error("Invalid KPI period range.");
    }

    const durationDays =
      (
        endDate.getTime() -
        startDate.getTime()
      ) / 86_400_000 + 1;

    if (durationDays > 366) {
      throw new Error(
        "KPI period exceeds 366 days.",
      );
    }

    return {
      name,
      startDate,
      endDate,
      durationDays,
    };
  }

  async list() {
    return kpiRepository.listPeriods();
  }

  async get(periodId: number) {
    if (
      !Number.isSafeInteger(periodId) ||
      periodId < 1
    ) {
      throw new Error("Invalid KPI period ID.");
    }

    const period =
      await kpiRepository.findPeriod(periodId);

    if (!period) {
      throw new Error("KPI period not found.");
    }

    return period;
  }

  async create(input: CreateKpiPeriodInput) {
    const validated = this.validateInput(input);

    try {
      return await prisma.kpiPeriod.create({
        data: {
          name: validated.name,
          startDate: validated.startDate,
          endDate: validated.endDate,
          status: "OPEN",
        },
      });
    } catch (error) {
      if (
        error instanceof
          Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new Error(
          "A KPI period already exists for this date range.",
        );
      }

      throw error;
    }
  }

  async rename(
    periodId: number,
    newName: string,
  ) {
    const name = newName.trim();

    if (
      !Number.isSafeInteger(periodId) ||
      periodId < 1
    ) {
      throw new Error("Invalid KPI period ID.");
    }

    if (!name || name.length > 120) {
      throw new Error("Invalid KPI period name.");
    }

    return prisma.$transaction(async (tx) => {
      const period =
        await tx.kpiPeriod.findUnique({
          where: { id: periodId },
        });

      if (!period) {
        throw new Error("KPI period not found.");
      }

      if (period.status !== "OPEN") {
        throw new Error("KPI period is not editable.");
      }

      const updated =
        await tx.kpiPeriod.updateMany({
          where: {
            id: periodId,
            status: "OPEN",
          },
          data: { name },
        });

      if (updated.count !== 1) {
        throw new Error(
          "KPI period changed during update.",
        );
      }

      return tx.kpiPeriod.findUniqueOrThrow({
        where: { id: periodId },
      });
    });
  }
}

export const kpiPeriodService =
  new KpiPeriodService();