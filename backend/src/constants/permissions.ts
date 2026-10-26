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
  "sales-visits:write",
  "sales-visits:view-all",
  "permissions:manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}