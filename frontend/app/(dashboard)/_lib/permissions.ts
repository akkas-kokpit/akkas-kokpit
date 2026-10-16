import type { UserRole } from "@/lib/auth-storage";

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
  | "sales-visits:write"
  | "sales-visits:view-all";

const rolePermissions: Record<UserRole, Permission[]> = {
  ADMIN: [
    "home:view",
    "daily-overview:view",
    "people:view",
    "people:manage",
    "vehicles:manage",
    "assignments:manage",
    "reports:view",
    "work-reports:view",
    "sales-visits:view-all",
  ],
  VEHICLE_MANAGER: [
    "home:view",
    "people:view",
    "vehicles:manage",
    "assignments:manage",
    "reports:view",
    "my-report:write",
    "work-reports:view",
  ],
    USER: [
    "home:view",
    "my-entries:manage",
    "my-report:write",
    "sales-visits:write",
  ],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return rolePermissions[role].includes(permission);
}
