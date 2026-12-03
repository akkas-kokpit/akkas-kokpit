import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { kpiAccessService } from "./kpi-access.service.js";
import { kpiHistoricalContextService } from "./kpi-historical-context.service.js";
import { kpiWorkDayPlannerService } from "./kpi-work-day-planner.service.js";
import { kpiLeavePolicyService } from "./kpi-leave-policy.service.js";
import { kpiWorkDayService } from "./kpi-work-day.service.js";

export class KpiCalendarGenerationService {
  private conflict(message: string, code: string): never {
    throw new AppError(message, {
      statusCode: HTTP_STATUS.CONFLICT,
      code,
    });
  }

  async preview(actorId: number, snapshotId: number) {
    if (!Number.isSafeInteger(snapshotId) || snapshotId < 1) {
      throw new AppError("Invalid snapshot ID.", {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        code: "KPI_INVALID_ID",
      });
    }

    return prisma.$transaction(async (tx) => {
      await kpiAccessService.assertPermission(
        tx, actorId, "kpi:manage",
      );

      await kpiAccessService.assertPermission(
        tx, actorId, "kpi:view-all",
      );

      const snapshot =
        await tx.kpiPersonnelSnapshot.findUnique({
          where: { id: snapshotId },
          include: {
            period: true,
            obligations: {
              include: {
                assignment: {
                  include: { definition: true },
                },
              },
            },
            workDays: true,
          },
        });

      if (!snapshot) {
        throw new AppError("Personnel snapshot not found.", {
          statusCode: HTTP_STATUS.NOT_FOUND,
          code: "KPI_SNAPSHOT_NOT_FOUND",
        });
      }

      if (actorId === snapshot.userId) {
        throw new AppError("Own calendar cannot be generated.", {
          statusCode: HTTP_STATUS.FORBIDDEN,
          code: "KPI_SELF_EDIT_FORBIDDEN",
        });
      }

      if (snapshot.period.status !== "OPEN") {
        this.conflict(
          "KPI period is not editable.",
          "KPI_PERIOD_NOT_EDITABLE",
        );
      }

      if (snapshot.verificationStatus !== "VERIFIED") {
        this.conflict(
          "Personnel snapshot must be verified.",
          "KPI_SNAPSHOT_NOT_VERIFIED",
        );
      }

      const context =
        kpiHistoricalContextService.validateStoredContext(
          snapshot,
        );

      const sections = [
        context.teamSnapshot,
        context.permissionSnapshot,
        context.scheduleSnapshot,
      ];

      const first = sections[0]!;

      if (
        !sections.every((section) =>
          section.historicalVerified === true &&
          section.historicalVerifiedById ===
            first.historicalVerifiedById &&
          section.historicalVerifiedAt ===
            first.historicalVerifiedAt &&
          section.historicalVerificationNote ===
            first.historicalVerificationNote
        ) ||
        typeof first.historicalVerifiedById !== "number" ||
        !Number.isSafeInteger(first.historicalVerifiedById) ||
        first.historicalVerifiedById < 1 ||
        first.historicalVerifiedById === snapshot.userId ||
        typeof first.historicalVerifiedAt !== "string" ||
        !Number.isFinite(Date.parse(first.historicalVerifiedAt)) ||
        typeof first.historicalVerificationNote !== "string" ||
        first.historicalVerificationNote.trim().length < 10
      ) {
        this.conflict(
          "Historical context must be verified.",
          "KPI_HISTORICAL_CONTEXT_NOT_VERIFIED",
        );
      }

      const evaluation = await tx.kpiEvaluation.findUnique({
        where: {
          userId_periodId: {
            userId: snapshot.userId,
            periodId: snapshot.periodId,
          },
        },
      });

      if (evaluation) {
        this.conflict(
          "Existing evaluation prevents calendar generation.",
          "KPI_EVALUATION_EXISTS",
        );
      }

      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Europe/Istanbul",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());

      const toDate = (value: Date) =>
        value.toISOString().slice(0, 10);

      const employmentStart =
        snapshot.employmentStartDate
          ? toDate(snapshot.employmentStartDate)
          : null;

      const employmentEnd =
        snapshot.employmentEndDate
          ? toDate(snapshot.employmentEndDate)
          : null;

      const leaveRows = await tx.userLeave.findMany({
        where: {
          userId: snapshot.userId,
          startDate: { lte: snapshot.period.endDate },
          endDate: { gte: snapshot.period.startDate },
          status: {
            notIn: ["REJECTED", "CANCELLED"],
          },
        },
        select: {
          id: true,
          type: true,
          status: true,
          period: true,
          startDate: true,
          endDate: true,
          startTime: true,
          endTime: true,
          attendanceStatus: true,
          updatedAt: true,
        },
        orderBy: [
          { startDate: "asc" },
          { id: "asc" },
        ],
      });

      const leaveDecisions = leaveRows.map((row) => ({
        id: row.id,
        updatedAt: row.updatedAt.toISOString(),
        ...kpiLeavePolicyService.classify(row),
      }));

      const leaves = leaveDecisions.flatMap(
        (item) => item.leave ? [item.leave] : [],
      );

      const assignments = await tx.kpiAssignment.findMany({
        where: {
          userId: snapshot.userId,
          periodId: snapshot.periodId,
          isActive: true,
          definition: { isActive: true },
        },
        include: { definition: true },
      });

      const resolveObligation = (
        date: string,
        category: "ATTENDANCE" | "DAILY_REPORT",
      ): boolean | null => {
        const relevant = assignments.filter(
          (assignment) =>
            assignment.definition.category === category,
        );

        if (relevant.length === 0) {
          return null;
        }

        const states: boolean[] = [];

        for (const assignment of relevant) {
          const matches = snapshot.obligations.filter(
            (obligation) =>
              obligation.assignmentId === assignment.id &&
              toDate(obligation.validFrom) <= date &&
              toDate(obligation.validUntil) >= date,
          );

          if (
            matches.length !== 1 ||
            matches[0]!.verificationStatus !== "VERIFIED"
          ) {
            return null;
          }

          states.push(
            matches[0]!.obligationStatus === "REQUIRED",
          );
        }

        if (states.some((state) => state !== states[0])) {
          return null;
        }

        return states[0] ?? null;
      };

      const existingByDate = new Map(
        snapshot.workDays.map(
          (day) => [toDate(day.date), day],
        ),
      );

      const cursor = new Date(
        snapshot.period.startDate.getTime(),
      );

      const days = [];

      while (cursor <= snapshot.period.endDate) {
        const date = toDate(cursor);

        cursor.setUTCDate(cursor.getUTCDate() + 1);

        if (date >= today) {
          continue;
        }

        const slice = context.slices.find(
          (item) =>
            item.validFrom <= date &&
            item.validUntil >= date,
        ) ?? null;

        const planned = kpiWorkDayPlannerService.planDay({
          date,
          today,
          employmentStart,
          employmentEnd,
          context: slice,
          attendanceObligation:
            resolveObligation(date, "ATTENDANCE"),
          reportObligation:
            resolveObligation(date, "DAILY_REPORT"),
          leaves,
        });

        kpiWorkDayService.validateInput(planned.proposal);

        const existing = existingByDate.get(date);

        days.push({
          date,
          ...planned,
          existingRecordId: existing?.id ?? null,
          existingVerificationStatus:
            existing?.verificationStatus ?? null,
          action: existing
            ? "PRESERVE_EXISTING" as const
            : "CREATE_PENDING" as const,
          leaveDecisions: leaveDecisions
            .filter((item) =>
              item.leave &&
              item.leave.startDate <= date &&
              item.leave.endDate >= date,
            )
            .map((item) => ({
              id: item.id,
              reason: item.reason,
              decision: item.leave!.decision,
              updatedAt: item.updatedAt,
            })),
        });
      }

      return {
        snapshotId,
        userId: snapshot.userId,
        periodId: snapshot.periodId,
        snapshotVersion: snapshot.updatedAt.toISOString(),
        source: "VERIFIED_HISTORICAL_CONTEXT",
        preview: true,
        canFinalize: false,
        totalDays: days.length,
        existingDayCount: days.filter(
          (day) => day.action === "PRESERVE_EXISTING",
        ).length,
        newDayCount: days.filter(
          (day) => day.action === "CREATE_PENDING",
        ).length,
        reviewDayCount: days.filter(
          (day) => day.requiresReview,
        ).length,
        days,
      };
    }, {
      isolationLevel: "RepeatableRead",
    });
  }
}

export const kpiCalendarGenerationService =
  new KpiCalendarGenerationService();