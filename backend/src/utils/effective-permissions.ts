import {
  BASE_PERMISSIONS,
  PERMISSIONS,
  type Permission,
} from "../constants/permissions.js";
import { adminEffectivePermissions } from "../constants/admin-permissions.js";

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
  // İzin sayfalarının otomatik açılması için: kişi bir ekibin yöneticisi mi?
  managedTeams: { select: { id: true }, take: 1 },
} as const;

type PermissionSourceUser = {
  roleAssignments: {
    role: { isSystem: boolean; permissions: { permission: string }[] };
  }[];
  extraPermissions: { permission: string }[];
  managedTeams: { id: number }[];
};

/**
 * Kişinin geçerli izinleri = rollerinin izinleri + kişiye özel izinler.
 * Sabit (isSystem) bir rolü varsa (Admin) çalışan sayfaları dışındaki bütün
 * izinleri alır; ileride eklenen yeni izinler Admin'e otomatik açılır.
 *
 * İzin modülü için iki otomatik kural (Yetkilendirme kutusu gerektirmez):
 * - "İzinlerim" (leaves:view) herkeste açıktır; herkes kendi iznini talep eder.
 * - "İzin talepleri" (leave-requests:view) kişi o anda bir ekibin yöneticisiyse
 *   ya da son onay (leaves:approve) yetkisi varsa açılır. Ekip yöneticiliği
 *   bitince sayfa bir sonraki işlemde kendiliğinden kapanır.
 */
export function collectPermissions(user: PermissionSourceUser): Permission[] {
  const adminRole = user.roleAssignments.find((item) => item.role.isSystem);
  if (adminRole) {
    // Admin'in izinleri de kutularla belirlenir; "Yetkilendirme" her zaman açık.
    return adminEffectivePermissions(
      adminRole.role.permissions.map((item) => item.permission),
    );
  }

  const granted = new Set<string>(BASE_PERMISSIONS);

  for (const { role } of user.roleAssignments) {
    for (const { permission } of role.permissions) granted.add(permission);
  }

  for (const { permission } of user.extraPermissions) granted.add(permission);

  // İzin modülü otomatik kuralları
  granted.add("leaves:view");
  if (user.managedTeams.length > 0 || granted.has("leaves:approve")) {
    granted.add("leave-requests:view");
  }

  // Listede olmayan (eski / yanlış yazılmış) değerler yok sayılır
  return PERMISSIONS.filter((permission) => granted.has(permission));
}
