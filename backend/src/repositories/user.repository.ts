import type { User } from "../generated/prisma/client.js";

import { prisma } from "../config/env.js";

export class UserRepository {
  async findByEmail(email: string): Promise<User | null> {
    return prisma.user.findUnique({
      where: {
        email,
      },
    });
  }

  async findById(id: number): Promise<User | null> {
    return prisma.user.findUnique({
      where: {
        id,
      },
    });
  }

  async updatePassword(id: number, passwordHash: string): Promise<User> {
    return prisma.user.update({
      where: {
        id,
      },
      data: {
        passwordHash,
        mustChangePassword: false,
        passwordChangedAt: new Date(),
      },
    });
  }
}
