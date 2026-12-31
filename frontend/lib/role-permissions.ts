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
  /** Bu role doğrudan sahip kişi sayısı (ekipten gelenler hariç) */
  userCount: number;
  /** Bu rolün verildiği ekip sayısı (eski backend göndermezse undefined) */
  teamCount?: number;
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
  /**
   * Ekiplerinden gelen roller: kişi o ekibin yöneticisi ya da üyesi olduğu
   * sürece bu rollerin izinlerine sahip. Ekipler sekmesinden değişir.
   */
  teamRoles?: TeamRoleSource[];
  /**
   * Ekipte olduğu ama "ekip rollerini almasın" denmiş roller: izin vermez,
   * yalnız gösterilir. Eski backend göndermezse undefined.
   */
  blockedTeamRoles?: TeamRoleSource[];
  /** Rolünden gelmeyen, sadece bu kişiye açılmış izinler */
  extraPermissions: Permission[];
  /**
   * Kişiye özel kapatılan izinler: rolünden ya da ekibinden gelse bile bu
   * kişide kapalı. Eski backend göndermezse undefined gelir.
   */
  deniedPermissions?: Permission[];
  /**
   * "Günlük Çalışma Raporları" izin olmadan da açık mı, neden?
   * Eski backend bu alanı göndermezse undefined gelir.
   */
  inboxAccess?: InboxAccessSource | null;
  /** İzin modülü neden kapalı: yarı zamanlı ya da danışman (değilse null) */
  leaveBlock?: LeaveBlockReason | null;
};

export type TeamRoleSource = { roleId: number; teamId: number; teamName: string };

export type LeaveBlockReason = "PART_TIME" | "CONSULTANT";

/** Yarı zamanlı ve danışmanlarda kapalı olan izin modülü izinleri */
export const LEAVE_MODULE_PERMISSIONS: readonly string[] = [
  "leaves:view",
  "leave-requests:view",
  "leaves:approve",
  "leaves:final-approve",
];

export const LEAVE_BLOCK_LABELS: Record<LeaveBlockReason, { label: string; note: string }> = {
  PART_TIME: {
    label: "Yarı zamanlı olduğu için kapalı",
    note: "Kişi kartında çalışma şekli yarı zamanlı. İzin modülünün sayfaları bu kişide işaretli olsa bile açılmaz; tam zamanlı yapılınca kendiliğinden açılır.",
  },
  CONSULTANT: {
    label: "Danışman olduğu için kapalı",
    note: "Kişi kartında çalışma şekli danışman. İzin modülünün sayfaları bu kişide işaretli olsa bile açılmaz; tam zamanlı yapılınca kendiliğinden açılır.",
  },
};

/** TEAM_MANAGER: ekip yöneticisi; RECEIVED: kendisine rapor gönderilmiş */
export type InboxAccessSource = "TEAM_MANAGER" | "RECEIVED";

/** İzin olmadan açık olan "Günlük Çalışma Raporları" sayfasının izni */
export const INBOX_PERMISSION = "work-reports:view";

export const INBOX_ACCESS_LABELS: Record<
  InboxAccessSource,
  { label: string; note: string }
> = {
  TEAM_MANAGER: {
    label: "Ekip yöneticisi olduğu için açık",
    note: "Bir ekibin yöneticisi olduğu için bu sayfa izin verilmeden de açık. Yalnızca kendisine gönderilen raporları görür.",
  },
  RECEIVED: {
    label: "Rapor aldığı için açık",
    note: "Kendisine rapor gönderildiği için bu sayfa izin verilmeden de açık. Yalnızca kendisine gönderilen raporları görür.",
  },
};

export type UserAccessInput = {
  roleIds: number[];
  extraPermissions: Permission[];
  /** Verilirse kişinin kapatılan izinleri bu listeyle eşitlenir */
  deniedPermissions?: Permission[];
};

/** Kişiye özel kapatılamayan izin: ana sayfa herkese açık kalır */
export const UNDENIABLE_PERMISSIONS: readonly Permission[] = ["home:view"];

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

/* ---------- Geçmiş ---------- */

export type PermissionHistoryKind = "people" | "roles" | "teams" | "denied" | "export";

export type PermissionHistoryItem = {
  id: number;
  createdAt: string;
  /** "Rol güncellendi: Çalışan — verilen izinler: chat:use" (izinler kod adıyla) */
  details: string;
  /** null: kullanıcı silinmiş */
  actor: { id: number; firstName: string; lastName: string } | null;
};

export type PermissionHistoryFilter = {
  kind?: PermissionHistoryKind;
  actorId?: number;
  personId?: number;
  from?: string;
  to?: string;
  before?: number;
};

export async function fetchPermissionHistory(
  filter: PermissionHistoryFilter,
): Promise<{ items: PermissionHistoryItem[]; hasMore: boolean }> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filter)) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  return apiFetch(`/roles/history?${params.toString()}`);
}

/** Matrisi Excel'e aktaran kişi işlem kaydına yazılsın */
export async function logMatrixExport(): Promise<void> {
  await apiFetch<null>("/roles/matrix-export", { method: "POST" });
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

/**
 * Ekip rolünden geçmeyen izinler (backend'deki PERSONAL_ONLY_PERMISSIONS ile
 * aynı): yalnız kişiye özel ya da kişinin kendi rolüyle verilir.
 */
export const PERSONAL_ONLY_PERMISSIONS: readonly Permission[] = ["companies:suggest"];

/**
 * Kişinin rollerinden gelen izinler: kendi rolleri + ekip rolleri (ekip
 * rolünden geçmeyen izinler hariç). Ekranda "rolünden geliyor" göstermek için.
 */
export function permissionsFromAllRoles(
  person: { teamRoles?: TeamRoleSource[] },
  ownRoleIds: number[],
  roles: Role[],
): Set<Permission> {
  const set = permissionsFromRoles(ownRoleIds, roles);
  const teamIds = (person.teamRoles ?? []).map((t) => t.roleId);
  if (teamIds.length === 0) return set;
  for (const permission of permissionsFromRoles(teamIds, roles)) {
    if (!PERSONAL_ONLY_PERMISSIONS.includes(permission)) set.add(permission);
  }
  return set;
}

/** Kişinin kendi rolleri + ekiplerinden gelen roller (tekrarsız) */
export function effectiveRoleIds(person: {
  roleIds: number[];
  teamRoles?: TeamRoleSource[];
}): number[] {
  return [
    ...new Set([...person.roleIds, ...(person.teamRoles ?? []).map((t) => t.roleId)]),
  ];
}

/** Bir rolün kişiye hangi ekiplerden geldiği ("Satış ekibi, Saha ekibi") */
export function teamsGivingRole(
  person: { teamRoles?: TeamRoleSource[] },
  roleId: number,
): string[] {
  return (person.teamRoles ?? [])
    .filter((t) => t.roleId === roleId)
    .map((t) => t.teamName);
}

export function sameSet<T>(a: T[], b: T[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((item) => set.has(item));
}

export function fullName(person: { firstName: string; lastName: string }) {
  return `${person.firstName} ${person.lastName}`;
}