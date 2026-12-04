import { LEAVE_HOLIDAYS } from "../constants/leave-holidays.js";

import {
  kpiCalendarService,
  type KpiCalendarLeave,
} from "./kpi-calendar.service.js";

import {
  type KpiHistoricalContextSlice,
} from "./kpi-historical-context.service.js";

import {
  type KpiWorkDayInput,
} from "./kpi-work-day.service.js";

import {
  DAILY_TARGET_MINUTES,
} from "./pdks.service.js";

export interface KpiPlannerLeave extends KpiCalendarLeave {
  id: number;
  decision: "APPLY" | "WORKED" | "REVIEW";
}

export interface KpiWorkDayPlannerInput {
  date: string;
  today: string;
  employmentStart: string | null;
  employmentEnd: string | null;
  context: KpiHistoricalContextSlice | null;
  attendanceObligation: boolean | null;
  reportObligation: boolean | null;
  leaves: KpiPlannerLeave[];
}

export class KpiWorkDayPlannerService {
  private parseDate(value: string): Date {
    if (
      typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value)
    ) {
      throw new Error("Invalid planner date format.");
    }

    const date = new Date(`${value}T00:00:00Z`);

    if (
      !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== value
    ) {
      throw new Error("Invalid planner calendar date.");
    }

    return date;
  }

  planDay(input: KpiWorkDayPlannerInput) {
    const date = this.parseDate(input.date);

    this.parseDate(input.today);

    if (input.employmentStart !== null) {
      this.parseDate(input.employmentStart);
    }

    if (input.employmentEnd !== null) {
      this.parseDate(input.employmentEnd);
    }

    if (
      input.employmentStart &&
      input.employmentEnd &&
      input.employmentStart > input.employmentEnd
    ) {
      throw new Error("Invalid employment date range.");
    }

    for (const flag of [
      input.attendanceObligation,
      input.reportObligation,
    ]) {
      if (flag !== null && typeof flag !== "boolean") {
        throw new Error("Invalid planner obligation.");
      }
    }

    const reviewReasons: string[] = [];

    let attendanceRequired: boolean | null = null;
    let expectedMinutes: number | null = null;
    let dailyReportRequired: boolean | null = null;

    const finish = (
      reason?: string,
    ) => {
      const reasons = [...new Set([
        ...reviewReasons,
        ...(reason ? [reason] : []),
      ])];

      const proposal: KpiWorkDayInput = {
        date: input.date,
        attendanceRequired,
        expectedMinutes,
        dailyReportRequired,
        exclusionReason:
          reasons.length > 0
            ? reasons.join("; ")
            : null,
      };

      return {
        proposal,
        reviewReasons: reasons,
        requiresReview:
          attendanceRequired === null ||
          dailyReportRequired === null,
        verificationStatus: "PENDING" as const,
      };
    };

    const nonWorkingDay = (reason: string) => {
      attendanceRequired = false;
      expectedMinutes = 0;

      // An explicit report obligation on a non-working
      // day must be reviewed rather than silently removed.
      dailyReportRequired =
        input.reportObligation === true ? null : false;

      if (input.reportObligation === true) {
        reviewReasons.push(
          "REPORT_ON_NON_WORKING_DAY_REQUIRES_REVIEW",
        );
      }

      return finish(reason);
    };

    if (input.date >= input.today) {
      return finish("DAY_NOT_COMPLETED");
    }

    if (!input.employmentStart) {
      return finish("EMPLOYMENT_START_UNKNOWN");
    }

    if (input.date < input.employmentStart) {
      attendanceRequired = false;
      expectedMinutes = 0;
      dailyReportRequired = false;

      return finish("BEFORE_EMPLOYMENT");
    }

    if (
      input.employmentEnd &&
      input.date > input.employmentEnd
    ) {
      attendanceRequired = false;
      expectedMinutes = 0;
      dailyReportRequired = false;

      return finish("AFTER_EMPLOYMENT");
    }

    const context = input.context;

    if (
      !context ||
      input.date < context.validFrom ||
      input.date > context.validUntil
    ) {
      return finish("HISTORICAL_CONTEXT_MISSING");
    }

    const dailyLeaves = input.leaves.filter(
      (leave) =>
        leave.startDate <= input.date &&
        leave.endDate >= input.date,
    );

    if (dailyLeaves.some(
      (leave) =>
        leave.decision !== "APPLY" &&
        leave.decision !== "WORKED",
    )) {
      return finish("UNRESOLVED_LEAVE_CONFLICT");
    }

    const leaves = dailyLeaves.filter(
      (leave) => leave.decision === "APPLY",
    );

    if (
      !context.workingWeekdays.includes(date.getUTCDay())
    ) {
      return nonWorkingDay("NON_WORKING_DAY");
    }

    if (!["2026", "2027"].includes(input.date.slice(0, 4))) {
      return finish("HOLIDAY_CALENDAR_NOT_VERIFIED");
    }

    const holiday = LEAVE_HOLIDAYS.get(input.date);

    if (holiday && !holiday.half) {
      return nonWorkingDay("PUBLIC_HOLIDAY");
    }

    if (leaves.some(
      (leave) => leave.period === "FULL_DAY",
    )) {
      return nonWorkingDay("FULL_DAY_LEAVE");
    }

    let calendarMinutes: number | null = null;

    if (
      context.dailyTargetMinutes ===
      DAILY_TARGET_MINUTES
    ) {
      try {
        const calendar =
          kpiCalendarService.calculateDay({
            date: input.date,
            today: input.today,
            employmentStart: input.employmentStart,
            employmentEnd: input.employmentEnd,
            workingWeekdays: context.workingWeekdays,
            dailyTargetMinutes:
              context.dailyTargetMinutes,
            leaves,
          });

        calendarMinutes = calendar.expectedMinutes;
      } catch {
        return finish("INVALID_CALENDAR_DATA");
      }
    } else if (!holiday?.half && leaves.length === 0) {
      // A verified custom target can be used when
      // no partial holiday or leave deduction is needed.
      calendarMinutes = context.dailyTargetMinutes;
    } else {
      reviewReasons.push(
        "CUSTOM_SCHEDULE_LEAVE_REQUIRES_REVIEW",
      );
    }

    if (calendarMinutes === 0) {
      return nonWorkingDay("NO_WORK_OBLIGATION");
    }

    if (input.attendanceObligation === false) {
      attendanceRequired = false;
      expectedMinutes = 0;

      reviewReasons.push("ATTENDANCE_NOT_REQUIRED");
    } else if (input.attendanceObligation === null) {
      reviewReasons.push(
        "ATTENDANCE_OBLIGATION_NOT_ESTABLISHED",
      );
    } else if (
      !context.permissions.includes("pdks:manage")
    ) {
      reviewReasons.push(
        "ATTENDANCE_PERMISSION_MISMATCH",
      );
    } else if (
      calendarMinutes !== null &&
      Number.isInteger(calendarMinutes) &&
      calendarMinutes > 0 &&
      calendarMinutes <= 1440
    ) {
      attendanceRequired = true;
      expectedMinutes = calendarMinutes;
    }

    if (input.reportObligation === false) {
      dailyReportRequired = false;

      reviewReasons.push("DAILY_REPORT_NOT_REQUIRED");
    } else if (input.reportObligation === null) {
      reviewReasons.push(
        "REPORT_OBLIGATION_NOT_ESTABLISHED",
      );
    } else if (
      !context.permissions.includes("my-report:write")
    ) {
      reviewReasons.push("REPORT_PERMISSION_MISMATCH");
    } else if (
      holiday?.half ||
      leaves.length > 0
    ) {
      reviewReasons.push(
        "PARTIAL_LEAVE_REPORT_POLICY_REQUIRES_REVIEW",
      );
    } else {
      dailyReportRequired = true;
    }

    return finish();
  }
}

export const kpiWorkDayPlannerService =
  new KpiWorkDayPlannerService();