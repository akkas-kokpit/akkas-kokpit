import {
  EMPLOYEE_ONLY_PERMISSIONS,
  PERMISSIONS,
  type Permission,
} from "./permissions.js";

// Çalışan sayfaları frontend menüsünde (navigation.ts) "personal: true" ile
// işaretlenir; "npm run sync:permissions" onları permissions.ts'e taşır.
export { EMPLOYEE_ONLY_PERMISSIONS };

/** Admin rolünün sabit izinleri: çalışan sayfaları dışında hepsi (ESKİ model, tohumlama için) */
export const ADMIN_PERMISSIONS: readonly Permission[] = PERMISSIONS.filter(
  (permission) => !EMPLOYEE_ONLY_PERMISSIONS.includes(permission),
);

/** Admin'den asla kaldırılamayan yetki (Yetkilendirme). Kendini kilitlemeyi önler. */
export const ADMIN_LOCKED_PERMISSION: Permission = "permissions:manage";

/**
 * ESKİ model: Admin çalışan sayfaları dışındaki her şeyi otomatik alırdı.
 * Yalnızca bir kerelik tohumlama (seed) için tutuluyor.
 */
export function adminPermissionsWith(enabled: readonly string[]): Permission[] {
  return PERMISSIONS.filter(
    (permission) =>
      ADMIN_PERMISSIONS.includes(permission) ||
      (EMPLOYEE_ONLY_PERMISSIONS.includes(permission) &&
        enabled.includes(permission)),
  );
}

/**
 * GÜNCEL model: Admin'in izinleri de Yetkilendirme ekranındaki kutularla
 * belirlenir (veritabanında saklanan izinler). Tek istisna: "Yetkilendirme"
 * (permissions:manage) her zaman eklenir ve kaldırılamaz; böylece Admin
 * kendini sistemden kilitleyemez.
 */
export function adminEffectivePermissions(
  stored: readonly string[],
): Permission[] {
  const valid = new Set<Permission>(
    stored.filter((p): p is Permission =>
      (PERMISSIONS as readonly string[]).includes(p),
    ),
  );
  valid.add(ADMIN_LOCKED_PERMISSION);
  return PERMISSIONS.filter((permission) => valid.has(permission));
}
