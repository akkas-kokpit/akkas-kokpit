import { prisma } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";

/** Ekibim satırı: kişi, iletişim ve kişi kartındaki kalıcı iş bilgileri */
const memberSelect = {
  id: true,
  firstName: true,
  lastName: true,
  phone: true,
  email: true,
  profile: {
    select: {
      workLocation: true,
      workType: true,
      shiftStartTime: true,
      shiftEndTime: true,
      jobTitle: { select: { nameTr: true } },
    },
  },
} satisfies Prisma.UserSelect;

export type MyTeamPerson = Prisma.UserGetPayload<{ select: typeof memberSelect }>;

export class MyTeamRepository {
  /**
   * Ekipler ve aktif üyeleri (ekip adına, üyeler ada göre).
   * managerId verilirse yalnız o kişinin yönettiği ekipler; verilmezse hepsi (Admin).
   */
  findTeams(managerId: number | null) {
    return prisma.team.findMany({
      where: managerId === null ? {} : { managerId },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        manager: { select: { ...memberSelect, isActive: true } },
        members: {
          where: { user: { isActive: true } },
          orderBy: { user: { firstName: "asc" } },
          select: { user: { select: memberSelect } },
        },
      },
    });
  }

  /** Hiçbir ekibe üye ya da yönetici olmayan aktif kişiler (Admin'in "Ekipsiz" grubu) */
  findPeopleWithoutTeam(): Promise<MyTeamPerson[]> {
    return prisma.user.findMany({
      where: {
        isActive: true,
        teamMemberships: { none: {} },
        managedTeams: { none: {} },
        NOT: { roleAssignments: { some: { role: { isSystem: true } } } },
      },
      select: memberSelect,
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });
  }

  /** Verilen kişilerin bugüne denk gelen onaylı izinleri */
  findLeavesForDay(userIds: number[], day: Date) {
    if (userIds.length === 0) return Promise.resolve([]);
    return prisma.userLeave.findMany({
      where: {
        userId: { in: userIds },
        status: "APPROVED",
        startDate: { lte: day },
        endDate: { gte: day },
      },
      select: {
        userId: true,
        type: true,
        period: true,
        startDate: true,
        endDate: true,
        startTime: true,
        endTime: true,
      },
      orderBy: { createdAt: "asc" },
    });
  }
}
