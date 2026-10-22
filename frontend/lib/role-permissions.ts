import { apiFetch } from "@/lib/api";
import type { UserRole } from "@/lib/auth-storage";

import {
  DEFAULT_ROLE_PERMISSIONS,
  type Permission,
} from "@/app/(dashboard)/_lib/permissions";

/**
 * Backend hazır olana kadar ekran örnek verilerle çalışır.
 * Backend'i bağlayınca false yap.
 */
const USE_MOCK = true;

export type RolePermissions = Record<UserRole, Permission[]>;

export const ROLES: UserRole[] = ["ADMIN", "VEHICLE_MANAGER", "USER"];

/* ---------- API ---------- */

export async function fetchRolePermissions(): Promise<RolePermissions> {
  if (USE_MOCK) return mock.get();
  const result = await apiFetch<{ permissions: RolePermissions }>(
    "/role-permissions",
  );
  return result.permissions;
}

/** Bütün rollerin izinlerini tek seferde kaydeder */
export async function saveRolePermissions(
  permissions: RolePermissions,
): Promise<RolePermissions> {
  if (USE_MOCK) return mock.save(permissions);
  const result = await apiFetch<{ permissions: RolePermissions }>(
    "/role-permissions",
    {
      method: "PUT",
      body: JSON.stringify({ permissions }),
    },
  );
  return result.permissions;
}

/* ---------- Yardımcılar ---------- */

export function clonePermissions(source: RolePermissions): RolePermissions {
  return {
    ADMIN: [...source.ADMIN],
    VEHICLE_MANAGER: [...source.VEHICLE_MANAGER],
    USER: [...source.USER],
  };
}

/** İki tablo arasında kaç hücrenin farklı olduğunu sayar */
export function countChanges(
  before: RolePermissions,
  after: RolePermissions,
): number {
  let total = 0;

  for (const role of ROLES) {
    const a = new Set(before[role]);
    const b = new Set(after[role]);
    for (const permission of a) if (!b.has(permission)) total++;
    for (const permission of b) if (!a.has(permission)) total++;
  }

  return total;
}

/* ---------- Örnek veri ---------- */

const mock = (() => {
  let stored = clonePermissions(DEFAULT_ROLE_PERMISSIONS);
  const wait = () => new Promise((resolve) => setTimeout(resolve, 300));

  return {
    async get(): Promise<RolePermissions> {
      await wait();
      return clonePermissions(stored);
    },
    async save(next: RolePermissions): Promise<RolePermissions> {
      await wait();
      stored = clonePermissions(next);
      return clonePermissions(stored);
    },
  };
})();