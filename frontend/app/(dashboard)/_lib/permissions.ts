import type { AuthUser, UserRole } from "@/lib/auth-storage";
import type { ModuleCode } from "@/lib/modules";

import type { Permission } from "./permission-catalog";

export type { Permission } from "./permission-catalog";
/**
 * Rolü ne olursa olsun herkeste olan, kapatılamayan izinler:
 * Ana sayfa, Günlük Raporum, Performansım. Diğer bütün sayfalar (ÇSYS / Mesai Takibim dahil)
 * Yetkilendirme'den seçilerek açılır.
 * Backend'deki karşılığı: backend/scripts/sync-permissions.mjs içindeki
 * basePermissions (ikisi aynı olmalı; değiştirince ikisini de değiştir).
 */
export const BASE_PERMISSIONS: readonly Permission[] = [
  "home:view",
  "my-report:write",
  "my-performance:view",
];

// Çalışan sayfaları navigation.ts'te "personal: true" ile işaretlenir
export { EMPLOYEE_ONLY_PERMISSIONS } from "./permission-catalog";

/**
 * Rollerin başlangıç izinleri. Yetkilendirme ekranı backend'e bağlanınca
 * izinler veritabanından gelecek; bu liste ilk kurulumda kullanılacak.
 */
export const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  ADMIN: [
    "home:view",
    "daily-overview:view",
    "people:view",
    "people:manage",
    "vehicles:manage",
    "assignments:manage",
    "reports:view",
    "work-reports:view",
    "checkup:manage",
    "checkup:delete",
    "checkup:report-upload",
    "checkup:approve",
    // Check-Up raporu şimdilik sadece admin; yetki matrisiyle güncellenecek.
    "checkup:report",
    "sales-visits:view-all",
    "permissions:manage",
  ],
  VEHICLE_MANAGER: [
    "home:view",
    "people:view",
    "vehicles:manage",
    "assignments:manage",
    "reports:view",
    "my-report:write",
    "work-reports:view",
    "checkup:manage",
  ],
  // Checkup şimdilik herkese açık; yetki matrisi netleşince güncellenecek.
  USER: [
    "home:view",
    "my-entries:manage",
    "my-report:write",
    "checkup:manage",
    "sales-visits:write",
  ],
};

/**
 * Kişinin bu izni var mı? İzinler girişte backend'den gelir (rollerinin ve
 * kişiye özel izinlerinin toplamı). Eski bir oturumda izin listesi yoksa
 * rolün başlangıç izinlerine bakılır.
 */
export function hasPermission(
  user: Pick<AuthUser, "role" | "permissions">,
  permission: Permission,
): boolean {
  // Backend'den gelen liste herkese açık izinleri zaten içerir (Admin hariç:
  // Admin bu sayfaları görmez)
  if (user.permissions) return user.permissions.includes(permission);
  if (BASE_PERMISSIONS.includes(permission)) return true;
  return DEFAULT_ROLE_PERMISSIONS[user.role].includes(permission);
}

/**
 * Modül (birim) kontrolü. Admin her modülü görür; diğerleri sadece kendisine
 * atananları. Henüz hiçbir sayfada kullanılmıyor; yetki matrisi gelince bağlanacak.
 */
export function hasModule(user: AuthUser | null, code: ModuleCode): boolean {
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  return user.modules?.includes(code) ?? false;
}