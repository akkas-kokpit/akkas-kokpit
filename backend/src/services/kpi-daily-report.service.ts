export interface KpiDailyReportDay {
  date: string;
  isRequired: boolean;
  isEvaluable: boolean;
  submittedReportCount: number;
  draftReportCount: number;
  exclusionReason?: string;
}

export class KpiDailyReportService {
  calculate(days: KpiDailyReportDay[]) {
    const dates = new Set<string>();

    let expectedDays = 0;
    let submittedDays = 0;
    let missingDays = 0;
    let draftOnlyDays = 0;
    let excludedDays = 0;
    let observedSubmittedReports = 0;

    const details = days.map((day) => {
      if (dates.has(day.date)) {
        throw new Error(`Duplicate report date: ${day.date}`);
      }

      dates.add(day.date);

      for (const value of [
        day.submittedReportCount,
        day.draftReportCount,
      ]) {
        if (!Number.isSafeInteger(value) || value < 0) {
          throw new Error(`Invalid report count: ${day.date}`);
        }
      }

      observedSubmittedReports += day.submittedReportCount;

      const applicable =
        day.isRequired && day.isEvaluable;

      if (!applicable) {
        excludedDays++;

        return {
          ...day,
          isApplicable: false,
          completed: null,
          status: "EXCLUDED" as const,
        };
      }

      expectedDays++;

      if (day.submittedReportCount > 0) {
        submittedDays++;

        return {
          ...day,
          isApplicable: true,
          completed: true,
          status: "SUBMITTED" as const,
        };
      }

      missingDays++;

      if (day.draftReportCount > 0) {
        draftOnlyDays++;
      }

      return {
        ...day,
        isApplicable: true,
        completed: false,
        status: day.draftReportCount > 0
          ? "DRAFT_ONLY" as const
          : "MISSING" as const,
      };
    });

    const submissionRate = expectedDays > 0
      ? Math.round(
          (submittedDays / expectedDays) * 1000000
        ) / 10000
      : null;

    return {
      expectedDays,
      submittedDays,
      missingDays:
        expectedDays > 0 ? missingDays : null,
      draftOnlyDays,
      excludedDays,
      observedSubmittedReports,
      submissionRate,
      metrics: {
        DAILY_REPORT_SUBMISSION_RATE: submissionRate,
        DAILY_REPORT_MISSING_DAYS:
          expectedDays > 0 ? missingDays : null,
      },
      days: details,
    };
  }
}

export const kpiDailyReportService =
  new KpiDailyReportService();