import type { UserRole } from "../generated/prisma/client.js";

export const USER_ROLE_VALUES = [
  "ADMIN",
  "VEHICLE_MANAGER",
  "USER",
] as const satisfies readonly UserRole[];

export type UserRoleValue = (typeof USER_ROLE_VALUES)[number];

export function isUserRoleValue(value: string): value is UserRoleValue {
  return USER_ROLE_VALUES.includes(value as UserRoleValue);
}
