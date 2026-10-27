import { prisma } from "../config/env.js";
import type { UserRole } from "../generated/prisma/client.js";

/**
 * Eski `role` alanına karşılık gelen yeni rol. Yeni eklenen kişi, Kişiler
 * formunda seçilen role göre buradaki rolü otomatik alır.
 * null = sabit (isSystem) rol, yani Admin.
 */
const ROLE_NAME_FOR: Record<UserRole, string | null> = {
  ADMIN: null,
  VEHICLE_MANAGER: "Araç yöneticisi",
  USER: "Çalışan",
};

async function findRoleIdFor(legacyRole: UserRole): Promise<number | null> {
  const name = ROLE_NAME_FOR[legacyRole];
  const role = await prisma.role.findFirst({
    where: name === null ? { isSystem: true } : { name },
    select: { id: true },
  });
  return role?.id ?? null;
}

/** Kişiye, eski rol alanına karşılık gelen varsayılan rolü verir */
export async function assignDefaultRole(
  userId: number,
  legacyRole: UserRole,
): Promise<void> {
  const roleId = await findRoleIdFor(legacyRole);
  if (!roleId) return;

  await prisma.userRoleAssignment.upsert({
    where: { userId_roleId: { userId, roleId } },
    create: { userId, roleId },
    update: {},
  });
}

/**
 * Hiç rolü olmayan herkese varsayılan rolünü verir. Toplu kişi aktarımı gibi
 * rolsüz kişi oluşturabilen işlemlerden sonra çalıştırılır.
 */
export async function assignDefaultRolesToUnassigned(): Promise<number> {
  const users = await prisma.user.findMany({
    where: { roleAssignments: { none: {} } },
    select: { id: true, role: true },
  });

  for (const user of users) {
    await assignDefaultRole(user.id, user.role);
  }

  return users.length;
}

/**
 * Kişiler ekranında rol değişince yeni rol sistemini de günceller:
 * eski role karşılık gelen rol çıkarılır, yenisi eklenir; kişinin
 * Yetkilendirme'den verilmiş diğer rollerine dokunulmaz.
 */
export async function syncLegacyRoleChange(
  userId: number,
  oldRole: UserRole,
  newRole: UserRole,
): Promise<void> {
  if (oldRole === newRole) return;

  const oldRoleId = await findRoleIdFor(oldRole);
  if (oldRoleId) {
    await prisma.userRoleAssignment.deleteMany({
      where: { userId, roleId: oldRoleId },
    });
  }

  await assignDefaultRole(userId, newRole);
}