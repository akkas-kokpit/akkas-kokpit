import { prisma } from "../config/env.js";

import { AppError } from "../errors/app-error.js";

import { HTTP_STATUS } from "../utils/http-status.js";

import {
  kpiAccessService,
} from "./kpi-access.service.js";

export class KpiVerificationService {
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

  private conflict(message: string, code: string): never {
    throw new AppError(message, {
      statusCode: HTTP_STATUS.CONFLICT,
      code,
    });
  }

  validateNote(value: string) {
    const note =
      typeof value === "string" ? value.trim() : "";

    if (note.length < 10 || note.length > 2000) {
      throw new AppError(
        "Verification note must contain 10-2000 characters.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "KPI_INVALID_VERIFICATION_NOTE",
        },
      );
    }

    return note;
  }

  async verifySnapshot(
    actorId: number,
    snapshotId: number,
    verificationNote: string,
  ) {
    this.validateId(snapshotId, "snapshot");

    const note = this.validateNote(
      verificationNote,
    );

    return prisma.$transaction(async (tx) => {
      await kpiAccessService.assertPermission(
        tx,
        actorId,
        "kpi:verify",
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

      if (snapshot.verificationStatus !== "PENDING") {
        this.conflict(
          "Personnel snapshot already verified.",
          "KPI_ALREADY_VERIFIED",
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
          "Existing evaluation prevents verification.",
          "KPI_EVALUATION_EXISTS",
        );
      }

      if (
        !snapshot.employmentStartDate ||
        !snapshot.workType
      ) {
        this.conflict(
          "Employment start date and work type must be known.",
          "KPI_EMPLOYMENT_DATA_INCOMPLETE",
        );
      }

      if (
        snapshot.employmentEndDate &&
        snapshot.employmentEndDate <
          snapshot.employmentStartDate
      ) {
        this.conflict(
          "Invalid employment date range.",
          "KPI_EMPLOYMENT_DATE_MISMATCH",
        );
      }

      if (
        snapshot.employmentStartDate >
          snapshot.period.endDate ||
        (
          snapshot.employmentEndDate &&
          snapshot.employmentEndDate <
            snapshot.period.startDate
        )
      ) {
        this.conflict(
          "Employment does not overlap the KPI period.",
          "KPI_EMPLOYMENT_OUTSIDE_PERIOD",
        );
      }

      const updated =
        await tx.kpiPersonnelSnapshot.updateMany({
          where: {
            id: snapshot.id,
            verificationStatus: "PENDING",
          },

          data: {
            verificationStatus: "VERIFIED",
            verifiedById: actorId,
            verifiedAt: new Date(),
            verificationNote: note,
          },
        });

      if (updated.count !== 1) {
        this.conflict(
          "Snapshot changed during verification.",
          "KPI_VERIFICATION_CONFLICT",
        );
      }

      return tx.kpiPersonnelSnapshot.findUniqueOrThrow({
        where: {
          id: snapshot.id,
        },
      });

    }, {
      isolationLevel: "Serializable",
    });
  }


  async verifyWorkDay(
    actorId: number,
    workDayId: number,
    verificationNote: string,
  ) {
    this.validateId(workDayId, "work day");

    const note = this.validateNote(
      verificationNote,
    );

    return prisma.$transaction(async (tx) => {
      await kpiAccessService.assertPermission(
        tx,
        actorId,
        "kpi:verify",
      );

      const workDay =
        await tx.kpiWorkDay.findUnique({
          where: { id: workDayId },

          include: {
            snapshot: {
              include: {
                period: true,
              },
            },
          },
        });

      if (!workDay) {
        throw new AppError(
          "KPI work day not found.",
          {
            statusCode: HTTP_STATUS.NOT_FOUND,
            code: "KPI_WORK_DAY_NOT_FOUND",
          },
        );
      }

      const snapshot = workDay.snapshot;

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

      if (workDay.verificationStatus !== "PENDING") {
        this.conflict(
          "Work day is already verified.",
          "KPI_ALREADY_VERIFIED",
        );
      }

      if (snapshot.verificationStatus !== "VERIFIED") {
        this.conflict(
          "Personnel snapshot must be verified first.",
          "KPI_SNAPSHOT_NOT_VERIFIED",
        );
      }

      if (
        workDay.date < snapshot.period.startDate ||
        workDay.date > snapshot.period.endDate
      ) {
        this.conflict(
          "Work day is outside the KPI period.",
          "KPI_WORK_DAY_DATE_MISMATCH",
        );
      }

      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Europe/Istanbul",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());

      const date =
        workDay.date.toISOString().slice(0, 10);

      if (date >= today) {
        this.conflict(
          "Today or future work days cannot be verified.",
          "KPI_WORK_DAY_NOT_COMPLETED",
        );
      }

      if (
        workDay.attendanceRequired === null ||
        workDay.dailyReportRequired === null ||
        workDay.expectedMinutes === null
      ) {
        this.conflict(
          "Work day obligations are incomplete.",
          "KPI_WORK_DAY_DATA_INCOMPLETE",
        );
      }

      if (
        !Number.isInteger(workDay.expectedMinutes) ||
        workDay.expectedMinutes < 0 ||
        workDay.expectedMinutes > 1440 ||
        (
          workDay.attendanceRequired &&
          workDay.expectedMinutes <= 0
        ) ||
        (
          !workDay.attendanceRequired &&
          workDay.expectedMinutes !== 0
        )
      ) {
        this.conflict(
          "Invalid expected working minutes.",
          "KPI_WORK_DAY_MINUTES_MISMATCH",
        );
      }

      if (
        (
          !workDay.attendanceRequired ||
          !workDay.dailyReportRequired
        ) &&
        !workDay.exclusionReason?.trim()
      ) {
        this.conflict(
          "Excluded obligations require a reason.",
          "KPI_WORK_DAY_EXCLUSION_REASON_REQUIRED",
        );
      }

      if (!snapshot.employmentStartDate) {
        this.conflict(
          "Employment start date must be known.",
          "KPI_EMPLOYMENT_DATA_INCOMPLETE",
        );
      }

      const outsideEmployment =
        workDay.date < snapshot.employmentStartDate ||
        (
          snapshot.employmentEndDate !== null &&
          workDay.date > snapshot.employmentEndDate
        );

      if (
        outsideEmployment &&
        (
          workDay.attendanceRequired ||
          workDay.dailyReportRequired
        )
      ) {
        this.conflict(
          "Obligations cannot be required outside employment.",
          "KPI_WORK_DAY_OUTSIDE_EMPLOYMENT",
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
          "Existing evaluation prevents verification.",
          "KPI_EVALUATION_EXISTS",
        );
      }

      const updated =
        await tx.kpiWorkDay.updateMany({
          where: {
            id: workDay.id,
            verificationStatus: "PENDING",
          },
          data: {
            verificationStatus: "VERIFIED",
            verifiedById: actorId,
            verifiedAt: new Date(),
            verificationNote: note,
          },
        });

      if (updated.count !== 1) {
        this.conflict(
          "Work day changed during verification.",
          "KPI_VERIFICATION_CONFLICT",
        );
      }

      return tx.kpiWorkDay.findUniqueOrThrow({
        where: {
          id: workDay.id,
        },
      });

    }, {
      isolationLevel: "Serializable",
    });
  }


  async verifyObligation(
    actorId: number,
    obligationId: number,
    verificationNote: string,
  ) {
    this.validateId(obligationId, "obligation");

    const note = this.validateNote(
      verificationNote,
    );

    return prisma.$transaction(async (tx) => {
      await kpiAccessService.assertPermission(
        tx,
        actorId,
        "kpi:verify",
      );

      const obligation =
        await tx.kpiObligation.findUnique({
          where: { id: obligationId },
          include: {
            snapshot: {
              include: {
                period: true,
              },
            },
            assignment: {
              include: {
                definition: true,
              },
            },
          },
        });

      if (!obligation) {
        throw new AppError(
          "KPI obligation not found.",
          {
            statusCode: HTTP_STATUS.NOT_FOUND,
            code: "KPI_OBLIGATION_NOT_FOUND",
          },
        );
      }

      const snapshot = obligation.snapshot;
      const assignment = obligation.assignment;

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

      if (
        obligation.verificationStatus !== "PENDING"
      ) {
        this.conflict(
          "Obligation is already verified.",
          "KPI_ALREADY_VERIFIED",
        );
      }

      if (
        snapshot.verificationStatus !== "VERIFIED"
      ) {
        this.conflict(
          "Personnel snapshot must be verified first.",
          "KPI_SNAPSHOT_NOT_VERIFIED",
        );
      }

      if (
        !assignment.isActive ||
        !assignment.definition.isActive ||
        assignment.userId !== snapshot.userId ||
        assignment.periodId !== snapshot.periodId
      ) {
        this.conflict(
          "Invalid obligation assignment.",
          "KPI_ASSIGNMENT_MISMATCH",
        );
      }

      if (
        obligation.validFrom > obligation.validUntil ||
        obligation.validFrom < snapshot.period.startDate ||
        obligation.validUntil > snapshot.period.endDate
      ) {
        this.conflict(
          "Invalid obligation date range.",
          "KPI_OBLIGATION_DATE_MISMATCH",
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
          "Existing evaluation prevents verification.",
          "KPI_EVALUATION_EXISTS",
        );
      }

      const overlapping =
        await tx.kpiObligation.findFirst({
          where: {
            id: {
              not: obligation.id,
            },
            assignmentId: assignment.id,
            validFrom: {
              lte: obligation.validUntil,
            },
            validUntil: {
              gte: obligation.validFrom,
            },
          },
        });

      if (overlapping) {
        this.conflict(
          "Overlapping obligation date range.",
          "KPI_OBLIGATION_OVERLAP",
        );
      }

      const updated =
        await tx.kpiObligation.updateMany({
          where: {
            id: obligation.id,
            verificationStatus: "PENDING",
          },
          data: {
            verificationStatus: "VERIFIED",
            verifiedById: actorId,
            verifiedAt: new Date(),
            verificationNote: note,
          },
        });

      if (updated.count !== 1) {
        this.conflict(
          "Obligation changed during verification.",
          "KPI_VERIFICATION_CONFLICT",
        );
      }

      return tx.kpiObligation.findUniqueOrThrow({
        where: {
          id: obligation.id,
        },
      });

    }, {
      isolationLevel: "Serializable",
    });
  }
}

export const kpiVerificationService =
  new KpiVerificationService();