import type { Prisma, User } from "../generated/prisma/client.js";

import { prisma } from "../config/env.js";
import type { Permission } from "../constants/permissions.js";
import {
  collectPermissions,
  PERMISSION_SOURCES,
} from "../utils/effective-permissions.js";

/** Kişi listesi: üyesi olduğu ve yönettiği ekipler ile birlikte */
const userListInclude = {
  teamMemberships: { select: { team: { select: { id: true, name: true } } } },
  managedTeams: { select: { id: true, name: true } },
  // Çalışma şekli filtresi ve avatar için (kişi kartı yoksa null)
  profile: { select: { workType: true, gender: true } },
} satisfies Prisma.UserInclude;

export type UserWithTeams = Prisma.UserGetPayload<{
  include: typeof userListInclude;
}>;

export class UserRepository {
  async findByEmail(email: string): Promise<User | null> {
    return prisma.user.findUnique({
      where: { email },
    });
  }

  /** OSGB kullanıcı adının başka bir kişide olup olmadığı (büyük/küçük harf duyarsız) */
  async findByOsgbUsername(osgbUsername: string): Promise<User | null> {
    return prisma.user.findFirst({
      where: { osgbUsername: { equals: osgbUsername, mode: "insensitive" } },
    });
  }

  async findById(id: number): Promise<User | null> {
    return prisma.user.findUnique({
      where: { id },
    });
  }

  async findAll(): Promise<User[]> {
    return prisma.user.findMany({
      orderBy: [
        { isActive: "desc" },
        { firstName: "asc" },
        { lastName: "asc" },
      ],
    });
  }

  /** findAll ile aynı sıra; kişi listesi ekranı için ekipler de gelir. */
  async findAllWithTeams(): Promise<UserWithTeams[]> {
    return prisma.user.findMany({
      orderBy: [
        { isActive: "desc" },
        { firstName: "asc" },
        { lastName: "asc" },
      ],
      include: userListInclude,
    });
  }

  /** Avatar rehberi: herkesin fotoğrafı ve cinsiyeti (başka bilgi yok) */
  async findAvatars(): Promise<
    { id: number; photoStoredName: string | null; profile: { gender: string | null } | null }[]
  > {
    return prisma.user.findMany({
      select: {
        id: true,
        photoStoredName: true,
        profile: { select: { gender: true } },
      },
    });
  }

  async create(data: Prisma.UserCreateInput): Promise<User> {
    return prisma.user.create({ data });
  }

  async update(id: number, data: Prisma.UserUpdateInput): Promise<User> {
    return prisma.user.update({
      where: { id },
      data,
    });
  }

  async updatePassword(id: number, passwordHash: string): Promise<User> {
    return prisma.user.update({
      where: { id },
      data: {
        passwordHash,
        mustChangePassword: false,
        passwordChangedAt: new Date(),
      },
    });
  }

  /** Profil fotoğrafını kaydeder; null verilirse fotoğraf kaldırılır */
  async updatePhoto(id: number, photoStoredName: string | null): Promise<User> {
    return prisma.user.update({
      where: { id },
      data: { photoStoredName },
    });
  }

  async resetToInitialPassword(
    id: number,
    passwordHash: string,
  ): Promise<User> {
    return prisma.user.update({
      where: { id },
      data: {
        passwordHash,
        mustChangePassword: true,
        passwordChangedAt: null,
      },
    });
  }

  /** Kullanıcının aktif modül kodları (örn. ["SATIS"]) */
  async findModuleCodes(userId: number): Promise<string[]> {
    const rows = await prisma.userModule.findMany({
      where: { userId, module: { isActive: true } },
      select: { module: { select: { code: true } } },
    });
    return rows.map((row) => row.module.code);
  }

  /** Kişinin rollerinden ve kişiye özel izinlerinden gelen geçerli izinler */
  async findPermissions(userId: number): Promise<Permission[]> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: PERMISSION_SOURCES,
    });
    return user ? collectPermissions(user) : [];
  }

  /** Kişi kartındaki cinsiyet (MALE / FEMALE). Kişi kartı yoksa null. Avatar için. */
  async findGender(userId: number): Promise<string | null> {
    const profile = await prisma.personnelProfile.findUnique({
      where: { userId },
      select: { gender: true },
    });
    return profile?.gender ?? null;
  }

  /**
   * Kişiyi üyesi olduğu bütün ekiplerden çıkarır (pasife alınınca).
   * Yöneticisi olduğu ekiplere dokunmaz: ekip yöneticisiz kalamaz.
   */
  removeFromAllTeams(userId: number) {
    return prisma.teamMember.deleteMany({ where: { userId } });
  }

  /** Kişinin üyesi ya da yöneticisi olduğu ekiplerin adları */
  async findTeamNames(userId: number): Promise<string[]> {
    const memberships = await prisma.teamMember.findMany({
      where: { userId },
      select: { teamId: true },
    });
    const teams = await prisma.team.findMany({
      where: {
        OR: [
          { managerId: userId },
          { id: { in: memberships.map((item) => item.teamId) } },
        ],
      },
      select: { name: true },
      orderBy: { name: "asc" },
    });
    return teams.map((team) => team.name);
  }

  /** Verilen ekip id'lerinden veritabanında olanlar */
  async findExistingTeamIds(teamIds: number[]): Promise<number[]> {
    const teams = await prisma.team.findMany({
      where: { id: { in: teamIds } },
      select: { id: true },
    });
    return teams.map((team) => team.id);
  }

  /** Kişinin yöneticisi olduğu ekipler (Team.managerId) */
  async findManagedTeamIds(userId: number): Promise<number[]> {
    const teams = await prisma.team.findMany({
      where: { managerId: userId },
      select: { id: true },
    });
    return teams.map((team) => team.id);
  }

  /**
   * Kişinin ekip üyeliklerini teamIds ile eşitler (tek işlemde).
   * keepTeamIds'deki (yöneticisi olduğu) ekiplerin üyelik kaydına dokunulmaz.
   */
  async replaceTeamMemberships(
    userId: number,
    teamIds: number[],
    keepTeamIds: number[],
  ): Promise<void> {
    await prisma.$transaction([
      prisma.teamMember.deleteMany({
        where: {
          userId,
          teamId: { notIn: [...teamIds, ...keepTeamIds] },
        },
      }),
      prisma.teamMember.createMany({
        data: teamIds.map((teamId) => ({ teamId, userId })),
        skipDuplicates: true,
      }),
    ]);
  }
}