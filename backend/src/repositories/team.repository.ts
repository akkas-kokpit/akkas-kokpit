import { prisma } from "../config/env.js";
import { permissionHolderWhere } from "../utils/effective-permissions.js";
import type { TeamRoleBlockInput } from "../types/team.js";

const person = { id: true, firstName: true, lastName: true } as const;

const teamWithPeople = {
  manager: { select: person },
  // İşten ayrılmış (pasif) üyeler listede hiç görünmez; ekip bir sonraki
  // kayıtta onları kaydından da siler. Pasif yönetici görünür (yerine yenisi seçilmeli).
  members: {
    where: { user: { isActive: true } },
    select: {
      user: { select: person },
      // Bu üyeye geçmeyen ekip rolleri
      roleBlocks: { select: { roleId: true } },
    },
    orderBy: { user: { firstName: "asc" } },
  },
  roles: {
    select: { role: { select: { id: true, name: true } } },
    orderBy: { role: { name: "asc" } },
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

  /** Verilen kişilerin adı ve aktif olup olmadığı (bulunamayan listede olmaz) */
  findPeopleStatus(ids: number[]) {
    return prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, firstName: true, lastName: true, isActive: true },
    });
  }

  /** Verilen rollerin id ve "sabit (Admin) mi" bilgisi */
  findRoles(ids: number[]) {
    return prisma.role.findMany({
      where: { id: { in: ids } },
      select: { id: true, isSystem: true },
    });
  }

  /** Kişinin Admin rolü var mı */
  async isAdmin(userId: number): Promise<boolean> {
    const count = await prisma.userRoleAssignment.count({
      where: { userId, role: { isSystem: true } },
    });
    return count > 0;
  }

  create(data: {
    name: string;
    managerId: number;
    memberIds: number[];
    roleIds: number[];
    roleBlocks: TeamRoleBlockInput[];
  }) {
    return prisma.$transaction(async (tx) => {
      const team = await tx.team.create({
        data: {
          name: data.name,
          managerId: data.managerId,
          members: {
            create: data.memberIds.map((userId) => ({ userId })),
          },
          roles: {
            create: data.roleIds.map((roleId) => ({ roleId })),
          },
        },
      });
      if (data.roleBlocks.length > 0) {
        await tx.teamMemberRoleBlock.createMany({
          data: data.roleBlocks.map((b) => ({ teamId: team.id, ...b })),
          skipDuplicates: true,
        });
      }
      return tx.team.findUniqueOrThrow({
        where: { id: team.id },
        include: teamWithPeople,
      });
    });
  }

  /**
   * Üye ya da rol listesi verilirse o listeyle eşitlenir: çıkarılanlar
   * silinir, yalnız yeni eklenenler yazılır. Kalanların ekleme tarihi
   * korunur (menüdeki "Yeni" etiketi buna bakar).
   */
  update(
    id: number,
    data: {
      name?: string;
      managerId?: number;
      memberIds?: number[];
      roleIds?: number[];
      /** Verilirse üyeye geçmeyen ekip rolleri bu listeyle eşitlenir */
      roleBlocks?: TeamRoleBlockInput[];
    },
  ) {
    return prisma.$transaction(async (tx) => {
      if (data.memberIds) {
        await tx.teamMember.deleteMany({
          where: { teamId: id, userId: { notIn: data.memberIds } },
        });
        await tx.teamMember.createMany({
          data: data.memberIds.map((userId) => ({ teamId: id, userId })),
          skipDuplicates: true,
        });
      }

      if (data.roleIds) {
        await tx.teamRole.deleteMany({
          where: { teamId: id, roleId: { notIn: data.roleIds } },
        });
        await tx.teamRole.createMany({
          data: data.roleIds.map((roleId) => ({ teamId: id, roleId })),
          skipDuplicates: true,
        });
      }

      // Üyeler ve roller yazıldıktan sonra: ekipten çıkan üyenin / ekipten
      // kaldırılan rolün kayıtları zaten kendiliğinden silinmiştir
      if (data.roleBlocks) {
        const keep = data.roleBlocks;
        await tx.teamMemberRoleBlock.deleteMany({
          where: {
            teamId: id,
            NOT: { OR: keep.length ? keep.map((b) => ({ userId: b.userId, roleId: b.roleId })) : [{ userId: -1 }] },
          },
        });
        if (keep.length > 0) {
          await tx.teamMemberRoleBlock.createMany({
            data: keep.map((b) => ({ teamId: id, ...b })),
            skipDuplicates: true,
          });
        }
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
          ...permissionHolderWhere("work-reports:view"),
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
