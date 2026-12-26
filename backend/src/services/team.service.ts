import { AppError } from "../errors/app-error.js";
import type { TeamRepository } from "../repositories/team.repository.js";
import type {
  CreateTeamInput,
  TeamItem,
  TeamRoleBlockInput,
  UpdateTeamInput,
} from "../types/team.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { isUniqueConstraintError } from "../utils/prisma-errors.js";

type TeamRow = NonNullable<Awaited<ReturnType<TeamRepository["findById"]>>>;

const unique = <T>(list: T[] = []): T[] => [...new Set(list)];

/** Yalnız ekipte kalan üyeler ve ekibin rolleri için; tekrarsız */
function cleanBlocks(
  blocks: TeamRoleBlockInput[],
  memberIds: number[],
  roleIds: number[],
): TeamRoleBlockInput[] {
  const seen = new Set<string>();
  return blocks.filter((b) => {
    const key = `${b.userId}:${b.roleId}`;
    if (seen.has(key) || !memberIds.includes(b.userId) || !roleIds.includes(b.roleId)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

/** Kişiye geçmeyen ekip rolleri: sıralı anahtar (önce / sonra karşılaştırmak için) */
const blocksOf = (blocks: TeamRoleBlockInput[], userId: number) =>
  blocks
    .filter((b) => b.userId === userId)
    .map((b) => b.roleId)
    .sort((a, b) => a - b)
    .join(",");

export class TeamService {
  constructor(private readonly teamRepository: TeamRepository) {}

  async list(): Promise<TeamItem[]> {
    const teams = await this.teamRepository.findAll();
    return teams.map((team) => this.serialize(team));
  }

  async create(actorId: number, payload: CreateTeamInput): Promise<TeamItem> {
    // Yönetici aynı zamanda üye olarak tutulmaz; pasif (işten ayrılmış)
    // kişiler ekibe hiç yazılmaz (ekran eski listeyi göndermiş olabilir)
    const memberIds = await this.withoutInactive(
      unique(payload.memberIds).filter((id) => id !== payload.managerId),
    );
    const roleIds = unique(payload.roleIds);
    const roleBlocks = cleanBlocks(payload.roleBlocks ?? [], memberIds, roleIds);
    await this.assertActive([payload.managerId], "manager");
    await this.assertActive(memberIds, "member");
    await this.assertRoles(roleIds);
    await this.assertNotSelfGrant(actorId, {
      peopleBefore: [],
      peopleAfter: [payload.managerId, ...memberIds],
      rolesBefore: [],
      rolesAfter: roleIds,
      blocksBefore: "",
      blocksAfter: blocksOf(roleBlocks, actorId),
    });

    try {
      const team = await this.teamRepository.create({
        name: payload.name.trim(),
        managerId: payload.managerId,
        memberIds,
        roleIds,
        roleBlocks,
      });
      await this.teamRepository.ensureReportReader(payload.managerId);
      return this.serialize(team);
    } catch (error) {
      if (isUniqueConstraintError(error)) throw this.nameInUseError();
      throw error;
    }
  }

  async update(
    actorId: number,
    teamId: number,
    payload: UpdateTeamInput,
  ): Promise<TeamItem> {
    const current = await this.teamRepository.findById(teamId);

    if (!current) {
      throw new AppError("Ekip bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "TEAM_NOT_FOUND",
      });
    }

    const managerId = payload.managerId ?? current.managerId;
    const memberIds = payload.memberIds
      ? unique(payload.memberIds)
      : current.members.map((member) => member.user.id);
    const existing = new Set([
      current.managerId,
      ...current.members.map((member) => member.user.id),
    ]);

    // İşten ayrılmış (pasif) üyeler kaydederken kendiliğinden çıkarılır:
    // ekipte kalmış olsun ya da ekran eski listeyi göndermiş olsun, hata verilmez.
    const statuses = await this.teamRepository.findPeopleStatus(
      memberIds.filter((id) => id !== managerId),
    );
    const droppedInactive = statuses
      .filter((person) => !person.isActive)
      .map((person) => person.id);
    const cleanMembers = memberIds.filter(
      (id) => id !== managerId && !droppedInactive.includes(id),
    );

    // Yeni seçilen yönetici ve yeni eklenen üyeler aktif olmalı
    if (payload.managerId !== undefined && payload.managerId !== current.managerId) {
      await this.assertActive([payload.managerId], "manager");
    }
    await this.assertActive(
      cleanMembers.filter((id) => !existing.has(id)),
      "member",
    );

    const rolesBefore = current.roles.map((item) => item.role.id);
    const roleIds = payload.roleIds ? unique(payload.roleIds) : undefined;
    if (roleIds) await this.assertRoles(roleIds);

    // Üyeye geçmeyen ekip rolleri: yalnız ekipte kalan üyeler ve ekibin rolleri
    const finalRoleIds = roleIds ?? rolesBefore;
    const blocksNow: TeamRoleBlockInput[] = current.members.flatMap((m) =>
      m.roleBlocks.map((b) => ({ userId: m.user.id, roleId: b.roleId })),
    );
    const roleBlocks = payload.roleBlocks
      ? cleanBlocks(payload.roleBlocks, cleanMembers, finalRoleIds)
      : undefined;
    const blocksAfter = cleanBlocks(roleBlocks ?? blocksNow, cleanMembers, finalRoleIds);

    await this.assertNotSelfGrant(actorId, {
      peopleBefore: [current.managerId, ...current.members.map((m) => m.user.id)],
      peopleAfter: [managerId, ...cleanMembers],
      rolesBefore,
      rolesAfter: roleIds ?? rolesBefore,
      blocksBefore: blocksOf(blocksNow, actorId),
      blocksAfter: blocksOf(blocksAfter, actorId),
    });

    try {
      const team = await this.teamRepository.update(teamId, {
        name: payload.name?.trim(),
        managerId: payload.managerId,
        // Yönetici değişip eski üyelerden biri yönetici olduysa listeden çıkar
        memberIds:
          payload.memberIds ||
          payload.managerId !== undefined ||
          droppedInactive.length > 0
            ? cleanMembers
            : undefined,
        roleIds,
        roleBlocks,
      });
      await this.teamRepository.ensureReportReader(managerId);
      return this.serialize(team);
    } catch (error) {
      if (isUniqueConstraintError(error)) throw this.nameInUseError();
      throw error;
    }
  }

  async remove(teamId: number): Promise<void> {
    const current = await this.teamRepository.findById(teamId);

    if (!current) {
      throw new AppError("Ekip bulunamadı.", {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "TEAM_NOT_FOUND",
      });
    }

    await this.teamRepository.remove(teamId);
  }

  /** Pasif (işten ayrılmış) kişileri listeden atar */
  private async withoutInactive(ids: number[]): Promise<number[]> {
    if (ids.length === 0) return ids;
    const statuses = await this.teamRepository.findPeopleStatus(ids);
    const inactive = new Set(statuses.filter((p) => !p.isActive).map((p) => p.id));
    return ids.filter((id) => !inactive.has(id));
  }

  /**
   * Yeni seçilen yönetici ya da üyeler aktif olmalı. Hata mesajı kimin,
   * neden ve ne yapılacağını söyler ("Seçilen kişilerden biri…" yerine).
   */
  private async assertActive(
    ids: number[],
    as: "manager" | "member",
  ): Promise<void> {
    const wanted = unique(ids);
    if (wanted.length === 0) return;

    const people = await this.teamRepository.findPeopleStatus(wanted);
    const inactive = people.filter((person) => !person.isActive);
    const missingCount = wanted.length - people.length;
    const names = inactive.map((p) => `${p.firstName} ${p.lastName}`.trim());

    if (inactive.length > 0) {
      const who = names.join(", ");
      const plural = inactive.length > 1;
      const message =
        as === "manager"
          ? `${who} pasif (işten ayrılmış) olduğu için ekip yöneticisi yapılamaz. Başka birini seç ya da önce Kişiler'den aktif yap.`
          : `${who} pasif (işten ayrılmış) ${plural ? "oldukları" : "olduğu"} için ekibe eklenemez. Üye listesinden çıkarıp tekrar kaydet.`;
      throw new AppError(message, {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "TEAM_PERSON_INACTIVE",
        errors: [{ field: as === "manager" ? "managerId" : "memberIds", message }],
      });
    }

    if (missingCount > 0) {
      const message =
        as === "manager"
          ? "Seçilen yönetici sistemde bulunamadı (silinmiş olabilir). Sayfayı yenileyip yeniden seç."
          : "Seçilen üyelerden biri sistemde bulunamadı (silinmiş olabilir). Sayfayı yenileyip tekrar dene.";
      throw new AppError(message, {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "TEAM_PERSON_NOT_FOUND",
        errors: [{ field: as === "manager" ? "managerId" : "memberIds", message }],
      });
    }
  }

  /** Roller var olmalı; Admin (sabit) rol ekibe verilemez */
  private async assertRoles(roleIds: number[]): Promise<void> {
    if (roleIds.length === 0) return;
    const roles = await this.teamRepository.findRoles(roleIds);

    if (roles.length !== roleIds.length) {
      throw new AppError("Seçilen rollerden biri bulunamadı.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "ROLE_NOT_FOUND",
        errors: [{ field: "roleIds", message: "Geçersiz rol." }],
      });
    }

    if (roles.some((role) => role.isSystem)) {
      throw new AppError("Admin rolü ekibe verilemez; kişiye tek tek verilir.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "SYSTEM_ROLE_NOT_FOR_TEAM",
        errors: [{ field: "roleIds", message: "Admin rolü ekibe verilemez." }],
      });
    }
  }

  /**
   * Kişi kendi yetkisini ekip üzerinden değiştiremesin (kişiye rol verirken
   * olduğu gibi). Admin hariç: kendisinin içinde olduğu (ya da olacağı) bir
   * ekibin rollerini değiştiremez, rolü olan bir ekibe kendini ekleyemez ya da
   * kendini çıkaramaz.
   */
  private async assertNotSelfGrant(
    actorId: number,
    change: {
      peopleBefore: number[];
      peopleAfter: number[];
      rolesBefore: number[];
      rolesAfter: number[];
      /** Kişiye bu ekipte geçmeyen ekip rolleri (önce / sonra) */
      blocksBefore: string;
      blocksAfter: string;
    },
  ): Promise<void> {
    const inBefore = change.peopleBefore.includes(actorId);
    const inAfter = change.peopleAfter.includes(actorId);
    if (!inBefore && !inAfter) return;

    const rolesChanged =
      change.rolesBefore.length !== change.rolesAfter.length ||
      change.rolesBefore.some((id) => !change.rolesAfter.includes(id));
    const hasRoles = change.rolesBefore.length > 0 || change.rolesAfter.length > 0;
    const blockChanged = change.blocksBefore !== change.blocksAfter && hasRoles;
    const affectsMe =
      rolesChanged || (inBefore !== inAfter && hasRoles) || blockChanged;
    if (!affectsMe) return;

    if (await this.teamRepository.isAdmin(actorId)) return;

    throw new AppError(
      "Bu değişiklik sizin kendi yetkilerinizi değiştirir (ekibin içindesiniz); bunu başka bir yetkili yapmalı.",
      {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "CANNOT_CHANGE_OWN_ACCESS",
      },
    );
  }

  private nameInUseError(): AppError {
    return new AppError("Bu adda bir ekip zaten var.", {
      statusCode: HTTP_STATUS.CONFLICT,
      code: "TEAM_NAME_IN_USE",
    });
  }

  private serialize(team: TeamRow): TeamItem {
    return {
      id: team.id,
      name: team.name,
      manager: team.manager,
      members: team.members.map((member) => ({
        ...member.user,
        blockedRoleIds: member.roleBlocks.map((b) => b.roleId),
      })),
      roles: team.roles.map((item) => item.role),
    };
  }
}
