import { prisma } from "../config/env.js";
import { getDayRange } from "../services/pdks.service.js";

export class KpiSalesVisitDataRepository {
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
      throw new Error("Invalid sales visit date range.");
    }

    const rangeDays =
      (end.getTime() - start.getTime()) / 86_400_000;

    if (rangeDays > 366) {
      throw new Error("Sales visit range exceeds 366 days.");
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

      const visits = await tx.salesVisit.findMany({
        where: {
          repId: userId,
          date: {
            gte: from,
            lte: to,
          },
        },
        select: {
          id: true,
          repId: true,
          date: true,
          visitedAt: true,
          meetingType: true,
          createdAt: true,
        },
        orderBy: [
          { date: "asc" },
          { id: "asc" },
        ],
      });

      const visitDays =
        await tx.salesVisitDay.findMany({
          where: {
            userId,
            date: {
              gte: from,
              lte: to,
            },
          },
          select: {
            userId: true,
            date: true,
            status: true,
            submittedAt: true,
          },
          orderBy: {
            date: "asc",
          },
        });

      return {
        user,
        startDate,
        endDate,
        visits,
        visitDays,
      };
    }, {
      isolationLevel: "RepeatableRead",
    });
  }
}

export const kpiSalesVisitDataRepository =
  new KpiSalesVisitDataRepository();