import { prisma } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";
import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { kpiAccessService } from "./kpi-access.service.js";

export interface KpiEmploymentCorrectionInput {
  employmentStartDate: string;
  employmentEndDate: string | null;
  workType: "FULL_TIME" | "PART_TIME" | "CONSULTANT";
  reason: string;
}

export class KpiHistoricalCorrectionService {
  private invalid(message: string): never {
    throw new AppError(message, {
      statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
      code: "KPI_INVALID_HISTORICAL_CORRECTION",
    });
  }

  private conflict(message: string, code: string): never {
    throw new AppError(message, {
      statusCode: HTTP_STATUS.CONFLICT,
      code,
    });
  }

  private parseDate(value: string): Date {
    if (
      typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value)
    ) {
      this.invalid("Invalid historical date format.");
    }

    const date = new Date(`${value}T00:00:00Z`);

    if (
      !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== value
    ) {
      this.invalid("Invalid historical calendar date.");
    }

    return date;
  }

  validateInput(input: KpiEmploymentCorrectionInput) {
    const employmentStartDate =
      this.parseDate(input.employmentStartDate);

    const employmentEndDate =
      input.employmentEndDate === null
        ? null
        : this.parseDate(input.employmentEndDate);

    if (
      employmentEndDate &&
      employmentEndDate < employmentStartDate
    ) {
      this.invalid("Invalid employment date range.");
    }

    if (
      !["FULL_TIME", "PART_TIME", "CONSULTANT"]
        .includes(input.workType)
    ) {
      this.invalid("Invalid historical work type.");
    }

    const reason =
      typeof input.reason === "string"
        ? input.reason.trim()
        : "";

    if (reason.length < 10 || reason.length > 2000) {
      this.invalid(
        "Correction reason must contain 10-2000 characters.",
      );
    }

    return {
      employmentStartDate,
      employmentEndDate,
      workType: input.workType,
      reason,
    };
  }

  private auditData(value: object): Prisma.InputJsonObject {
    return JSON.parse(
      JSON.stringify(value),
    ) as Prisma.InputJsonObject;
  }

  async revokeVerification(
    actorId: number,
    entityType: "OBLIGATION" | "WORK_DAY",
    entityId: number,
    reason: string,
  ) {
    if (
      !Number.isSafeInteger(entityId) ||
      entityId < 1
    ) {
      this.invalid("Invalid historical entity ID.");
    }

    if (
      entityType !== "OBLIGATION" &&
      entityType !== "WORK_DAY"
    ) {
      this.invalid("Invalid historical entity type.");
    }

    const note =
      typeof reason === "string"
        ? reason.trim()
        : "";

    if (note.length < 10 || note.length > 2000) {
      this.invalid(
        "Revocation reason must contain 10-2000 characters.",
      );
    }

    return prisma.$transaction(async (tx) => {
      await kpiAccessService.assertPermission(
        tx,
        actorId,
        "kpi:verify",
      );

      await kpiAccessService.assertPermission(
        tx,
        actorId,
        "kpi:manage",
      );

      const record =
        entityType === "OBLIGATION"
          ? await tx.kpiObligation.findUnique({
              where: { id: entityId },
            })
          : await tx.kpiWorkDay.findUnique({
              where: { id: entityId },
            });

      if (!record) {
        throw new AppError(
          "Historical record not found.",
          {
            statusCode: HTTP_STATUS.NOT_FOUND,
            code: "KPI_HISTORICAL_RECORD_NOT_FOUND",
          },
        );
      }

      const snapshot =
        await tx.kpiPersonnelSnapshot.findUniqueOrThrow({
          where: { id: record.snapshotId },
          include: { period: true },
        });

      await kpiAccessService.assertPermission(
        tx,
        actorId,
        "kpi:verify",
        snapshot.userId,
      );

      if (snapshot.period.status !== "OPEN") {
        this.conflict(
          "KPI period is not editable.",
          "KPI_PERIOD_NOT_EDITABLE",
        );
      }

      if (record.verificationStatus !== "VERIFIED") {
        this.conflict(
          "Historical record is not verified.",
          "KPI_RECORD_NOT_VERIFIED",
        );
      }

      const evaluation =
        await tx.kpiEvaluation.findUnique({
          where: {
            userId_periodId: {
              userId: snapshot.userId,
              periodId: snapshot.periodId,
            },
          },
        });

      if (evaluation) {
        this.conflict(
          "Existing evaluation prevents revocation.",
          "KPI_EVALUATION_EXISTS",
        );
      }

      const reset = {
        verificationStatus: "PENDING" as const,
        verifiedById: null,
        verifiedAt: null,
        verificationNote:
          "Verification revoked. Reverification required.",
      };

      const where = {
        id: entityId,
        verificationStatus: "VERIFIED" as const,
        updatedAt: record.updatedAt,
      };

      const result =
        entityType === "OBLIGATION"
          ? await tx.kpiObligation.updateMany({
              where,
              data: reset,
            })
          : await tx.kpiWorkDay.updateMany({
              where,
              data: reset,
            });

      if (result.count !== 1) {
        this.conflict(
          "Historical record changed during revocation.",
          "KPI_CORRECTION_CONFLICT",
        );
      }

      const updated =
        entityType === "OBLIGATION"
          ? await tx.kpiObligation.findUniqueOrThrow({
              where: { id: entityId },
            })
          : await tx.kpiWorkDay.findUniqueOrThrow({
              where: { id: entityId },
            });

      await tx.kpiHistoricalChange.create({
        data: {
          snapshotId: snapshot.id,
          actorId,
          entityType,
          entityId,
          action: "VERIFICATION_REVOKED",
          beforeData: this.auditData(record),
          afterData: this.auditData(updated),
          reason: note,
        },
      });

      return {
        entityType,
        entityId,
        record: updated,
        requiresReverification: true,
      };

    }, {
      isolationLevel: "Serializable",
    });
  }


  private resetHistoricalContextVerification(
    value: Prisma.JsonValue,
  ): Prisma.InputJsonObject | undefined {
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value)
    ) {
      return undefined;
    }

    const context = value as Record<string, unknown>;

    const {
      historicalVerifiedById: _verifiedBy,
      historicalVerifiedAt: _verifiedAt,
      historicalVerificationNote: _verificationNote,
      ...remaining
    } = context;

    return this.auditData({
      ...remaining,
      historicalVerified: false,
    });
  }


  async correctEmployment(
    actorId: number,
    snapshotId: number,
    input: KpiEmploymentCorrectionInput,
  ) {
    if (
      !Number.isSafeInteger(snapshotId) ||
      snapshotId < 1
    ) {
      throw new AppError("Invalid snapshot ID.", {
        statusCode: HTTP_STATUS.BAD_REQUEST,
        code: "KPI_INVALID_ID",
      });
    }

    const validated = this.validateInput(input);

    return prisma.$transaction(async (tx) => {
      await kpiAccessService.assertPermission(
        tx,
        actorId,
        "kpi:manage",
      );

      const snapshot =
        await tx.kpiPersonnelSnapshot.findUnique({
          where: { id: snapshotId },
          include: { period: true },
        });

      if (!snapshot) {
        throw new AppError(
          "Personnel snapshot not found.",
          {
            statusCode: HTTP_STATUS.NOT_FOUND,
            code: "KPI_SNAPSHOT_NOT_FOUND",
          },
        );
      }

      await kpiAccessService.assertPermission(
        tx,
        actorId,
        "kpi:verify",
        snapshot.userId,
      );

      if (snapshot.period.status !== "OPEN") {
        this.conflict(
          "KPI period is not editable.",
          "KPI_PERIOD_NOT_EDITABLE",
        );
      }

      const evaluation =
        await tx.kpiEvaluation.findUnique({
          where: {
            userId_periodId: {
              userId: snapshot.userId,
              periodId: snapshot.periodId,
            },
          },
        });

      if (evaluation) {
        this.conflict(
          "Existing evaluation prevents correction.",
          "KPI_EVALUATION_EXISTS",
        );
      }

      if (
        validated.employmentStartDate >
          snapshot.period.endDate ||
        (
          validated.employmentEndDate &&
          validated.employmentEndDate <
            snapshot.period.startDate
        )
      ) {
        this.conflict(
          "Employment does not overlap the KPI period.",
          "KPI_EMPLOYMENT_OUTSIDE_PERIOD",
        );
      }

      const {
        period: _period,
        ...beforeSnapshot
      } = snapshot;

      const unchanged =
        snapshot.employmentStartDate?.getTime() ===
          validated.employmentStartDate.getTime() &&
        (snapshot.employmentEndDate?.getTime() ?? null) ===
          (validated.employmentEndDate?.getTime() ?? null) &&
        snapshot.workType === validated.workType;

      if (unchanged) {
        this.conflict(
          "Historical employment data is unchanged.",
          "KPI_NO_HISTORICAL_CHANGE",
        );
      }

      const reset = {
        verificationStatus: "PENDING" as const,
        verifiedById: null,
        verifiedAt: null,
        verificationNote:
          "Historical employment corrected. Reverification required.",
      };

      const obligations =
        await tx.kpiObligation.findMany({
          where: {
            snapshotId,
            verificationStatus: "VERIFIED",
          },
        });

      const workDays =
        await tx.kpiWorkDay.findMany({
          where: {
            snapshotId,
            verificationStatus: "VERIFIED",
          },
        });

      const result =
        await tx.kpiPersonnelSnapshot.updateMany({
          where: {
            id: snapshotId,
            updatedAt: snapshot.updatedAt,
          },
          data: {
            employmentStartDate:
              validated.employmentStartDate,
            employmentEndDate:
              validated.employmentEndDate,

            workType: validated.workType,
            teamSnapshot:
              this.resetHistoricalContextVerification(
                snapshot.teamSnapshot,
              ),
            permissionSnapshot:
              this.resetHistoricalContextVerification(
                snapshot.permissionSnapshot,
              ),
            scheduleSnapshot:
              this.resetHistoricalContextVerification(
                snapshot.scheduleSnapshot,
              ),
            ...reset,
          },
        });

      if (result.count !== 1) {
        this.conflict(
          "Snapshot changed during correction.",
          "KPI_CORRECTION_CONFLICT",
        );
      }

      const corrected =
        await tx.kpiPersonnelSnapshot.findUniqueOrThrow({
          where: { id: snapshotId },
        });

      await tx.kpiHistoricalChange.create({
        data: {
          snapshotId,
          actorId,
          entityType: "PERSONNEL_SNAPSHOT",
          entityId: snapshotId,
          action: "CORRECTION",
          beforeData: this.auditData(beforeSnapshot),
          afterData: this.auditData(corrected),
          reason: validated.reason,
        },
      });

      for (const obligation of obligations) {
        const updated = await tx.kpiObligation.update({
          where: { id: obligation.id },
          data: reset,
        });

        await tx.kpiHistoricalChange.create({
          data: {
            snapshotId,
            actorId,
            entityType: "OBLIGATION",
            entityId: obligation.id,
            action: "VERIFICATION_REVOKED",
            beforeData: this.auditData(obligation),
            afterData: this.auditData(updated),
            reason: validated.reason,
          },
        });
      }

      for (const workDay of workDays) {
        const updated = await tx.kpiWorkDay.update({
          where: { id: workDay.id },
          data: reset,
        });

        await tx.kpiHistoricalChange.create({
          data: {
            snapshotId,
            actorId,
            entityType: "WORK_DAY",
            entityId: workDay.id,
            action: "VERIFICATION_REVOKED",
            beforeData: this.auditData(workDay),
            afterData: this.auditData(updated),
            reason: validated.reason,
          },
        });
      }

      return {
        snapshot: corrected,
        revokedObligationCount: obligations.length,
        revokedWorkDayCount: workDays.length,
        requiresReverification: true,
      };

    }, {
      isolationLevel: "Serializable",
    });
  }
}

export const kpiHistoricalCorrectionService =
  new KpiHistoricalCorrectionService();