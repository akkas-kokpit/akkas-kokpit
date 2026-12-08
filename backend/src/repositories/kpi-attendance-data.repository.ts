import { prisma } from "../config/env.js";
import { getDayRange } from "../services/pdks.service.js";

export class KpiAttendanceDataRepository {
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
      throw new Error("Invalid attendance date range.");
    }

    const rangeDays =
      (end.getTime() - start.getTime()) / 86_400_000;

    if (rangeDays > 366) {
      throw new Error("Attendance range exceeds 366 days.");
    }

    const leaveStart = new Date(`${startDate}T00:00:00Z`);
    const leaveEnd = new Date(`${endDate}T00:00:00Z`);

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
              userId: true,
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
              startDate: { lte: leaveEnd },
              endDate: { gte: leaveStart },
            },
            select: {
              id: true,
              startDate: true,
              endDate: true,
              period: true,
              startTime: true,
              endTime: true,
              attendanceStatus: true,
              attendanceCheckedAt: true,
              attendanceResolvedAt: true,
            },
            orderBy: [
              { startDate: "asc" },
              { id: "asc" },
            ],
          });

      const sessions = await tx.pdksWorkSession.findMany({
            where: {
              userId,
              startedAt: { lt: end },
              OR: [
                { endedAt: null },
                { endedAt: { gt: start } },
              ],
            },
            select: {
              id: true,
              userId: true,
              startedAt: true,
              endedAt: true,
              status: true,
              endedAutomatically: true,
              overtimeRequest: {
                select: {
                  id: true,
                  date: true,
                  status: true,
                },
              },
              events: {
                select: {
                  id: true,
                  type: true,
                  occurredAt: true,
                },
                orderBy: [
                  { occurredAt: "asc" },
                  { id: "asc" },
                ],
              },
            },
            orderBy: [
              { startedAt: "asc" },
              { id: "asc" },
            ],
          });

      return {
        user,
        profile,
        schedule,
        leaves,
        sessions,
        startDate,
        endDate,
      };
    }, {
      isolationLevel: "RepeatableRead",
    });
  }
}

export const kpiAttendanceDataRepository =
  new KpiAttendanceDataRepository();