import { prisma } from "../config/env.js";
import { getDayRange } from "../services/pdks.service.js";

export class KpiCheckupDataRepository {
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
      throw new Error("Invalid checkup date range.");
    }

    const rangeDays =
      (end.getTime() - start.getTime()) / 86_400_000;

    if (rangeDays > 366) {
      throw new Error("Checkup range exceeds 366 days.");
    }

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

      const forms = await tx.checkup.findMany({
        where: {
          createdById: userId,
          createdAt: {
            gte: start,
            lt: end,
          },
        },
        select: {
          id: true,
          createdById: true,
          createdAt: true,
        },
        orderBy: [
          { createdAt: "asc" },
          { id: "asc" },
        ],
      });

      const reportFiles =
        await tx.checkupReportFile.findMany({
          where: {
            createdById: userId,
            createdAt: {
              gte: start,
              lt: end,
            },
          },
          select: {
            id: true,
            checkupId: true,
            kind: true,
            createdById: true,
            createdAt: true,
          },
          orderBy: [
            { createdAt: "asc" },
            { id: "asc" },
          ],
        });

      const approvals =
        await tx.checkupReportApproval.findMany({
          where: {
            approvedById: userId,
            approvedAt: {
              gte: start,
              lt: end,
            },
          },
          select: {
            id: true,
            checkupId: true,
            sourceFileId: true,
            approvedById: true,
            approvedAt: true,
          },
          orderBy: [
            { approvedAt: "asc" },
            { id: "asc" },
          ],
        });

      return {
        user,
        startDate,
        endDate,
        forms,
        reportFiles,
        approvals,
      };
    }, {
      isolationLevel: "RepeatableRead",
    });
  }
}

export const kpiCheckupDataRepository =
  new KpiCheckupDataRepository();