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