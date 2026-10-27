import { prisma } from "../config/env.js";
import { INACTIVITY_LIMIT_MS, SESSION_DURATION_MS } from "../constants/auth.js";
import { PERMISSION_SOURCES } from "../utils/effective-permissions.js";

export class AuthSessionRepository {
  create(userId: number) {
    return prisma.authSession.create({
      data: {
        userId,
        expiresAt: new Date(Date.now() + SESSION_DURATION_MS),
      },
    });
  }

  findByIdWithUser(id: string) {
    return prisma.authSession.findUnique({
      where: { id },
      include: {
        user: {
          include: {
            // Kullanıcının aktif modül kodları (örn. SATIS)
            modules: {
              where: { module: { isActive: true } },
              select: { module: { select: { code: true } } },
            },
                        // Rolleri ve kişiye özel izinleri (geçerli izinler bunlardan hesaplanır)
            ...PERMISSION_SOURCES,
          },
        },
      },
    });
  }

  touch(id: string) {
    const now = new Date();

    return prisma.authSession.updateMany({
      where: {
        id,
        revokedAt: null,
        expiresAt: { gt: now },
        lastActivityAt: {
          gt: new Date(now.getTime() - INACTIVITY_LIMIT_MS),
        },
      },
      data: { lastActivityAt: now },
    });
  }

  revoke(id: string) {
    return prisma.authSession.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  revokeOthersForUser(userId: number, exceptSessionId: string) {
    return prisma.authSession.updateMany({
      where: {
        userId,
        revokedAt: null,
        NOT: { id: exceptSessionId },
      },
      data: { revokedAt: new Date() },
    });
  }

  revokeAllForUser(userId: number) {
    return prisma.authSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}