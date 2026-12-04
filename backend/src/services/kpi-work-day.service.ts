import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "../utils/http-status.js";

import {
  kpiAccessService,
} from "./kpi-access.service.js";

export interface KpiWorkDayInput {
  date: string;
  attendanceRequired: boolean | null;
  expectedMinutes: number | null;
  dailyReportRequired: boolean | null;
  exclusionReason?: string | null;
}

export class KpiWorkDayService {
  private validateId(id: number, label: string) {
    if (!Number.isSafeInteger(id) || id < 1) {
      throw new AppError(
        `Invalid ${label} ID.`,
        {
          statusCode: HTTP_STATUS.BAD_REQUEST,
          code: "KPI_INVALID_ID",
        },
      );
    }
  }

  private invalid(message: string): never {
    throw new AppError(message, {
      statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
      code: "KPI_INVALID_WORK_DAY",
    });
  }

  private conflict(message: string, code: string): never {
    throw new AppError(message, {
      statusCode: HTTP_STATUS.CONFLICT,
      code,
    });
  }

  validateInput(input: KpiWorkDayInput) {
    if (
      typeof input.date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(input.date)
    ) {
      this.invalid("Invalid work day date format.");
    }

    const date = new Date(`${input.date}T00:00:00Z`);

    if (
      !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== input.date
    ) {
      this.invalid("Invalid work day date.");
    }

    for (const value of [
      input.attendanceRequired,
      input.dailyReportRequired,
    ]) {
      if (value !== null && typeof value !== "boolean") {
        this.invalid("Invalid work day obligation.");
      }
    }

    const minutes = input.expectedMinutes;

    if (
      minutes !== null &&
      (
        !Number.isInteger(minutes) ||
        minutes < 0 ||
        minutes > 1440
      )
    ) {
      this.invalid("Invalid expected working minutes.");
    }

    if (
      input.attendanceRequired === true &&
      (minutes === null || minutes <= 0)
    ) {
      this.invalid(
        "Required attendance must have positive expected minutes.",
      );
    }

    if (
      input.attendanceRequired === false &&
      minutes !== 0
    ) {
      this.invalid(
        "Non-required attendance must have zero expected minutes.",
      );
    }

    if (
      input.attendanceRequired === null &&
      minutes !== null
    ) {
      this.invalid(
        "Unknown attendance must have unknown expected minutes.",
      );
    }

    if (
      input.exclusionReason !== undefined &&
      input.exclusionReason !== null &&
      typeof input.exclusionReason !== "string"
    ) {
      this.invalid("Invalid exclusion reason.");
    }

    const exclusionReason =
      input.exclusionReason?.trim() || null;

    if (
      exclusionReason &&
      exclusionReason.length > 1000
    ) {
      this.invalid("Exclusion reason is too long.");
    }

    if (
      (
        input.attendanceRequired === false ||
        input.dailyReportRequired === false
      ) &&
      !exclusionReason
    ) {
      this.invalid(
        "Non-required work day obligations need an explanation.",
      );
    }

    return {
      date,
      attendanceRequired: input.attendanceRequired,
      expectedMinutes: minutes,
      dailyReportRequired: input.dailyReportRequired,
      exclusionReason,
    };
  }

  async list(
    actorId: number,
    snapshotId: number,
  ) {
    this.validateId(snapshotId, "snapshot");

    return prisma.$transaction(async (tx) => {
      await kpiAccessService.assertPermission(
        tx,
        actorId,
        "kpi:view",
      );

      const snapshot =
        await tx.kpiPersonnelSnapshot.findUnique({
          where: { id: snapshotId },
          select: {
            id: true,
            userId: true,
          },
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

      if (actorId !== snapshot.userId) {
        await kpiAccessService.assertPermission(
          tx,
          actorId,
          "kpi:view-all",
        );
      }

      return tx.kpiWorkDay.findMany({
        where: { snapshotId },
        orderBy: { date: "asc" },
      });

    }, {
      isolationLevel: "RepeatableRead",
    });
  }

  async savePending(
    actorId: number,
    snapshotId: number,
    input: KpiWorkDayInput,
  ) {
    this.validateId(snapshotId, "snapshot");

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
          include: {
            period: true,
          },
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

      if (actorId === snapshot.userId) {
        throw new AppError(
          "Own work day obligations cannot be edited.",
          {
            statusCode: HTTP_STATUS.FORBIDDEN,
            code: "KPI_SELF_EDIT_FORBIDDEN",
          },
        );
      }

      if (snapshot.period.status !== "OPEN") {
        this.conflict(
          "KPI period is not editable.",
          "KPI_PERIOD_NOT_EDITABLE",
        );
      }

      if (
        validated.date < snapshot.period.startDate ||
        validated.date > snapshot.period.endDate
      ) {
        this.invalid(
          "Work day must remain inside the KPI period.",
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
          "Existing evaluation prevents work day changes.",
          "KPI_EVALUATION_EXISTS",
        );
      }

      const existing =
        await tx.kpiWorkDay.findUnique({
          where: {
            snapshotId_date: {
              snapshotId,
              date: validated.date,
            },
          },
        });

      if (existing?.verificationStatus === "VERIFIED") {
        this.conflict(
          "Verified work day cannot be changed.",
          "KPI_WORK_DAY_ALREADY_VERIFIED",
        );
      }

      const data = {
        attendanceRequired:
          validated.attendanceRequired,

        expectedMinutes:
          validated.expectedMinutes,

        dailyReportRequired:
          validated.dailyReportRequired,

        exclusionReason:
          validated.exclusionReason,

        verificationStatus: "PENDING" as const,

        verifiedAt: null,
        verifiedById: null,

        verificationNote:
          "Historical work day requires verification.",
      };

      if (existing) {
        const updated =
          await tx.kpiWorkDay.updateMany({
            where: {
              id: existing.id,
              verificationStatus: "PENDING",
            },
            data,
          });

        if (updated.count !== 1) {
          this.conflict(
            "Work day changed during update.",
            "KPI_WORK_DAY_CONFLICT",
          );
        }

        return tx.kpiWorkDay.findUniqueOrThrow({
          where: { id: existing.id },
        });
      }

      return tx.kpiWorkDay.create({
        data: {
          snapshotId,
          date: validated.date,
          ...data,
        },
      });

    }, {
      isolationLevel: "Serializable",
    });
  }
}

export const kpiWorkDayService =
  new KpiWorkDayService();