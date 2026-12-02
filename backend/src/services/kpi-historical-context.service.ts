import { prisma } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";
import { kpiAccessService } from "./kpi-access.service.js";

import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { PERMISSIONS } from "../constants/permissions.js";

export interface KpiHistoricalTeam {
  id: number;
  name: string;
  managerId: number;
}

export interface KpiHistoricalContextSlice {
  validFrom: string;
  validUntil: string;
  teams: KpiHistoricalTeam[];
  permissions: string[];
  workType: "FULL_TIME" | "PART_TIME" | "CONSULTANT";
  workingWeekdays: number[];
  dailyTargetMinutes: number;
  evidence: string;
}

export interface KpiHistoricalContextInput {
  slices: KpiHistoricalContextSlice[];
  reason: string;
}

export class KpiHistoricalContextService {
  private invalid(message: string): never {
    throw new AppError(message, {
      statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
      code: "KPI_INVALID_HISTORICAL_CONTEXT",
    });
  }

  private parseDate(value: string): Date {
    if (
      typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value)
    ) {
      this.invalid("Invalid historical context date.");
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

  private validateId(value: number) {
    if (!Number.isSafeInteger(value) || value < 1) {
      this.invalid("Invalid historical identifier.");
    }

    return value;
  }

  private validateText(
    value: string,
    min: number,
    max: number,
    label: string,
  ) {
    if (typeof value !== "string") {
      this.invalid(`Invalid ${label}.`);
    }

    const trimmed = value.trim();

    if (
      trimmed.length < min ||
      trimmed.length > max
    ) {
      this.invalid(`Invalid ${label} length.`);
    }

    return trimmed;
  }

  private conflict(message: string, code: string): never {
    throw new AppError(message, {
      statusCode: HTTP_STATUS.CONFLICT,
      code,
    });
  }

  private auditData(value: object): Prisma.InputJsonObject {
    return JSON.parse(
      JSON.stringify(value),
    ) as Prisma.InputJsonObject;
  }

  validateStoredContext(snapshot: {
    employmentStartDate: Date | null;
    employmentEndDate: Date | null;
    teamSnapshot: unknown;
    permissionSnapshot: unknown;
    scheduleSnapshot: unknown;
    period: {
      startDate: Date;
      endDate: Date;
    };
  }) {
    if (!snapshot.employmentStartDate) {
      this.conflict(
        "Employment data is incomplete.",
        "KPI_EMPLOYMENT_DATA_INCOMPLETE",
      );
    }

    const periodStart =
      snapshot.period.startDate.toISOString().slice(0, 10);

    const periodEnd =
      snapshot.period.endDate.toISOString().slice(0, 10);

    const employmentStart =
      snapshot.employmentStartDate.toISOString().slice(0, 10);

    const employmentEnd =
      snapshot.employmentEndDate?.toISOString().slice(0, 10)
      ?? periodEnd;

    const coverageStart =
      employmentStart > periodStart
        ? employmentStart
        : periodStart;

    const coverageEnd =
      employmentEnd < periodEnd
        ? employmentEnd
        : periodEnd;

    if (
      employmentStart > employmentEnd ||
      coverageStart > coverageEnd
    ) {
      this.conflict(
        "Invalid historical employment coverage.",
        "KPI_EMPLOYMENT_OUTSIDE_PERIOD",
      );
    }

    const readObject = (
      value: unknown,
    ): Record<string, unknown> => {
      if (
        !value ||
        typeof value !== "object" ||
        Array.isArray(value)
      ) {
        this.invalid("Invalid stored historical context.");
      }

      return value as Record<string, unknown>;
    };

    const readContext = (value: unknown) => {
      const context = readObject(value);

      if (
        context.source !== "MANUAL_HISTORICAL" ||
        context.schemaVersion !== 1
      ) {
        this.conflict(
          "Manual historical context is required.",
          "KPI_HISTORICAL_CONTEXT_REQUIRED",
        );
      }

      if (
        context.coverageStart !== coverageStart ||
        context.coverageEnd !== coverageEnd
      ) {
        this.conflict(
          "Historical context coverage has changed.",
          "KPI_HISTORICAL_CONTEXT_COVERAGE_MISMATCH",
        );
      }

      if (
        !Array.isArray(context.slices) ||
        context.slices.length === 0 ||
        context.slices.length > 366
      ) {
        this.invalid("Invalid stored context slices.");
      }

      return {
        context,
        slices: context.slices.map(readObject),
      };
    };

    const team = readContext(snapshot.teamSnapshot);

    const permission =
      readContext(snapshot.permissionSnapshot);

    const schedule =
      readContext(snapshot.scheduleSnapshot);

    if (
      team.slices.length !== permission.slices.length ||
      team.slices.length !== schedule.slices.length
    ) {
      this.conflict(
        "Historical context slices do not match.",
        "KPI_HISTORICAL_CONTEXT_MISMATCH",
      );
    }

    for (const key of [
      "capturedAt",
      "recordedById",
      "historicalVerified",
    ]) {
      if (
        team.context[key] !== permission.context[key] ||
        team.context[key] !== schedule.context[key]
      ) {
        this.conflict(
          "Historical context metadata does not match.",
          "KPI_HISTORICAL_CONTEXT_MISMATCH",
        );
      }
    }

    const slices = team.slices.map((item, index) => {
      const permissionSlice = permission.slices[index]!;
      const scheduleSlice = schedule.slices[index]!;

      for (const key of [
        "validFrom",
        "validUntil",
        "evidence",
      ]) {
        if (
          item[key] !== permissionSlice[key] ||
          item[key] !== scheduleSlice[key]
        ) {
          this.conflict(
            "Historical context date ranges do not match.",
            "KPI_HISTORICAL_CONTEXT_MISMATCH",
          );
        }
      }

      return this.validateSlice({
        validFrom: item.validFrom as string,
        validUntil: item.validUntil as string,
        teams: item.teams as KpiHistoricalTeam[],
        permissions:
          permissionSlice.permissions as string[],
        workType:
          scheduleSlice.workType as
            KpiHistoricalContextSlice["workType"],
        workingWeekdays:
          scheduleSlice.workingWeekdays as number[],
        dailyTargetMinutes:
          scheduleSlice.dailyTargetMinutes as number,
        evidence: item.evidence as string,
      });
    });

    const validated = this.validateInput(
      {
        slices,
        reason: "Stored historical context integrity review.",
      },
      coverageStart,
      coverageEnd,
    );

    if (!validated.hasFullCoverage) {
      this.conflict(
        "Historical context has missing dates.",
        "KPI_HISTORICAL_CONTEXT_INCOMPLETE",
      );
    }

    return {
      ...validated,
      coverageStart,
      coverageEnd,
      teamSnapshot: team.context,
      permissionSnapshot: permission.context,
      scheduleSnapshot: schedule.context,
    };
  }


  async verifyContext(
    actorId: number,
    snapshotId: number,
    verificationNote: string,
    expectedUpdatedAt: string,
  ) {
    this.validateId(snapshotId);

    const note = this.validateText(
      verificationNote,
      10,
      2000,
      "verification note",
    );

    if (typeof expectedUpdatedAt !== "string") {
      this.invalid("Historical record version is required.");
    }

    const expectedVersion = new Date(expectedUpdatedAt);

    if (
      !Number.isFinite(expectedVersion.getTime()) ||
      expectedVersion.toISOString() !== expectedUpdatedAt
    ) {
      this.invalid("Invalid historical record version.");
    }

    return prisma.$transaction(async (tx) => {
      await kpiAccessService.assertPermission(
        tx,
        actorId,
        "kpi:verify",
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

      if (
        snapshot.updatedAt.getTime() !==
        expectedVersion.getTime()
      ) {
        this.conflict(
          "Historical context version is outdated.",
          "KPI_CORRECTION_CONFLICT",
        );
      }

      if (snapshot.verificationStatus !== "VERIFIED") {
        this.conflict(
          "Personnel snapshot must be verified first.",
          "KPI_SNAPSHOT_NOT_VERIFIED",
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

      const validated =
        this.validateStoredContext(snapshot);

      if (
        validated.teamSnapshot.historicalVerified === true ||
        validated.permissionSnapshot.historicalVerified === true ||
        validated.scheduleSnapshot.historicalVerified === true
      ) {
        this.conflict(
          "Historical context is already verified.",
          "KPI_ALREADY_VERIFIED",
        );
      }

      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Europe/Istanbul",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());

      if (validated.coverageEnd >= today) {
        this.conflict(
          "Historical coverage period is not completed.",
          "KPI_HISTORICAL_CONTEXT_NOT_COMPLETED",
        );
      }

      const verification = {
        historicalVerified: true,
        historicalVerifiedById: actorId,
        historicalVerifiedAt: new Date().toISOString(),
        historicalVerificationNote: note,
      };

      const result =
        await tx.kpiPersonnelSnapshot.updateMany({
          where: {
            id: snapshotId,
            updatedAt: expectedVersion,
            verificationStatus: "VERIFIED",
          },
          data: {
            teamSnapshot: this.auditData({
              ...validated.teamSnapshot,
              ...verification,
            }),
            permissionSnapshot: this.auditData({
              ...validated.permissionSnapshot,
              ...verification,
            }),
            scheduleSnapshot: this.auditData({
              ...validated.scheduleSnapshot,
              ...verification,
            }),
          },
        });

      if (result.count !== 1) {
        this.conflict(
          "Historical context changed during verification.",
          "KPI_VERIFICATION_CONFLICT",
        );
      }

      return tx.kpiPersonnelSnapshot.findUniqueOrThrow({
        where: { id: snapshotId },
      });

    }, {
      isolationLevel: "Serializable",
    });
  }


  async savePending(
    actorId: number,
    snapshotId: number,
    input: KpiHistoricalContextInput,
    expectedUpdatedAt: string,
  ) {
    this.validateId(snapshotId);

    if (typeof expectedUpdatedAt !== "string") {
      this.invalid("Historical record version is required.");
    }

    const expectedVersion = new Date(expectedUpdatedAt);

    if (
      !Number.isFinite(expectedVersion.getTime()) ||
      expectedVersion.toISOString() !== expectedUpdatedAt
    ) {
      this.invalid("Invalid historical record version.");
    }

    return prisma.$transaction(async (tx) => {
      await kpiAccessService.assertPermission(
        tx,
        actorId,
        "kpi:manage",
      );

      await kpiAccessService.assertPermission(
        tx,
        actorId,
        "kpi:verify",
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

      if (
        snapshot.updatedAt.getTime() !==
        expectedVersion.getTime()
      ) {
        this.conflict(
          "Historical context version is outdated.",
          "KPI_CORRECTION_CONFLICT",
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

      if (!snapshot.employmentStartDate) {
        this.conflict(
          "Employment start date must be established first.",
          "KPI_EMPLOYMENT_DATA_INCOMPLETE",
        );
      }

      const periodStart =
        snapshot.period.startDate.toISOString().slice(0, 10);

      const periodEnd =
        snapshot.period.endDate.toISOString().slice(0, 10);

      const employmentStart =
        snapshot.employmentStartDate.toISOString().slice(0, 10);

      const employmentEnd =
        snapshot.employmentEndDate?.toISOString().slice(0, 10)
        ?? periodEnd;

      const coverageStart =
        employmentStart > periodStart
          ? employmentStart
          : periodStart;

      const coverageEnd =
        employmentEnd < periodEnd
          ? employmentEnd
          : periodEnd;

      if (coverageStart > coverageEnd) {
        this.conflict(
          "Employment does not overlap KPI period.",
          "KPI_EMPLOYMENT_OUTSIDE_PERIOD",
        );
      }

      const validated = this.validateInput(
        input,
        coverageStart,
        coverageEnd,
      );

      const capturedAt = new Date().toISOString();

      const common = {
        schemaVersion: 1,
        source: "MANUAL_HISTORICAL",
        capturedAt,
        recordedById: actorId,
        historicalVerified: false,
        coverageStart,
        coverageEnd,
        coveredDayCount: validated.coveredDayCount,
        missingDates: validated.missingDates,
        hasFullCoverage: validated.hasFullCoverage,
      };

      const teamSnapshot = {
        ...common,
        slices: validated.slices.map((slice) => ({
          validFrom: slice.validFrom,
          validUntil: slice.validUntil,
          teams: slice.teams,
          evidence: slice.evidence,
        })),
      };

      const permissionSnapshot = {
        ...common,
        slices: validated.slices.map((slice) => ({
          validFrom: slice.validFrom,
          validUntil: slice.validUntil,
          permissions: slice.permissions,
          evidence: slice.evidence,
        })),
      };

      const scheduleSnapshot = {
        ...common,
        slices: validated.slices.map((slice) => ({
          validFrom: slice.validFrom,
          validUntil: slice.validUntil,
          workType: slice.workType,
          workingWeekdays: slice.workingWeekdays,
          dailyTargetMinutes: slice.dailyTargetMinutes,
          evidence: slice.evidence,
        })),
      };

      const reset = {
        verificationStatus: "PENDING" as const,
        verifiedById: null,
        verifiedAt: null,
        verificationNote:
          "Historical context changed. Reverification required.",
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

      const {
        period: _period,
        ...beforeSnapshot
      } = snapshot;

      const result =
        await tx.kpiPersonnelSnapshot.updateMany({
          where: {
            id: snapshotId,
            updatedAt: expectedVersion,
          },
          data: {
            teamSnapshot,
            permissionSnapshot,
            scheduleSnapshot,
            ...reset,
          },
        });

      if (result.count !== 1) {
        this.conflict(
          "Historical context changed during correction.",
          "KPI_CORRECTION_CONFLICT",
        );
      }

      const updated =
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
          afterData: this.auditData(updated),
          reason: validated.reason,
        },
      });

      for (const obligation of obligations) {
        const changed = await tx.kpiObligation.update({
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
            afterData: this.auditData(changed),
            reason: validated.reason,
          },
        });
      }

      for (const day of workDays) {
        const changed = await tx.kpiWorkDay.update({
          where: { id: day.id },
          data: reset,
        });

        await tx.kpiHistoricalChange.create({
          data: {
            snapshotId,
            actorId,
            entityType: "WORK_DAY",
            entityId: day.id,
            action: "VERIFICATION_REVOKED",
            beforeData: this.auditData(day),
            afterData: this.auditData(changed),
            reason: validated.reason,
          },
        });
      }

      return {
        snapshot: updated,
        coveredDayCount: validated.coveredDayCount,
        missingDates: validated.missingDates,
        hasFullCoverage: validated.hasFullCoverage,
        revokedObligationCount: obligations.length,
        revokedWorkDayCount: workDays.length,
        requiresReverification: true,
      };

    }, {
      isolationLevel: "Serializable",
    });
  }


  validateSlice(input: KpiHistoricalContextSlice) {
    if (!input || typeof input !== "object") {
      this.invalid("Invalid historical context slice.");
    }

    const from = this.parseDate(input.validFrom);
    const until = this.parseDate(input.validUntil);

    if (from > until) {
      this.invalid("Reversed historical date range.");
    }

    if (
      !Array.isArray(input.teams) ||
      input.teams.length > 100
    ) {
      this.invalid("Invalid historical team list.");
    }

    const teamIds = new Set<number>();

    const teams = input.teams.map((team) => {
      if (!team || typeof team !== "object") {
        this.invalid("Invalid historical team.");
      }

      const id = this.validateId(team.id);

      if (teamIds.has(id)) {
        this.invalid("Duplicate historical team.");
      }

      teamIds.add(id);

      return {
        id,
        name: this.validateText(
          team.name, 1, 200, "team name",
        ),
        managerId: this.validateId(team.managerId),
      };
    }).sort((a, b) => a.id - b.id);

    if (
      !Array.isArray(input.permissions) ||
      input.permissions.length > 1000
    ) {
      this.invalid("Invalid historical permission list.");
    }

    const knownPermissions =
      new Set<string>(PERMISSIONS);

    const permissionSet = new Set<string>();

    for (const permission of input.permissions) {
      if (
        typeof permission !== "string" ||
        !knownPermissions.has(permission)
      ) {
        this.invalid("Unknown historical permission.");
      }

      if (permissionSet.has(permission)) {
        this.invalid("Duplicate historical permission.");
      }

      permissionSet.add(permission);
    }

    if (
      !["FULL_TIME", "PART_TIME", "CONSULTANT"]
        .includes(input.workType)
    ) {
      this.invalid("Invalid historical work type.");
    }

    if (!Array.isArray(input.workingWeekdays)) {
      this.invalid("Invalid working weekdays.");
    }

    const weekdays = new Set<number>();

    for (const weekday of input.workingWeekdays) {
      if (
        !Number.isInteger(weekday) ||
        weekday < 0 ||
        weekday > 6
      ) {
        this.invalid("Invalid working weekday.");
      }

      if (weekdays.has(weekday)) {
        this.invalid("Duplicate working weekday.");
      }

      weekdays.add(weekday);
    }

    if (
      !Number.isInteger(input.dailyTargetMinutes) ||
      input.dailyTargetMinutes < 0 ||
      input.dailyTargetMinutes > 1440
    ) {
      this.invalid("Invalid historical daily target.");
    }

    if (
      (weekdays.size === 0 &&
        input.dailyTargetMinutes !== 0) ||
      (weekdays.size > 0 &&
        input.dailyTargetMinutes === 0)
    ) {
      this.invalid(
        "Working weekdays and daily target are inconsistent.",
      );
    }

    const evidence = this.validateText(
      input.evidence,
      10,
      2000,
      "historical evidence",
    );

    return {
      validFrom: input.validFrom,
      validUntil: input.validUntil,
      teams,
      permissions: [...permissionSet].sort(),
      workType: input.workType,
      workingWeekdays:
        [...weekdays].sort((a, b) => a - b),
      dailyTargetMinutes: input.dailyTargetMinutes,
      evidence,
    };
  }

  validateInput(
    input: KpiHistoricalContextInput,
    periodStart: string,
    periodEnd: string,
  ) {
    if (!input || typeof input !== "object") {
      this.invalid("Invalid historical context input.");
    }

    const from = this.parseDate(periodStart);
    const until = this.parseDate(periodEnd);

    if (from > until) {
      this.invalid("Invalid KPI period.");
    }

    const reason = this.validateText(
      input.reason,
      10,
      2000,
      "correction reason",
    );

    if (
      !Array.isArray(input.slices) ||
      input.slices.length === 0 ||
      input.slices.length > 366
    ) {
      this.invalid("Invalid historical context slice count.");
    }

    const slices = input.slices
      .map((slice) => this.validateSlice(slice))
      .sort((a, b) =>
        a.validFrom.localeCompare(b.validFrom),
      );

    for (let i = 0; i < slices.length; i++) {
      const current = slices[i]!;

      if (
        current.validFrom < periodStart ||
        current.validUntil > periodEnd
      ) {
        this.invalid(
          "Historical context is outside the KPI period.",
        );
      }

      const previous = slices[i - 1];

      if (
        previous &&
        previous.validUntil >= current.validFrom
      ) {
        this.invalid(
          "Overlapping historical context ranges.",
        );
      }
    }

    const coveredDates = new Set<string>();

    for (const slice of slices) {
      const date = this.parseDate(slice.validFrom);
      const end = this.parseDate(slice.validUntil);

      while (date <= end) {
        coveredDates.add(
          date.toISOString().slice(0, 10),
        );

        date.setUTCDate(date.getUTCDate() + 1);
      }
    }

    const missingDates: string[] = [];

    const cursor = new Date(from.getTime());

    while (cursor <= until) {
      const date = cursor.toISOString().slice(0, 10);

      if (!coveredDates.has(date)) {
        missingDates.push(date);
      }

      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    return {
      slices,
      reason,
      coveredDayCount: coveredDates.size,
      missingDates,
      hasFullCoverage: missingDates.length === 0,
    };
  }
}

export const kpiHistoricalContextService =
  new KpiHistoricalContextService();