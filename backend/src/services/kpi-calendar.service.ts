import { LEAVE_HOLIDAYS } from "../constants/leave-holidays.js";
import {
  SCHEDULED_BREAKS,
  DAILY_TARGET_MINUTES,
} from "./pdks.service.js";

export interface KpiCalendarLeave {
  startDate: string;
  endDate: string;
  period: "FULL_DAY" | "MORNING" | "AFTERNOON" | "HOURS";
  startTime?: string | null;
  endTime?: string | null;
}

export interface KpiCalendarInput {
  date: string;
  today: string;
  employmentStart: string | null;
  employmentEnd: string | null;
  workingWeekdays: number[];
  dailyTargetMinutes: number;
  leaves: KpiCalendarLeave[];
}

export class KpiCalendarService {
  private timeToMinutes(value?: string | null): number {
    if (value === "24:00") return 1440;

    if (!value || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
      throw new Error("Invalid leave time.");
    }

    const [hour, minute] = value.split(":").map(Number);

    return hour * 60 + minute;
  }

  calculateDay(input: KpiCalendarInput) {
    const { date, today } = input;

    const excluded = (reason: string) => ({
      date,
      expectedMinutes: 0,
      isEvaluable: false,
      exclusionReason: reason,
    });

    const day = new Date(`${date}T00:00:00Z`);

    if (
      !Number.isFinite(day.getTime()) ||
      day.toISOString().slice(0, 10) !== date
    ) {
      throw new Error("Invalid calendar date.");
    }

    if (date >= today) {
      return excluded("DAY_NOT_COMPLETED");
    }

    if (!input.employmentStart) {
      return excluded("EMPLOYMENT_START_UNKNOWN");
    }

    if (date < input.employmentStart) {
      return excluded("BEFORE_EMPLOYMENT");
    }

    if (input.employmentEnd && date > input.employmentEnd) {
      return excluded("AFTER_EMPLOYMENT");
    }

    if (!input.workingWeekdays.includes(day.getUTCDay())) {
      return excluded("NON_WORKING_DAY");
    }

    if (!["2026", "2027"].includes(date.slice(0, 4))) {
      return excluded("HOLIDAY_CALENDAR_NOT_VERIFIED");
    }

    const holiday = LEAVE_HOLIDAYS.get(date);

    if (holiday && !holiday.half) {
      return excluded("PUBLIC_HOLIDAY");
    }

    if (input.dailyTargetMinutes !== DAILY_TARGET_MINUTES) {
      return excluded("CUSTOM_SCHEDULE_REQUIRES_REVIEW");
    }

    const ranges: Array<[number, number]> = [];

    if (holiday?.half) {
      ranges.push([780, 1440]);
    }

    for (const leave of input.leaves) {
      if (date < leave.startDate || date > leave.endDate) {
        continue;
      }

      switch (leave.period) {
        case "FULL_DAY":
          ranges.push([0, 1440]);
          break;
        case "MORNING":
          ranges.push([0, 780]);
          break;
        case "AFTERNOON":
          ranges.push([780, 1440]);
          break;
        case "HOURS": {
          const from = this.timeToMinutes(leave.startTime);
          const to = this.timeToMinutes(leave.endTime);

          if (from >= to) {
            throw new Error("Invalid leave interval.");
          }

          ranges.push([from, to]);
          break;
        }
      }
    }

    let excludedMinutes = 0;

    const workStart = 8 * 60 + 30;
    const workEnd = 18 * 60 + 15;

    for (let minute = workStart; minute < workEnd; minute++) {
      const isBreak = SCHEDULED_BREAKS.some(
        ([from, to]) => minute >= from && minute < to,
      );

      const isExcluded = ranges.some(
        ([from, to]) => minute >= from && minute < to,
      );

      if (!isBreak && isExcluded) {
        excludedMinutes++;
      }
    }

    const expectedMinutes = Math.max(
      0,
      input.dailyTargetMinutes - excludedMinutes,
    );

    return {
      date,
      expectedMinutes,
      isEvaluable: expectedMinutes > 0,
      exclusionReason:
        expectedMinutes === 0 ? "NO_WORK_OBLIGATION" : undefined,
      excludedMinutes,
      isHalfHoliday: holiday?.half === true,
    };
  }
}

export const kpiCalendarService = new KpiCalendarService();