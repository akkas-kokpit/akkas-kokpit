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
  // Yarı zamanlı ve danışmanlarda izin modülü kapalı: çalışma şekli
  profile: { select: { workType: true } },
} as const;

/** Bu çalışma şekillerinde izin modülü hiç açılmaz */
const NO_LEAVE_WORK_TYPES: readonly string[] = ["PART_TIME", "CONSULTANT"];

/** İzin modülünün bütün izinleri */
const LEAVE_MODULE_PERMISSIONS = ["leaves:view", "leave-requests:view", "leaves:approve"] as const;

type PermissionSourceUser = {
  roleAssignments: {
    role: { isSystem: boolean; permissions: { permission: string }[] };
  }[];
  extraPermissions: { permission: string }[];
  managedTeams: { id: number }[];
  /** Kişi kartı; yoksa çalışma şekli bilinmez (izin modülü kısıtlanmaz) */
  profile?: { workType: string | null } | null;
};

/**
 * Kişinin geçerli izinleri = rollerinin izinleri + kişiye özel izinler.
 * Sabit (isSystem) bir rolü varsa (Admin) çalışan sayfaları dışındaki bütün
 * izinleri alır; ileride eklenen yeni izinler Admin'e otomatik açılır.
 *
 * İzin modülü için otomatik kural (Yetkilendirme kutusu gerektirmez):
 * - "İzinlerim" (leaves:view) artık otomatik değil; Yetkilendirme'den verilir.
 * - Çalışma şekli yarı zamanlı ya da danışman olan kişide izin modülünün
 *   hiçbir sayfası (İzinlerim, İzin talepleri, Tüm izinler) açılmaz.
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

  // İzin modülü otomatik kuralı
  if (user.managedTeams.length > 0 || granted.has("leaves:approve")) {
    granted.add("leave-requests:view");
  }

  // Yarı zamanlı ve danışman: izin modülünün hiçbir sayfası açılmaz
  // (İzinlerim, İzin talepleri, Tüm izinler). Rolünde, kişiye özel izinlerde
  // ya da ekip yöneticiliğinden açılmış olsa bile kapatılır.
  if (NO_LEAVE_WORK_TYPES.includes(user.profile?.workType ?? "")) {
    for (const permission of LEAVE_MODULE_PERMISSIONS) granted.delete(permission);
  }

  // Listede olmayan (eski / yanlış yazılmış) değerler yok sayılır
  return PERMISSIONS.filter((permission) => granted.has(permission));
}
