import { prisma } from "../config/env.js";

import {
  kpiRepository,
} from "../repositories/kpi.repository.js";

import {
  KPI_DEFINITIONS,
} from "../constants/kpi-definitions.js";

export interface KpiAssignmentInput {
  criterionCode: string;
  targetValue: number;
  weight: number;
}

export class KpiAssignmentService {
  private validateId(
    id: number,
    label: string,
  ) {
    if (!Number.isSafeInteger(id) || id < 1) {
      throw new Error(`Invalid ${label} ID.`);
    }
  }

  validateAssignments(
    inputs: KpiAssignmentInput[],
  ) {
    const definitions = new Map(
      KPI_DEFINITIONS.map(
        (definition) => [
          definition.code,
          definition,
        ],
      ),
    );

    const codes = new Set<string>();

    let totalWeightUnits = 0;

    for (const input of inputs) {
      const definition = definitions.get(
        input.criterionCode,
      );

      if (!definition) {
        throw new Error(
          `Unknown criterion: ${input.criterionCode}`,
        );
      }

      if (codes.has(input.criterionCode)) {
        throw new Error(
          `Duplicate criterion: ${input.criterionCode}`,
        );
      }

      codes.add(input.criterionCode);

      if (
        !Number.isFinite(input.targetValue) ||
        input.targetValue < 0 ||
        input.targetValue > 9999999999.9999
      ) {
        throw new Error("Invalid target value.");
      }

      if (
        !Number.isFinite(input.weight) ||
        input.weight <= 0 ||
        input.weight > 100
      ) {
        throw new Error("Invalid criterion weight.");
      }

      for (const value of [
        input.targetValue,
        input.weight,
      ]) {
        const scaled = value * 10000;

        if (
          Math.abs(
            scaled - Math.round(scaled),
          ) > 0.000001
        ) {
          throw new Error(
            "Maximum four decimal places allowed.",
          );
        }
      }

      if (
        definition.direction === "HIGHER_IS_BETTER" &&
        input.targetValue === 0
      ) {
        throw new Error(
          "Positive target required.",
        );
      }

      if (
        definition.unit === "PERCENT" &&
        input.targetValue > 100
      ) {
        throw new Error(
          "Percentage target cannot exceed 100.",
        );
      }

      if (
        ["COUNT", "DAY"].includes(definition.unit) &&
        !Number.isInteger(input.targetValue)
      ) {
        throw new Error(
          "Count targets must be integers.",
        );
      }

      totalWeightUnits += Math.round(
        input.weight * 10000,
      );
    }

    if (
      inputs.length > 0 &&
      totalWeightUnits !== 1000000
    ) {
      throw new Error(
        "Active criterion weights must total 100.",
      );
    }

    return {
      count: inputs.length,
      totalWeight: totalWeightUnits / 10000,
    };
  }

  async list(
    userId: number,
    periodId: number,
  ) {
    this.validateId(userId, "employee");
    this.validateId(periodId, "period");

    return kpiRepository.listAssignments(
      userId,
      periodId,
    );
  }

  async replaceAssignments(
    userId: number,
    periodId: number,
    inputs: KpiAssignmentInput[],
  ) {
    this.validateId(userId, "employee");
    this.validateId(periodId, "period");

    this.validateAssignments(inputs);

    return prisma.$transaction(async (tx) => {
      const period = await tx.kpiPeriod.findUnique({
        where: { id: periodId },
      });

      if (!period) {
        throw new Error("KPI period not found.");
      }

      if (period.status !== "OPEN") {
        throw new Error(
          "KPI period is not editable.",
        );
      }

      const user = await tx.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          isActive: true,
        },
      });

      if (!user || !user.isActive) {
        throw new Error(
          "Active employee not found.",
        );
      }

      const existing =
        await tx.kpiEvaluation.findUnique({
          where: {
            userId_periodId: {
              userId,
              periodId,
            },
          },
          select: {
            id: true,
            status: true,
          },
        });

      if (existing) {
        throw new Error(
          "Existing evaluation prevents assignment changes.",
        );
      }

      const historicalObligation =
        await tx.kpiObligation.findFirst({
          where: {
            OR: [
              {
                assignment: {
                  userId,
                  periodId,
                },
              },
              {
                snapshot: {
                  userId,
                  periodId,
                },
              },
            ],
          },
          select: {
            id: true,
          },
        });

      if (historicalObligation) {
        throw new Error(
          "Existing historical obligations prevent assignment changes.",
        );
      }


      const definitions =
        await tx.kpiDefinition.findMany({
          where: {
            code: {
              in: inputs.map(
                (input) => input.criterionCode,
              ),
            },
            isActive: true,
          },
        });

      if (definitions.length !== inputs.length) {
        throw new Error(
          "Missing or inactive KPI definition.",
        );
      }

      await tx.kpiAssignment.updateMany({
        where: {
          userId,
          periodId,
          isActive: true,
        },
        data: {
          isActive: false,
        },
      });

      for (const input of inputs) {
        const definition = definitions.find(
          (item) =>
            item.code === input.criterionCode,
        );

        if (!definition) {
          throw new Error(
            "KPI definition not found.",
          );
        }

        await tx.kpiAssignment.upsert({
          where: {
            userId_definitionId_periodId: {
              userId,
              definitionId: definition.id,
              periodId,
            },
          },

          create: {
            userId,
            definitionId: definition.id,
            periodId,
            targetValue: input.targetValue,
            weight: input.weight,
            isActive: true,
          },

          update: {
            targetValue: input.targetValue,
            weight: input.weight,
            isActive: true,
          },
        });
      }

      return kpiRepository.listAssignments(
        userId,
        periodId,
        tx,
      );
    }, {
      isolationLevel: "Serializable",
    });
  }
}

export const kpiAssignmentService =
  new KpiAssignmentService();