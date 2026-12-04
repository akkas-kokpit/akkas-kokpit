import {
  kpiDailyReportDataRepository,
} from "../repositories/kpi-daily-report-data.repository.js";

import {
  kpiDailyReportService,
  type KpiDailyReportDay,
} from "./kpi-daily-report.service.js";

import {
  getIstanbulDate,
} from "./pdks.service.js";

export class KpiDailyReportEvaluationService {
  async evaluate(
    userId: number,
    startDate: string,
    endDate: string,
    verifiedRequiredDates: readonly string[] = [],
  ) {
    const data =
      await kpiDailyReportDataRepository.getEmployeeData(
        userId,
        startDate,
        endDate,
      );

    const now = new Date();
    const today = getIstanbulDate(now);

    const requiredDates = new Set(verifiedRequiredDates);

    const toDate = (value: Date) =>
      value.toISOString().slice(0, 10);

    const employmentStart =
      data.profile?.actualStartDate ??
      data.profile?.officialStartDate;

    const employmentEnd = data.profile?.leaveDate;

    const days: KpiDailyReportDay[] = [];

    const reviewDates: Array<{
      date: string;
      reason: string;
    }> = [];

    const observedSubmittedDates = new Set<string>();

    let observedDraftReports = 0;
    let lateReportCount = 0;
    let invalidSubmissionCount = 0;

    const cursor = new Date(`${startDate}T00:00:00Z`);

    while (toDate(cursor) <= endDate) {
      const date = toDate(cursor);

      cursor.setUTCDate(cursor.getUTCDate() + 1);

      const reports = data.reports.filter(
        (report) => toDate(report.reportDate) === date,
      );

      const submitted = reports.filter(
        (report) => report.status === "SUBMITTED",
      );

      const drafts = reports.filter(
        (report) => report.status === "DRAFT",
      );

      const validSubmitted = submitted.filter(
        (report) =>
          report.submittedAt !== null &&
          report.submittedAt <= now &&
          getIstanbulDate(report.submittedAt) >= date,
      );

      invalidSubmissionCount +=
        submitted.length - validSubmitted.length;

      observedDraftReports += drafts.length;

      if (validSubmitted.length > 0) {
        observedSubmittedDates.add(date);
      }

      const lateReports = validSubmitted.filter(
        (report) =>
          getIstanbulDate(report.submittedAt!) > date,
      );

      lateReportCount += lateReports.length;

      const leaves = data.leaves.filter(
        (leave) =>
          toDate(leave.startDate) <= date &&
          toDate(leave.endDate) >= date &&
          leave.attendanceStatus !== "WORKED",
      );

      let reason: string | undefined;

      if (date >= today) {
        reason = "DAY_NOT_COMPLETED";
      } else if (!requiredDates.has(date)) {
        reason = "REPORT_OBLIGATION_NOT_VERIFIED";
      } else if (!employmentStart) {
        reason = "EMPLOYMENT_START_UNKNOWN";
      } else if (date < toDate(employmentStart)) {
        reason = "BEFORE_EMPLOYMENT";
      } else if (
        employmentEnd && date > toDate(employmentEnd)
      ) {
        reason = "AFTER_EMPLOYMENT";
      } else if (
        data.profile?.employmentStatus === "LEFT" &&
        !employmentEnd
      ) {
        reason = "EMPLOYMENT_END_UNKNOWN";
      } else if (
        leaves.some(
          (leave) => leave.attendanceStatus === "CONFLICT",
        )
      ) {
        reason = "UNRESOLVED_LEAVE_CONFLICT";
      } else if (
        leaves.some(
          (leave) => leave.period === "FULL_DAY",
        )
      ) {
        reason = "FULL_DAY_LEAVE";
      } else if (leaves.length > 0) {
        reason = "PARTIAL_LEAVE_POLICY_NOT_VERIFIED";
      } else if (
        submitted.length !== validSubmitted.length
      ) {
        reason = "INVALID_SUBMISSION_DATA";
      } else if (
        lateReports.length > 0 &&
        lateReports.length === validSubmitted.length
      ) {
        reason = "LATE_SUBMISSION_POLICY_NOT_VERIFIED";
      }

      if (reason) {
        reviewDates.push({ date, reason });
      }

      days.push({
        date,
        isRequired: requiredDates.has(date),
        isEvaluable: !reason,
        submittedReportCount: validSubmitted.length,
        draftReportCount: drafts.length,
        exclusionReason: reason,
      });
    }

    const result =
      kpiDailyReportService.calculate(days);

    return {
      userId,
      startDate,
      endDate,
      preview: true,
      canFinalize: false,
      observedSubmittedDays:
        observedSubmittedDates.size,
      observedDraftReports,
      lateReportCount,
      invalidSubmissionCount,
      reviewDates,
      ...result,
    };
  }
}

export const kpiDailyReportEvaluationService =
  new KpiDailyReportEvaluationService();