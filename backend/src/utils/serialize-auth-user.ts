import type { User } from "../generated/prisma/client.js";

import type { Permission } from "../constants/permissions.js";
import type { AuthUser } from "../types/auth.js";

export const serializeAuthUser = (
  user: User,
  modules: string[] = [],
  permissions: Permission[] = [],
  teams: string[] = [],
): AuthUser => {
  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    phone: user.phone,
    role: user.role,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
    modules,
    permissions,
    teams,
  };
};