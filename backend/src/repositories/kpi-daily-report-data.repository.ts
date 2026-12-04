import { prisma } from "../config/env.js";
import { getDayRange } from "../services/pdks.service.js";

export class KpiDailyReportDataRepository {
  async getEmployeeData(
    userId: number,
    startDate: string,
    endDate: string,
  ) {
    if (!Number.isSafeInteger(userId) || userId < 1) {
      throw new Error("Invalid user ID.");
    }

    const { start } = getDayRange(startDate);
    const { end } = getDayRange(endDate);

    if (startDate > endDate) {
      throw new Error("Invalid report date range.");
    }

    const rangeDays =
      (end.getTime() - start.getTime()) / 86_400_000;

    if (rangeDays > 366) {
      throw new Error("Report range exceeds 366 days.");
    }

    const from = new Date(`${startDate}T00:00:00Z`);
    const to = new Date(`${endDate}T00:00:00Z`);

    return prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          isActive: true,
        },
      });

      if (!user) {
        throw new Error("Employee not found.");
      }

      const profile = await tx.personnelProfile.findUnique({
        where: { userId },
        select: {
          actualStartDate: true,
          officialStartDate: true,
          leaveDate: true,
          employmentStatus: true,
          workType: true,
        },
      });

      const schedule = await tx.pdksWorkSchedule.findUnique({
        where: { userId },
        select: {
          dailyTargetMinutes: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      const leaves = await tx.userLeave.findMany({
        where: {
          userId,
          status: "APPROVED",
          startDate: { lte: to },
          endDate: { gte: from },
        },
        select: {
          id: true,
          startDate: true,
          endDate: true,
          period: true,
          startTime: true,
          endTime: true,
          attendanceStatus: true,
        },
        orderBy: [
          { startDate: "asc" },
          { id: "asc" },
        ],
      });

      const reports = await tx.dailyReport.findMany({
        where: {
          userId,
          reportDate: {
            gte: from,
            lte: to,
          },
        },
        select: {
          id: true,
          reportDate: true,
          status: true,
          submittedAt: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: [
          { reportDate: "asc" },
          { id: "asc" },
        ],
      });

      return {
        user,
        profile,
        schedule,
        leaves,
        reports,
        startDate,
        endDate,
      };
    }, {
      isolationLevel: "RepeatableRead",
    });
  }
}

export const kpiDailyReportDataRepository =
  new KpiDailyReportDataRepository();