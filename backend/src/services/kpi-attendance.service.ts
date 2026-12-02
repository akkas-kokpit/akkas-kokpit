export interface KpiAttendanceDay {
  date: string;
  expectedMinutes: number;
  normalNetSeconds: number;
  overtimeSeconds: number;
  isEvaluable: boolean;
  exclusionReason?: string;
}

export class KpiAttendanceService {
  private round(value: number) {
    return Math.round(value * 10000) / 10000;
  }

  calculate(days: KpiAttendanceDay[]) {
    const dates = new Set<string>();

    let expectedSeconds = 0;
    let completedSeconds = 0;
    let normalNetSeconds = 0;
    let missingSeconds = 0;
    let overtimeSeconds = 0;
    let expectedDays = 0;
    let attendedDays = 0;

    const details = days.map((day) => {
      if (dates.has(day.date)) {
        throw new Error(`Duplicate attendance date: ${day.date}`);
      }

      dates.add(day.date);

      for (const value of [
        day.expectedMinutes,
        day.normalNetSeconds,
        day.overtimeSeconds,
      ]) {
        if (!Number.isFinite(value) || value < 0) {
          throw new Error(`Invalid attendance value: ${day.date}`);
        }
      }

      const expected = day.expectedMinutes * 60;
      const applicable = day.isEvaluable && expected > 0;

      const completed = applicable
        ? Math.min(expected, day.normalNetSeconds)
        : 0;

      const missing = applicable
        ? Math.max(0, expected - day.normalNetSeconds)
        : 0;

      if (day.isEvaluable) {
        overtimeSeconds += day.overtimeSeconds;
      }

      if (applicable) {
        expectedDays++;
        expectedSeconds += expected;
        completedSeconds += completed;
        normalNetSeconds += day.normalNetSeconds;
        missingSeconds += missing;

        if (day.normalNetSeconds > 0) {
          attendedDays++;
        }
      }

      return {
        ...day,
        isApplicable: applicable,
        completedSeconds: completed,
        missingSeconds: missing,
        completionRate: applicable
          ? this.round((completed / expected) * 100)
          : null,
      };
    });

    const completionRate = expectedSeconds > 0
      ? this.round((completedSeconds / expectedSeconds) * 100)
      : null;

    const participationRate = expectedDays > 0
      ? this.round((attendedDays / expectedDays) * 100)
      : null;

    const missingMinutes = expectedDays > 0
      ? this.round(missingSeconds / 60)
      : null;

    return {
      expectedDays,
      attendedDays,
      absentDays: expectedDays - attendedDays,
      excludedDays: days.length - expectedDays,
      expectedMinutes: this.round(expectedSeconds / 60),
      normalNetMinutes: this.round(normalNetSeconds / 60),
      completedMinutes: this.round(completedSeconds / 60),
      missingMinutes,
      overtimeMinutes: this.round(overtimeSeconds / 60),
      completionRate,
      participationRate,
      metrics: {
        ATTENDANCE_COMPLETION_RATE: completionRate,
        ATTENDANCE_MISSING_MINUTES: missingMinutes,
        ATTENDANCE_PARTICIPATION_RATE: participationRate,
      },
      days: details,
    };
  }
}

export const kpiAttendanceService =
  new KpiAttendanceService();