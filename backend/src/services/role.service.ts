import {
  BASE_PERMISSIONS,
  PERMISSIONS,
  isPermission,
  type Permission,
} from "../constants/permissions.js";
import {
  adminEffectivePermissions,
  ADMIN_LOCKED_PERMISSION,
} from "../constants/admin-permissions.js";
import { AppError } from "../errors/app-error.js";
import type { UserRole } from "../generated/prisma/client.js";
import type { RoleRepository } from "../repositories/role.repository.js";
import type {
  CreateRoleInput,
  InboxAccessSource,
  RoleListItem,
  TeamRoleSource,
  UpdateRoleInput,
  UpdateUserAccessInput,
  UserAccessItem,
} from "../types/role.js";

type TeamWithRoleIds = { id: number; name: string; roles: { roleId: number }[] };
type MembershipWithBlocks = { roleBlocks: { roleId: number }[]; team: TeamWithRoleIds };
import { HTTP_STATUS } from "../utils/http-status.js";
import { isUniqueConstraintError } from "../utils/prisma-errors.js";

type RoleRow = NonNullable<Awaited<ReturnType<RoleRepository["findById"]>>>;
type InboxAccessSources = Awaited<
  ReturnType<RoleRepository["findInboxAccessSources"]>
>;

/** Eski `role` alanına karşılık gelen rol adı (geçiş dönemi) */
const VEHICLE_MANAGER_ROLE_NAME = "Araç yöneticisi";

const unique = <T>(list: T[] = []): T[] => [...new Set(list)];

export class RoleService {
  constructor(private readonly roleRepository: RoleRepository) {}

  /* ---------- Roller ---------- */

  async list(): Promise<RoleListItem[]> {
    const roles = await this.roleRepository.findAll();
    return roles.map((role) => this.serializeRole(role));
  }

  async create(payload: CreateRoleInput): Promise<RoleListItem> {
    try {
      const role = await this.roleRepository.create(
        payload.name.trim(),
        unique(payload.permissions),
      );
      return this.serializeRole(role);
    } catch (error) {
      if (isUniqueConstraintError(error)) throw this.nameInUseError();
      throw error;
    }
  }

  async update(
    actorId: number,
    roleId: number,
    payload: UpdateRoleInput,
  ): Promise<RoleListItem> {
    const role = await this.findRoleOrThrow(roleId);

    if (role.isSystem) return this.updateAdminRole(actorId, role, payload);

    // Yetki verebilen kişi kendi rolünün izinlerini de değiştirebilir (31 Aralık
    // kararı). Tek istisna: kendi rolünden "Yetki ver" iznini kaldıramaz;
    // yanlışlıkla kendini Yetkilendirme'nin dışında bırakmasın.
    if (
      payload.permissions &&
      !payload.permissions.includes(ADMIN_LOCKED_PERMISSION) &&
      role.permissions.some((item) => item.permission === ADMIN_LOCKED_PERMISSION) &&
      (await this.actorHasRole(actorId, roleId))
    ) {
      throw new AppError(
        "Kendi rolünüzden \"Yetki ver\" iznini kaldıramazsınız; bunu başka bir yetkili yapmalı.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "CANNOT_CHANGE_OWN_ROLE",
        },
      );
    }

    try {
      const updated = await this.roleRepository.update(roleId, {
        name: payload.name?.trim(),
        permissions: payload.permissions && unique(payload.permissions),
      });
      return this.serializeRole(updated);
    } catch (error) {
      if (isUniqueConstraintError(error)) throw this.nameInUseError();
      throw error;
    }
  }

  /**
   * Admin rolü: adı değiştirilemez ve yalnızca Admin düzenleyebilir.
   * İzinleri artık kutularla serbestçe açılıp kapatılabilir; tek istisna
   * "Yetkilendirme" (permissions:manage) her zaman korunur, böylece Admin
   * kendini sistemden kilitleyemez.
   */
  private async updateAdminRole(
    actorId: number,
    role: RoleRow,
    payload: UpdateRoleInput,
  ): Promise<RoleListItem> {
    const renames = payload.name !== undefined && payload.name.trim() !== role.name;

    if (renames || !(await this.actorHasRole(actorId, role.id))) {
      throw new AppError(
        "Admin rolünün adı değiştirilemez; izinlerini de yalnızca Admin düzenleyebilir.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "SYSTEM_ROLE_LOCKED",
        },
      );
    }

    if (!payload.permissions) return this.serializeRole(role);

    // "Yetkilendirme" yetkisi her zaman kalır (kilit)
    const permissions = unique(payload.permissions).filter(isPermission);
    if (!permissions.includes(ADMIN_LOCKED_PERMISSION)) {
      permissions.push(ADMIN_LOCKED_PERMISSION);
    }

    const updated = await this.roleRepository.update(role.id, { permissions });
    return this.serializeRole(updated);
  }

  async remove(roleId: number): Promise<void> {
    const role = await this.findRoleOrThrow(roleId);

    if (role.isSystem) {
      throw new AppError("Admin rolü silinemez.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "SYSTEM_ROLE_LOCKED",
      });
    }

    if (role._count.users > 0) {
      throw new AppError(
        "Bu rolde kişiler var. Silmeden önce kişileri başka bir role taşıyın.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "ROLE_IN_USE",
        },
      );
    }

    if (role._count.teams > 0) {
      throw new AppError(
        "Bu rol bir ekibe verilmiş. Silmeden önce Ekipler'den kaldırın.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "ROLE_IN_USE_BY_TEAM",
        },
      );
    }

    await this.roleRepository.delete(roleId);
  }

  /* ---------- Kişilerin rolleri ---------- */

  async listUsers(): Promise<UserAccessItem[]> {
    const [users, inbox] = await Promise.all([
      this.roleRepository.findUsersWithAccess(),
      this.roleRepository.findInboxAccessSources(),
    ]);
    return users.map((user) => this.serializeUser(user, inbox));
  }

  async updateUserAccess(
    actorId: number,
    userId: number,
    payload: UpdateUserAccessInput,
  ): Promise<UserAccessItem> {
    if (userId === actorId) {
      throw new AppError(
        "Kendi rollerinizi ve izinlerinizi değiştiremezsiniz; bunu başka bir yetkili yapmalı.",
        {
          statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: "CANNOT_CHANGE_OWN_ACCESS",
        },
      );
    }

    const user = await this.roleRepository.findUserWithAccess(userId);

    if (!user) {
      throw new AppError("Kişi bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "USER_NOT_FOUND",
      });
    }

    const roleIds = unique(payload.roleIds);
    const roles = await this.roleRepository.findManyByIds(roleIds);

    if (roles.length !== roleIds.length) {
      throw new AppError("Seçilen rollerden biri bulunamadı.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "ROLE_NOT_FOUND",
        errors: [{ field: "roleIds", message: "Geçersiz rol." }],
      });
    }

    // Admin rolünü sadece Admin verebilir / alabilir; Admin olan bir kişiye
    // de sadece başka bir Admin dokunabilir
    const actorIsAdmin = await this.roleRepository.userHasSystemRole(actorId);
    const targetIsAdmin = user.roleAssignments.some((a) => a.role.isSystem);
    const givesAdmin = roles.some((role) => role.isSystem);

    if (!actorIsAdmin && (targetIsAdmin || givesAdmin)) {
      throw new AppError("Admin rolünü sadece Admin yetkisi olan biri değiştirebilir.", {
        statusCode: HTTP_STATUS.FORBIDDEN,
        code: "ADMIN_ONLY",
      });
    }

    // Kişiye özel kapatılanlar: Admin'de olmaz (Admin her şeyi görür);
    // ana sayfa kapatılamaz. Gönderilmediyse mevcutlara dokunulmaz.
    const willBeAdmin = roles.some((role) => role.isSystem);
    const denied =
      payload.deniedPermissions === undefined
        ? undefined
        : willBeAdmin
          ? []
          : unique(payload.deniedPermissions).filter((p) => p !== "home:view");

    // Rolden zaten gelen izinleri "kişiye özel" olarak ayrıca saklamaya gerek
    // yok; kapatılan bir izin aynı anda kişiye özel açık da tutulmaz.
    const fromRoles = await this.permissionsOfRoles(roleIds);
    const extras = unique(payload.extraPermissions).filter(
      (p) => !fromRoles.has(p) && !(denied ?? []).some((d) => d === p),
    );

    await this.roleRepository.replaceUserAccess(
      userId,
      roleIds,
      extras,
      this.legacyRoleFor(roles),
      denied,
    );

    const [updated, inbox] = await Promise.all([
      this.roleRepository.findUserWithAccess(userId),
      this.roleRepository.findInboxAccessSources([userId]),
    ]);
    return this.serializeUser(updated!, inbox);
  }

  /* ---------- Yardımcılar ---------- */

  /**
   * Kişinin yönettiği ve üyesi olduğu ekiplerden gelen roller (tekrarsız).
   * Üyeye "geçmesin" denmiş ekip rolleri sayılmaz; yönetici her zaman alır.
   */
  private teamRolesOf(user: {
    teamMemberships: MembershipWithBlocks[];
    managedTeams: TeamWithRoleIds[];
  }): TeamRoleSource[] {
    const teams = [
      ...user.managedTeams.map((team) => ({ team, blocked: new Set<number>() })),
      ...user.teamMemberships.map((item) => ({
        team: item.team,
        blocked: new Set(item.roleBlocks.map((b) => b.roleId)),
      })),
    ];
    const seen = new Set<string>();
    const result: TeamRoleSource[] = [];
    for (const { team, blocked } of teams) {
      for (const { roleId } of team.roles) {
        if (blocked.has(roleId)) continue;
        const key = `${team.id}:${roleId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        result.push({ roleId, teamId: team.id, teamName: team.name });
      }
    }
    return result;
  }

  /** Üyesi olduğu ekiplerde bu kişiye "geçmesin" denmiş ekip rolleri */
  private blockedTeamRolesOf(user: {
    teamMemberships: MembershipWithBlocks[];
    managedTeams: TeamWithRoleIds[];
  }): TeamRoleSource[] {
    const managed = new Set(user.managedTeams.map((team) => team.id));
    return user.teamMemberships
      .filter((item) => !managed.has(item.team.id))
      .flatMap(({ team, roleBlocks }) =>
        roleBlocks.map(({ roleId }) => ({
          roleId,
          teamId: team.id,
          teamName: team.name,
        })),
      );
  }

  private async findRoleOrThrow(roleId: number): Promise<RoleRow> {
    const role = await this.roleRepository.findById(roleId);

    if (!role) {
      throw new AppError("Rol bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "ROLE_NOT_FOUND",
      });
    }

    return role;
  }

  private async actorHasRole(actorId: number, roleId: number) {
    const actor = await this.roleRepository.findUserWithAccess(actorId);
    if (!actor) return false;
    // Ekibinden gelen rol de "kendi rolü" sayılır
    return (
      actor.roleAssignments.some((a) => a.roleId === roleId) ||
      this.teamRolesOf(actor).some((item) => item.roleId === roleId)
    );
  }

  private async permissionsOfRoles(roleIds: number[]): Promise<Set<string>> {
    // Herkese açık izinler de "rolden geliyor" sayılır
    const set = new Set<string>(BASE_PERMISSIONS);

    for (const id of roleIds) {
      const role = await this.roleRepository.findById(id);
      if (!role) continue;
      if (role.isSystem) {
        return new Set(
          adminEffectivePermissions(
            role.permissions.map((item) => item.permission),
          ),
        );
      }
      for (const { permission } of role.permissions) set.add(permission);
    }

    return set;
  }

  /**
   * Eski `role` alanı: Admin > Araç yöneticisi > Çalışan.
   * Bütün route'lar requirePermission'a geçince kaldırılacak.
   */
  private legacyRoleFor(roles: { name: string; isSystem: boolean }[]): UserRole {
    if (roles.some((role) => role.isSystem)) return "ADMIN";
    if (roles.some((role) => role.name === VEHICLE_MANAGER_ROLE_NAME)) {
      return "VEHICLE_MANAGER";
    }
    return "USER";
  }

  private serializeRole(role: RoleRow): RoleListItem {
    return {
      id: role.id,
      name: role.name,
      isSystem: role.isSystem,
      userCount: role._count.users,
      teamCount: role._count.teams,
      permissions: role.isSystem
        ? adminEffectivePermissions(
            role.permissions.map((item) => item.permission),
          )
        : role.permissions
            .map((item) => item.permission)
            .filter((p): p is Permission => isPermission(p)),
    };
  }

  private serializeUser(user: {
    id: number;
    firstName: string;
    lastName: string;
    email: string;
    isActive: boolean;
    roleAssignments: { roleId: number }[];
    teamMemberships: MembershipWithBlocks[];
    managedTeams: TeamWithRoleIds[];
    extraPermissions: { permission: string }[];
    deniedPermissions: { permission: string }[];
    profile?: { workType: string | null } | null;
  }, inbox: InboxAccessSources): UserAccessItem {
    const workType = user.profile?.workType;
    return {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      isActive: user.isActive,
      roleIds: user.roleAssignments.map((item) => item.roleId),
      teamRoles: this.teamRolesOf(user),
      blockedTeamRoles: this.blockedTeamRolesOf(user),
      extraPermissions: user.extraPermissions
        .map((item) => item.permission)
        .filter((p): p is Permission => isPermission(p)),
      deniedPermissions: user.deniedPermissions
        .map((item) => item.permission)
        .filter((p): p is Permission => isPermission(p)),
      inboxAccess: this.inboxAccessOf(user.id, inbox),
      leaveBlock:
        workType === "PART_TIME" || workType === "CONSULTANT" ? workType : null,
    };
  }

  /** Ekip yöneticiliği öncelikli gösterilir (ikisi birden olabilir) */
  private inboxAccessOf(
    userId: number,
    inbox: InboxAccessSources,
  ): InboxAccessSource | null {
    if (inbox.managerIds.has(userId)) return "TEAM_MANAGER";
    if (inbox.receivedIds.has(userId)) return "RECEIVED";
    return null;
  }

  private nameInUseError(): AppError {
    return new AppError("Bu adla bir rol zaten var.", {
      statusCode: HTTP_STATUS.CONFLICT,
      code: "ROLE_NAME_IN_USE",
      errors: [{ field: "name", message: "Bu ad zaten kullanılıyor." }],
    });
  }
}