import type { UserRole } from "@/lib/auth-storage";

export type Permission =
  | "daily-overview:view"
  | "people:view"
  | "people:manage"
  | "vehicles:manage"
  | "assignments:manage"
  | "reports:view"
  | "my-entries:manage";

const rolePermissions: Record<UserRole, Permission[]> = {
  ADMIN: [
    "daily-overview:view",
    "people:view",
    "people:manage",
    "vehicles:manage",
    "assignments:manage",
    "reports:view",
  ],
  VEHICLE_MANAGER: [
    "people:view",
    "vehicles:manage",
    "assignments:manage",
    "reports:view",
  ],
  USER: ["my-entries:manage"],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return rolePermissions[role].includes(permission);
}
