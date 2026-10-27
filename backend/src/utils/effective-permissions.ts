import {
  BASE_PERMISSIONS,
  PERMISSIONS,
  type Permission,
} from "../constants/permissions.js";

/**
 * Bir kişinin izinlerini hesaplamak için veritabanından okunacak alanlar.
 * Prisma sorgularında `include` / `select` olarak kullanılır.
 */
export const PERMISSION_SOURCES = {
  roleAssignments: {
    select: {
      role: {
        select: {
          isSystem: true,
          permissions: { select: { permission: true } },
        },
      },
    },
  },
  extraPermissions: { select: { permission: true } },
} as const;

type PermissionSourceUser = {
  roleAssignments: {
    role: { isSystem: boolean; permissions: { permission: string }[] };
  }[];
  extraPermissions: { permission: string }[];
};

/**
 * Kişinin geçerli izinleri = rollerinin izinleri + kişiye özel izinler.
 * Sabit (isSystem) bir rolü varsa (Admin) bütün izinleri alır; böylece
 * ileride eklenen yeni izinler Admin'e otomatik açılır.
 */
export function collectPermissions(user: PermissionSourceUser): Permission[] {
  if (user.roleAssignments.some((item) => item.role.isSystem)) {
    return [...PERMISSIONS];
  }

  const granted = new Set<string>(BASE_PERMISSIONS);

  for (const { role } of user.roleAssignments) {
    for (const { permission } of role.permissions) granted.add(permission);
  }

  for (const { permission } of user.extraPermissions) granted.add(permission);

  // Listede olmayan (eski / yanlış yazılmış) değerler yok sayılır
  return PERMISSIONS.filter((permission) => granted.has(permission));
}