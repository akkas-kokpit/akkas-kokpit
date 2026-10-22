import type { AuthUser, UserRole } from "@/lib/auth-storage";
import type { ModuleCode } from "@/lib/modules";

export type Permission =
  | "home:view"
  | "daily-overview:view"
  | "people:view"
  | "people:manage"
  | "vehicles:manage"
  | "assignments:manage"
  | "reports:view"
  | "my-entries:manage"
  | "my-report:write"
  | "work-reports:view"
  | "checkup:manage"
  | "checkup:delete"
  | "sales-visits:write"
  | "sales-visits:view-all"
  | "permissions:manage";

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

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return DEFAULT_ROLE_PERMISSIONS[role].includes(permission);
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