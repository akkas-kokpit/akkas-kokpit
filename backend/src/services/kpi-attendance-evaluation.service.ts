import {
  kpiAttendanceDataRepository,
} from "../repositories/kpi-attendance-data.repository.js";
import { kpiCalendarService } from "./kpi-calendar.service.js";
import {
  kpiAttendanceService,
  type KpiAttendanceDay,
} from "./kpi-attendance.service.js";
import {
  calculateSession,
  getDayRange,
  getIstanbulDate,
} from "./pdks.service.js";

export class KpiAttendanceEvaluationService {
  async evaluate(
    userId: number,
    startDate: string,
    endDate: string,
  ) {
    const data =
      await kpiAttendanceDataRepository.getEmployeeData(
        userId, startDate, endDate,
      );

    const now = new Date();
    const today = getIstanbulDate(now);

    const toDate = (value: Date | null | undefined) =>
      value?.toISOString().slice(0, 10) ?? null;

    const employmentStart = toDate(
      data.profile?.actualStartDate ??
      data.profile?.officialStartDate,
    );

    const employmentEnd = toDate(data.profile?.leaveDate);
    const days: KpiAttendanceDay[] = [];
    const reviewDates: Array<{
      date: string;
      reason: string;
    }> = [];

    let observedNormalSeconds = 0;
    let observedOvertimeSeconds = 0;

    const cursor = new Date(`${startDate}T00:00:00Z`);

    while (cursor.toISOString().slice(0, 10) <= endDate) {
      const date = cursor.toISOString().slice(0, 10);
      cursor.setUTCDate(cursor.getUTCDate() + 1);

      const { start, end } = getDayRange(date);

      const sessions = data.sessions.filter(
        (session) =>
          session.startedAt < end &&
          (session.endedAt === null ||
            session.endedAt > start),
      );

      const dailyLeaves = data.leaves.filter(
        (leave) =>
          toDate(leave.startDate)! <= date &&
          toDate(leave.endDate)! >= date,
      );

      const leaves = dailyLeaves
        .filter((leave) => leave.attendanceStatus !== "WORKED")
        .map((leave) => ({
          startDate: toDate(leave.startDate)!,
          endDate: toDate(leave.endDate)!,
          period: leave.period,
          startTime: leave.startTime,
          endTime: leave.endTime,
        }));

      let normalNetSeconds = 0;
      let overtimeSeconds = 0;
      let reviewReason: string | undefined;
      let previousEnd = 0;

      if (date < today) {
        for (const session of sessions) {
          if (
            session.status !== "COMPLETED" ||
            !session.endedAt
          ) {
            reviewReason = "UNFINISHED_SESSION";
            continue;
          }

          if (
            session.endedAt <= session.startedAt ||
            session.endedAt > now
          ) {
            reviewReason = "INVALID_SESSION";
            continue;
          }

          const from = Math.max(
            start.getTime(),
            session.startedAt.getTime(),
          );

          const to = Math.min(
            end.getTime(),
            session.endedAt.getTime(),
          );

          if (from < previousEnd) {
            reviewReason = "OVERLAPPING_SESSIONS";
            continue;
          }

          previousEnd = to;

          const result = calculateSession(
            session, now, start, end,
          );

          if (session.overtimeRequest) {
            if (session.overtimeRequest.status === "APPROVED") {
              overtimeSeconds += result.netSeconds;
            } else {
              reviewReason = "UNAPPROVED_OVERTIME";
            }
          } else {
            normalNetSeconds += result.netSeconds;
          }
        }
      }

      observedNormalSeconds += normalNetSeconds;
      observedOvertimeSeconds += overtimeSeconds;

      if (dailyLeaves.some(
        (leave) => leave.attendanceStatus === "CONFLICT",
      )) {
        reviewReason = "UNRESOLVED_LEAVE_CONFLICT";
      }

      let calendar: ReturnType<
        typeof kpiCalendarService.calculateDay
      >;

      try {
        calendar = kpiCalendarService.calculateDay({
          date,
          today,
          employmentStart,
          employmentEnd,
          workingWeekdays: [1, 2, 3, 4, 5],
          dailyTargetMinutes:
            data.schedule?.dailyTargetMinutes ?? 0,
          leaves,
        });
      } catch {
        calendar = {
          date,
          expectedMinutes: 0,
          isEvaluable: false,
          exclusionReason: "INVALID_CALENDAR_DATA",
        };

        reviewReason =
          reviewReason ?? "INVALID_CALENDAR_DATA";
      }

      if (date < today) {
        if (!employmentStart) {
          reviewReason =
            reviewReason ?? "EMPLOYMENT_START_UNKNOWN";
        }

        if (
          data.profile?.employmentStatus === "LEFT" &&
          !employmentEnd
        ) {
          reviewReason =
            reviewReason ?? "EMPLOYMENT_END_UNKNOWN";
        }

        if (!data.profile?.workType) {
          reviewReason =
            reviewReason ?? "WORK_TYPE_UNKNOWN";
        }

        if (!data.schedule) {
          reviewReason =
            reviewReason ?? "WORK_SCHEDULE_UNKNOWN";
        }

        if (
          data.schedule &&
          getIstanbulDate(data.schedule.updatedAt) > date
        ) {
          reviewReason =
            reviewReason ?? "HISTORICAL_SCHEDULE_UNKNOWN";
        }
      }

      if (reviewReason) {
        reviewDates.push({ date, reason: reviewReason });
      }

      days.push({
        date,
        expectedMinutes: calendar.expectedMinutes,
        normalNetSeconds,
        overtimeSeconds,
        isEvaluable:
          calendar.isEvaluable && !reviewReason,
        exclusionReason:
          reviewReason ?? calendar.exclusionReason,
      });
    }

    const result = kpiAttendanceService.calculate(days);

    return {
      userId,
      startDate,
      endDate,
      preview: true,
      canFinalize: false,
      observedNormalMinutes:
        Math.round(observedNormalSeconds / 60 * 100) / 100,
      observedOvertimeMinutes:
        Math.round(observedOvertimeSeconds / 60 * 100) / 100,
      reviewDates,
      ...result,
    };
  }
}

export const kpiAttendanceEvaluationService =
  new KpiAttendanceEvaluationService();