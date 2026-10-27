import { apiFetch } from "@/lib/api";

import {
  BASE_PERMISSIONS,
  type Permission,
} from "@/app/(dashboard)/_lib/permissions";

/* ---------- Tipler ---------- */

export type Role = {
  id: number;
  name: string;
  /** Admin gibi sabit rol: silinemez, adı ve izinleri değiştirilemez */
  isSystem: boolean;
  /** Bu role sahip kişi sayısı */
  userCount: number;
  permissions: Permission[];
};

export type RoleInput = {
  name: string;
  permissions: Permission[];
};

/** Yetkilendirme ekranındaki bir kişi: rolleri ve kişiye özel izinleri */
export type UserAccess = {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  isActive: boolean;
  roleIds: number[];
  /** Rolünden gelmeyen, sadece bu kişiye açılmış izinler */
  extraPermissions: Permission[];
};

export type UserAccessInput = {
  roleIds: number[];
  extraPermissions: Permission[];
};

/* ---------- Roller ---------- */

export async function fetchRoles(): Promise<Role[]> {
  const result = await apiFetch<{ roles: Role[] }>("/roles");
  return result.roles;
}

export async function createRole(input: RoleInput): Promise<Role> {
  const result = await apiFetch<{ role: Role }>("/roles", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return result.role;
}

export async function updateRole(
  id: number,
  input: Partial<RoleInput>,
): Promise<Role> {
  const result = await apiFetch<{ role: Role }>(`/roles/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return result.role;
}

export async function deleteRole(id: number): Promise<void> {
  await apiFetch<null>(`/roles/${id}`, { method: "DELETE" });
}

/* ---------- Kişilerin rolleri ---------- */

export async function fetchUserAccess(): Promise<UserAccess[]> {
  const result = await apiFetch<{ users: UserAccess[] }>("/roles/users");
  return result.users;
}

export async function updateUserAccess(
  userId: number,
  input: UserAccessInput,
): Promise<UserAccess> {
  const result = await apiFetch<{ user: UserAccess }>(
    `/roles/users/${userId}`,
    {
      method: "PUT",
      body: JSON.stringify(input),
    },
  );
  return result.user;
}

/* ---------- Yardımcılar ---------- */

/** Kişinin rollerinden gelen izinler (Admin rolü varsa hepsi) */
export function permissionsFromRoles(
  roleIds: number[],
  roles: Role[],
): Set<Permission> {
  // Admin rolü varsa sadece onun izinleri geçerli (çalışan sayfaları hariç)
  const adminRole = roles.find((r) => r.isSystem && roleIds.includes(r.id));
  if (adminRole) return new Set(adminRole.permissions);

  const set = new Set<Permission>(BASE_PERMISSIONS);

  for (const role of roles) {
    if (!roleIds.includes(role.id)) continue;
    for (const permission of role.permissions) set.add(permission);
  }

  return set;
}

export function sameSet<T>(a: T[], b: T[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((item) => set.has(item));
}

export function fullName(person: { firstName: string; lastName: string }) {
  return `${person.firstName} ${person.lastName}`;
}