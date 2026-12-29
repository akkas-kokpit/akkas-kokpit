import { prisma } from "../config/env.js";
import type { UserRole } from "../generated/prisma/client.js";

const roleWithDetails = {
  permissions: { select: { permission: true } },
  // Kişi sayısı: yalnız aktif kişiler (işten ayrılanlar sayılmaz)
  _count: {
    select: { users: { where: { user: { isActive: true } } }, teams: true },
  },
} as const;

/** Bir ekibin adı ve rolleri (kişinin ekipten gelen rolleri için) */
const TEAM_ROLE_IDS = {
  id: true,
  name: true,
  roles: { select: { roleId: true } },
} as const;

export class RoleRepository {
  /**
   * "Günlük Çalışma Raporları" sayfasını izin olmadan açabilen kişiler:
   * ekip yöneticileri ve kendisine gönderilmiş (taslak değil) raporu olanlar.
   * userIds verilirse yalnızca o kişilere bakılır.
   */
  async findInboxAccessSources(userIds?: number[]) {
    const [teams, received] = await Promise.all([
      prisma.team.findMany({
        ...(userIds ? { where: { managerId: { in: userIds } } } : {}),
        select: { managerId: true },
        distinct: ["managerId"],
      }),
      prisma.reportRecipient.findMany({
        where: {
          report: { status: "SUBMITTED" },
          ...(userIds ? { userId: { in: userIds } } : {}),
        },
        select: { userId: true },
        distinct: ["userId"],
      }),
    ]);

    return {
      managerIds: new Set(
        teams
          .map((team) => team.managerId)
          .filter((id): id is number => typeof id === "number"),
      ),
      receivedIds: new Set(received.map((item) => item.userId)),
    };
  }

  findAll() {
    return prisma.role.findMany({
      include: roleWithDetails,
      // Sabit roller (Admin) en üstte, diğerleri ada göre
      orderBy: [{ isSystem: "desc" }, { name: "asc" }],
    });
  }

  findById(id: number) {
    return prisma.role.findUnique({
      where: { id },
      include: roleWithDetails,
    });
  }

  findManyByIds(ids: number[]) {
    return prisma.role.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, isSystem: true },
    });
  }

  create(name: string, permissions: string[]) {
    return prisma.role.create({
      data: {
        name,
        permissions: {
          create: permissions.map((permission) => ({ permission })),
        },
      },
      include: roleWithDetails,
    });
  }

  /**
   * Adı ve/veya izin listesini değiştirir. İzinler verilirse liste bununla
   * eşitlenir: çıkarılanlar silinir, yalnız yeni eklenenler yazılır. Mevcut
   * izinler silinip yeniden yazılmaz; verilme tarihleri (menüdeki "Yeni") korunur.
   */
  update(id: number, data: { name?: string; permissions?: string[] }) {
    return prisma.$transaction(async (tx) => {
      if (data.permissions) {
        const wanted = [...new Set(data.permissions)];
        await tx.rolePermission.deleteMany({
          where: { roleId: id, permission: { notIn: wanted } },
        });
        await tx.rolePermission.createMany({
          data: wanted.map((permission) => ({ roleId: id, permission })),
          skipDuplicates: true,
        });
      }

      return tx.role.update({
        where: { id },
        data: { name: data.name },
        include: roleWithDetails,
      });
    });
  }

  /**
   * Rolü siler. Rolde yalnız pasif (işten ayrılmış) kişiler kaldıysa onların
   * rol kaydı da silinir; aktif kişi varken servis silmeye izin vermez.
   */
  delete(id: number) {
    return prisma.$transaction([
      prisma.userRoleAssignment.deleteMany({ where: { roleId: id } }),
      prisma.role.delete({ where: { id } }),
    ]);
  }

  /** Yetkilendirme ekranı için: herkes, rolleri ve kişiye özel izinleriyle */
  findUsersWithAccess() {
    return prisma.user.findMany({
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        isActive: true,
        roleAssignments: { select: { roleId: true } },
        // Ekiplerinden gelen roller (yönetici ya da üye olduğu ekipler)
        teamMemberships: {
          select: {
            roleBlocks: { select: { roleId: true } },
            team: { select: TEAM_ROLE_IDS },
          },
        },
        managedTeams: { select: TEAM_ROLE_IDS },
        extraPermissions: { select: { permission: true } },
        deniedPermissions: { select: { permission: true } },
        // Yarı zamanlı / danışman: izin modülü kapalı (Yetkilendirme'de gösterilir)
        profile: { select: { workType: true } },
      },
      orderBy: [
        { isActive: "desc" },
        { firstName: "asc" },
        { lastName: "asc" },
      ],
    });
  }

  findUserWithAccess(userId: number) {
    return prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        isActive: true,
        roleAssignments: {
          select: { roleId: true, role: { select: { isSystem: true } } },
        },
        // Ekiplerinden gelen roller (yönetici ya da üye olduğu ekipler)
        teamMemberships: {
          select: {
            roleBlocks: { select: { roleId: true } },
            team: { select: TEAM_ROLE_IDS },
          },
        },
        managedTeams: { select: TEAM_ROLE_IDS },
        extraPermissions: { select: { permission: true } },
        deniedPermissions: { select: { permission: true } },
        profile: { select: { workType: true } },
      },
    });
  }

  /** Kişinin sabit (Admin) bir rolü var mı */
  async userHasSystemRole(userId: number): Promise<boolean> {
    const count = await prisma.userRoleAssignment.count({
      where: { userId, role: { isSystem: true } },
    });
    return count > 0;
  }

  /**
   * Kişinin rollerini ve özel izinlerini verilen listeyle eşitler: çıkarılanlar
   * silinir, yalnız yeni eklenenler yazılır (mevcutların verilme tarihi korunur;
   * menüdeki "Yeni" etiketi buna bakar).
   * legacyRole: eski `role` alanı; bütün ekranlar yeni izinlere geçene
   * kadar onunla uyumlu tutulur.
   */
  replaceUserAccess(
    userId: number,
    roleIds: number[],
    extraPermissions: string[],
    legacyRole: UserRole,
    /** Verilirse kapatılan izinler bu listeyle eşitlenir; verilmezse dokunulmaz */
    deniedPermissions?: string[],
  ) {
    return prisma.$transaction(async (tx) => {
      const wantedRoles = [...new Set(roleIds)];
      await tx.userRoleAssignment.deleteMany({
        where: { userId, roleId: { notIn: wantedRoles } },
      });
      await tx.userRoleAssignment.createMany({
        data: wantedRoles.map((roleId) => ({ userId, roleId })),
        skipDuplicates: true,
      });

      const wantedExtras = [...new Set(extraPermissions)];
      await tx.userPermission.deleteMany({
        where: { userId, permission: { notIn: wantedExtras } },
      });
      await tx.userPermission.createMany({
        data: wantedExtras.map((permission) => ({ userId, permission })),
        skipDuplicates: true,
      });

      if (deniedPermissions) {
        const wantedDenied = [...new Set(deniedPermissions)];
        await tx.userPermissionDeny.deleteMany({
          where: { userId, permission: { notIn: wantedDenied } },
        });
        await tx.userPermissionDeny.createMany({
          data: wantedDenied.map((permission) => ({ userId, permission })),
          skipDuplicates: true,
        });
      }

      await tx.user.update({
        where: { id: userId },
        data: { role: legacyRole },
      });
    });
  }
}