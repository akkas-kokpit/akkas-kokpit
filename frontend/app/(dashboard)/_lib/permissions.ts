import type { UserRole } from "@/lib/auth-storage";

export type Permission =
  | "daily-overview:view"
  | "vehicles:manage"
  | "my-entries:manage"
  | "my-report:write"
  | "reports:view";

const rolePermissions: Record<UserRole, Permission[]> = {
  ADMIN: ["daily-overview:view", "vehicles:manage", "reports:view"],
    VEHICLE_MANAGER: ["vehicles:manage", "my-report:write", "reports:view"],
  USER: ["my-entries:manage", "my-report:write"],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return rolePermissions[role].includes(permission);
}