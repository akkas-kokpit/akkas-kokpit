import type { UserRole } from "@/lib/auth-storage";

export type Permission =
  | "daily-overview:view"
  | "people:view"
  | "people:manage"
  | "vehicles:manage"
  | "assignments:manage"
  | "my-entries:manage";

const rolePermissions: Record<UserRole, Permission[]> = {
  ADMIN: [
    "daily-overview:view",
    "people:view",
    "people:manage",
    "vehicles:manage",
    "assignments:manage",
  ],
  VEHICLE_MANAGER: ["people:view", "vehicles:manage", "assignments:manage"],
  USER: ["my-entries:manage"],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return rolePermissions[role].includes(permission);
}
