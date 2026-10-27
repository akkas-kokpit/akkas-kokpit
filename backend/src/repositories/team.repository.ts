import { prisma } from "../config/env.js";

const person = { id: true, firstName: true, lastName: true } as const;

const teamWithPeople = {
  manager: { select: person },
  members: {
    select: { user: { select: person } },
    orderBy: { user: { firstName: "asc" } },
  },
} as const;

export class TeamRepository {
  findAll() {
    return prisma.team.findMany({
      include: teamWithPeople,
      orderBy: { name: "asc" },
    });
  }

  findById(id: number) {
    return prisma.team.findUnique({ where: { id }, include: teamWithPeople });
  }

  /** Verilen id'lerden kaçı aktif kişi */
  countActiveUsers(ids: number[]) {
    return prisma.user.count({ where: { id: { in: ids }, isActive: true } });
  }

  create(data: { name: string; managerId: number; memberIds: number[] }) {
    return prisma.team.create({
      data: {
        name: data.name,
        managerId: data.managerId,
        members: {
          create: data.memberIds.map((userId) => ({ userId })),
        },
      },
      include: teamWithPeople,
    });
  }

  /** Üye listesi verilirse tamamen yenilenir */
  update(
    id: number,
    data: { name?: string; managerId?: number; memberIds?: number[] },
  ) {
    return prisma.$transaction(async (tx) => {
      if (data.memberIds) {
        await tx.teamMember.deleteMany({ where: { teamId: id } });
        await tx.teamMember.createMany({
          data: data.memberIds.map((userId) => ({ teamId: id, userId })),
        });
      }

      return tx.team.update({
        where: { id },
        data: { name: data.name, managerId: data.managerId },
        include: teamWithPeople,
      });
    });
  }

  remove(id: number) {
    return prisma.team.delete({ where: { id } });
  }

  /**
   * Yönetici, ekibin raporlarını okuyabilsin: "work-reports:view" izni
   * rolünden gelmiyorsa kişiye özel olarak açılır. Admin'e gerek yok.
   */
  async ensureReportReader(userId: number) {
    const hasIt = await prisma.user.count({
      where: {
        id: userId,
        OR: [
          { roleAssignments: { some: { role: { isSystem: true } } } },
          {
            roleAssignments: {
              some: {
                role: {
                  permissions: { some: { permission: "work-reports:view" } },
                },
              },
            },
          },
          { extraPermissions: { some: { permission: "work-reports:view" } } },
        ],
      },
    });

    if (hasIt === 0) {
      await prisma.userPermission.create({
        data: { userId, permission: "work-reports:view" },
      });
    }
  }
}
