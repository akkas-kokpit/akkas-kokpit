import { prisma } from "../config/env.js";

import {
  kpiRepository,
} from "../repositories/kpi.repository.js";

import {
  KPI_DEFINITIONS,
} from "../constants/kpi-definitions.js";

import {
  kpiCalculationService,
  type KpiCalculationInput,
} from "./kpi-calculation.service.js";

import {
  kpiAttendanceEvaluationService,
} from "./kpi-attendance-evaluation.service.js";

import {
  kpiDailyReportEvaluationService,
} from "./kpi-daily-report-evaluation.service.js";

import {
  kpiCheckupEvaluationService,
} from "./kpi-checkup-evaluation.service.js";

import {
  kpiSalesVisitEvaluationService,
} from "./kpi-sales-visit-evaluation.service.js";

import {
  kpiOfferEvaluationService,
} from "./kpi-offer-evaluation.service.js";

export class KpiEvaluationService {
  async preview(
    userId: number,
    periodId: number,
  ) {
    if (!Number.isSafeInteger(userId) || userId < 1) {
      throw new Error("Invalid employee ID.");
    }

    if (!Number.isSafeInteger(periodId) || periodId < 1) {
      throw new Error("Invalid KPI period ID.");
    }

    const configuration = await prisma.$transaction(
      async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: {
            id: true,
            firstName: true,
            lastName: true,
            isActive: true,
          },
        });

        if (!user) {
          throw new Error("Employee not found.");
        }

        const period =
          await kpiRepository.findPeriod(periodId, tx);

        if (!period) {
          throw new Error("KPI period not found.");
        }

        const existing =
          await kpiRepository.findEvaluation(
            userId,
            periodId,
            tx,
          );

        const assignments =
          await kpiRepository.listAssignments(
            userId,
            periodId,
            tx,
          );

        return {
          user,
          period,
          existing,
          assignments,
        };
      },
      {
        isolationLevel: "RepeatableRead",
      },
    );

    const {
      user,
      period,
      existing,
      assignments,
    } = configuration;

    if (
      existing?.status === "FINALIZED" ||
      period.status === "LOCKED"
    ) {
      return {
        user,
        period,
        source: "SAVED_EVALUATION",
        preview: false,
        canFinalize: false,
        evaluation: existing,
        reviewReasons: existing
          ? []
          : ["LOCKED_PERIOD_WITHOUT_EVALUATION"],
      };
    }

    const startDate =
      period.startDate.toISOString().slice(0, 10);

    const endDate =
      period.endDate.toISOString().slice(0, 10);

    const [
      attendance,
      dailyReport,
      checkup,
      salesVisit,
      offer,
    ] = await Promise.all([
      kpiAttendanceEvaluationService.evaluate(
        userId,
        startDate,
        endDate,
      ),

      kpiDailyReportEvaluationService.evaluate(
        userId,
        startDate,
        endDate,
      ),

      kpiCheckupEvaluationService.evaluate(
        userId,
        startDate,
        endDate,
      ),

      kpiSalesVisitEvaluationService.evaluate(
        userId,
        startDate,
        endDate,
      ),

      kpiOfferEvaluationService.evaluate(
        userId,
        startDate,
        endDate,
      ),
    ]);

    const metrics: Record<string, number | null> = {
      ...attendance.metrics,
      ...dailyReport.metrics,
      ...checkup.metrics,
      ...salesVisit.metrics,
      ...offer.metrics,
    };

    const definitions = new Map(
      KPI_DEFINITIONS.map(
        (definition) => [
          definition.code,
          definition,
        ],
      ),
    );

    const inputs: KpiCalculationInput[] =
      assignments.map((assignment) => {
        const definition = assignment.definition;

        const known = definitions.get(
          definition.code,
        );

        const targetValue = Number(
          assignment.targetValue,
        );

        const weight = Number(
          assignment.weight,
        );

        if (
          !Number.isFinite(targetValue) ||
          targetValue < 0 ||
          !Number.isFinite(weight) ||
          weight < 0 ||
          weight > 100
        ) {
          throw new Error(
            `Invalid assignment: ${assignment.id}`,
          );
        }

        let exclusionReason =
          "HISTORICAL_OBLIGATION_NOT_VERIFIED";

        if (!known) {
          exclusionReason = "UNKNOWN_KPI_DEFINITION";
        } else if (!definition.isActive) {
          exclusionReason = "INACTIVE_KPI_DEFINITION";
        } else if (
          !Object.prototype.hasOwnProperty.call(
            metrics,
            definition.code,
          )
        ) {
          exclusionReason = "METRIC_NOT_AVAILABLE";
        }

        return {
          criterionCode: definition.code,
          targetValue,
          weight,
          direction: definition.direction,

          // Historical responsibilities are not
          // verified yet. Never turn missing data
          // into a zero performance score.
          actualValue: null,
          isApplicable: false,
          exclusionReason,
        };
      });

    const calculation =
      kpiCalculationService.calculate(inputs);

    const assignedCodes = new Set(
      assignments.map(
        (assignment) => assignment.definition.code,
      ),
    );

    const criteria = KPI_DEFINITIONS.map(
      (definition) => {
        const assignment = assignments.find(
          (item) =>
            item.definition.code === definition.code,
        );

        const observedMetric =
          metrics[definition.code] ?? null;

        return {
          code: definition.code,
          name: definition.name,
          category: definition.category,
          unit: definition.unit,
          direction: definition.direction,

          assigned: assignedCodes.has(
            definition.code,
          ),

          assignmentId: assignment?.id ?? null,

          targetValue: assignment
            ? Number(assignment.targetValue)
            : null,

          weight: assignment
            ? Number(assignment.weight)
            : null,

          observedMetric,
          actualValue: null,
          score: null,
          isApplicable: false,

          exclusionReason: !assignment
            ? "NO_ACTIVE_ASSIGNMENT"
            : calculation.items.find(
                (item) =>
                  item.criterionCode ===
                  definition.code,
              )?.exclusionReason ??
              "HISTORICAL_OBLIGATION_NOT_VERIFIED",
        };
      },
    );

    return {
      user,
      period,
      startDate,
      endDate,

      source: "LIVE_PREVIEW",
      preview: true,
      canFinalize: false,

      totalCriteria: KPI_DEFINITIONS.length,
      assignedCriteria: assignments.length,

      observedMetrics: metrics,

      criteria,

      calculation,

      reviewReasons: [
        "HISTORICAL_OBLIGATION_NOT_VERIFIED",
        "FINAL_EVALUATION_DISABLED",
      ],

      modules: {
        attendance,
        dailyReport,
        checkup,
        salesVisit,
        offer,
      },
    };
  }
}

export const kpiEvaluationService =
  new KpiEvaluationService();