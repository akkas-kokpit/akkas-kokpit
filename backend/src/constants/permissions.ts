// Otomatik üretilir, elle düzenlemeyin.
// Kaynak: frontend navigation.ts (sayfalar) ve permission-catalog.ts (butonlar)
export const PERMISSIONS = [
  "kpi:view",
  "home:view",
  "people:view",
  "my-assets:view",
  "assets:view",
  "vehicles:manage",
  "vehicle-records:view",
  "assignments:manage",
  "vehicle-requests:manage",
  "my-vehicle-requests:view",
  "daily-overview:view",
  "reports:view",
  "my-entries:manage",
  "my-report:write",
  "work-reports:view",
  "leaves:view",
  "leave-requests:view",
  "leaves:approve",
  "checkup:manage",
  "checkup:report",
  "sales-visits:write",
  "offers:create",
  "sales-visits:view-all",
  "pdks:manage",
  "pdks:admin",
  "my-signature:view",
  "signatures:view-all",
  "visitors:manage",
  "my-visitors:view",
  "visitors:settings",
  "shipments:manage",
  "my-shipments:view",
  "shipments:settings",
  "requests:view",
  "receivables:view",
  "companies:import",
  "permissions:manage",
  "disclosure:view",
  "trainings:view",
  "trainings:manage",
  "receivables:send",
  "receivables:manage",
  "receivables:import",
  "disclosure:view",
  "assets:edit",
  "people:manage",
  "people:profile:view",
  "people:profile:edit",
  "people:profile:sensitive",
  "people:profile:logs",
  "signatures:edit",
  "people:password:reset",
  "vehicle-records:manage",
  "checkup:delete",
  "checkup:report-upload",
  "checkup:approve",
  "checkup:report-export",
  "requests:manage",
  "offers:view-all",
  "offers:manage-areas",
  "offers:deactivate",
  "companies:suggest"
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const BASE_PERMISSIONS: readonly Permission[] = [
  "home:view",
  "my-report:write",
  "pdks:manage",
  "trainings:view"
];

/** Çalışanın kendi sayfaları (menüde personal: true). Admin'de kapalı başlar. */
export const EMPLOYEE_ONLY_PERMISSIONS: readonly Permission[] = [
  "my-assets:view",
  "my-vehicle-requests:view",
  "my-entries:manage",
  "my-report:write",
  "sales-visits:write",
  "pdks:manage",
  "my-signature:view",
  "my-visitors:view",
  "my-shipments:view"
];

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}
