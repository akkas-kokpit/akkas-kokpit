import type { UserRole } from "@/lib/auth-storage";

export type Permission =
  | "daily-overview:view"
  | "vehicles:manage"
  | "my-entries:manage";

const rolePermissions: Record<UserRole, Permission[]> = {
  ADMIN: ["daily-overview:view", "vehicles:manage"],
  VEHICLE_MANAGER: ["vehicles:manage"],
  USER: ["my-entries:manage"],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return rolePermissions[role].includes(permission);
}
