import { apiFetch } from "@/lib/api";

/* ---------- Tipler ---------- */

export type TeamPerson = {
  id: number;
  firstName: string;
  lastName: string;
};

/** Bir ekip: yöneticisi ve üyeleri. Üyelerin raporu yöneticiye hazır gider. */
export type Team = {
  id: number;
  name: string;
  manager: TeamPerson;
  /**
   * blockedRoleIds: bu üyeye geçmeyen ekip rolleri (üye ekipte kalır, o
   * rolden izin almaz). Eski backend göndermezse undefined (hepsini alır).
   */
  members: (TeamPerson & { blockedRoleIds?: number[] })[];
  /**
   * Ekibe verilen roller: yönetici ve üyeler, ekipte oldukları sürece bu
   * rollerin izinlerini alır. Eski backend göndermezse undefined.
   */
  roles?: { id: number; name: string }[];
};

export type TeamInput = {
  name: string;
  managerId: number;
  memberIds: number[];
  roleIds: number[];
  /** Üyeye geçmeyecek ekip rolleri (üye ekipte kalır) */
  roleBlocks?: { userId: number; roleId: number }[];
};

/* ---------- İstekler ---------- */

export async function fetchTeams(): Promise<Team[]> {
  const result = await apiFetch<{ teams: Team[] }>("/teams");
  return result.teams;
}

export async function createTeam(input: TeamInput): Promise<Team> {
  const result = await apiFetch<{ team: Team }>("/teams", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return result.team;
}

export async function updateTeam(
  id: number,
  input: Partial<TeamInput>,
): Promise<Team> {
  const result = await apiFetch<{ team: Team }>(`/teams/${id}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  return result.team;
}

export async function deleteTeam(id: number): Promise<void> {
  await apiFetch<null>(`/teams/${id}`, { method: "DELETE" });
}
