/**
 * Sistemdeki bütün izinler. Rollere ve kişilere sadece bu listedeki
 * değerler verilebilir.
 *
 * Frontend'deki karşılığı: frontend/app/(dashboard)/_lib/permissions.ts
 * Yeni bir sayfa ya da işlem eklenince iki listeye de eklenmeli.
 */
export const PERMISSIONS = [
  "home:view",
  "daily-overview:view",
  "people:view",
  "people:manage",
  "vehicles:manage",
  "assignments:manage",
  "reports:view",
  "my-entries:manage",
  "my-report:write",
  "work-reports:view",
  "checkup:manage",
  "checkup:delete",
  "checkup:report",
  "sales-visits:write",
  "sales-visits:view-all",
  "permissions:manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/**
 * Rolü ne olursa olsun herkeste olan, kapatılamayan izinler.
 * Frontend'deki karşılığı: BASE_PERMISSIONS (_lib/permissions.ts)
 */
export const BASE_PERMISSIONS: readonly Permission[] = [
  "home:view",
  "my-report:write",
];

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}