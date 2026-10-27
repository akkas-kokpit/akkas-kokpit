import {
  EMPLOYEE_ONLY_PERMISSIONS,
  PERMISSIONS,
  type Permission,
} from "./permissions.js";

// Çalışan sayfaları frontend menüsünde (navigation.ts) "personal: true" ile
// işaretlenir; "npm run sync:permissions" onları permissions.ts'e taşır.
export { EMPLOYEE_ONLY_PERMISSIONS };

/** Admin rolünün sabit izinleri: çalışan sayfaları dışında hepsi */
export const ADMIN_PERMISSIONS: readonly Permission[] = PERMISSIONS.filter(
  (permission) => !EMPLOYEE_ONLY_PERMISSIONS.includes(permission),
);

/**
 * Admin'in izinleri: sabit izinler + Yetkilendirme ekranından açılmış çalışan
 * sayfaları (Admin rolünde veritabanında sadece bunlar saklanır)
 */
export function adminPermissionsWith(enabled: readonly string[]): Permission[] {
  return PERMISSIONS.filter(
    (permission) =>
      ADMIN_PERMISSIONS.includes(permission) ||
      (EMPLOYEE_ONLY_PERMISSIONS.includes(permission) &&
        enabled.includes(permission)),
  );
}
