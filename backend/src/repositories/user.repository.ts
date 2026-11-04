import type { Prisma, User } from "../generated/prisma/client.js";

import { prisma } from "../config/env.js";
import type { Permission } from "../constants/permissions.js";
import {
  collectPermissions,
  PERMISSION_SOURCES,
} from "../utils/effective-permissions.js";
export class UserRepository {
  async findByEmail(email: string): Promise<User | null> {
    return prisma.user.findUnique({
      where: { email },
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
  /** KullanÄ±cÄ±nÄ±n aktif modÃ¼l kodlarÄ± (Ã¶rn. ["SATIS"]) */
  async findModuleCodes(userId: number): Promise<string[]> {
    const rows = await prisma.userModule.findMany({
      where: { userId, module: { isActive: true } },
      select: { module: { select: { code: true } } },
    });
    return rows.map((row) => row.module.code);
  }

  /** KiÅŸinin rollerinden ve kiÅŸiye Ã¶zel izinlerinden gelen geÃ§erli izinler */
  async findPermissions(userId: number): Promise<Permission[]> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: PERMISSION_SOURCES,
    });
    return user ? collectPermissions(user) : [];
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
}
