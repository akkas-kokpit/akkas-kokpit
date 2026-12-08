// Otomatik üretilir, elle düzenlemeyin.
// Kaynak: frontend navigation.ts (sayfalar) ve permission-catalog.ts (butonlar)
export const PERMISSIONS = [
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
  "report-calendar:view",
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
  "pdks:late-alerts",
  "receivables:view",
  "companies:import",
  "my-performance:view",
  "kpi:view",
  "requests:view",
  "visitors:manage",
  "my-visitors:view",
  "visitors:settings",
  "calls:manage",
  "my-calls:view",
  "shipments:manage",
  "my-shipments:view",
  "shipments:settings",
  "trainings:view",
  "trainings:manage",
  "my-signature:view",
  "signatures:view-all",
  "permissions:manage",
  "disclosure:view",
  "report-calendar:view-all",
  "kpi:view-all",
  "kpi:manage",
  "kpi:verify",
  "kpi:finalize",
  "kpi:adjust",
  "kpi:lock",
  "kpi:export",
  "receivables:send",
  "receivables:manage",
  "receivables:import",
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
  "my-report:write"
];

/** Çalışanın kendi sayfaları (menüde personal: true). Admin'de kapalı başlar. */
export const EMPLOYEE_ONLY_PERMISSIONS: readonly Permission[] = [
  "my-assets:view",
  "my-vehicle-requests:view",
  "my-entries:manage",
  "my-report:write",
  "sales-visits:write",
  "pdks:manage",
  "my-performance:view",
  "my-visitors:view",
  "my-calls:view",
  "my-shipments:view",
  "my-signature:view"
];

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}
