import { AppError } from "../errors/app-error.js";
import type { TeamRepository } from "../repositories/team.repository.js";
import type {
  CreateTeamInput,
  TeamItem,
  UpdateTeamInput,
} from "../types/team.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { isUniqueConstraintError } from "../utils/prisma-errors.js";

type TeamRow = NonNullable<Awaited<ReturnType<TeamRepository["findById"]>>>;

const unique = <T>(list: T[] = []): T[] => [...new Set(list)];

export class TeamService {
  constructor(private readonly teamRepository: TeamRepository) {}

  async list(): Promise<TeamItem[]> {
    const teams = await this.teamRepository.findAll();
    return teams.map((team) => this.serialize(team));
  }

  async create(payload: CreateTeamInput): Promise<TeamItem> {
    // Yönetici aynı zamanda üye olarak tutulmaz
    const memberIds = unique(payload.memberIds).filter(
      (id) => id !== payload.managerId,
    );
    await this.assertActive([payload.managerId, ...memberIds]);

    try {
      const team = await this.teamRepository.create({
        name: payload.name.trim(),
        managerId: payload.managerId,
        memberIds,
      });
      await this.teamRepository.ensureReportReader(payload.managerId);
      return this.serialize(team);
    } catch (error) {
      if (isUniqueConstraintError(error)) throw this.nameInUseError();
      throw error;
    }
  }

  async update(teamId: number, payload: UpdateTeamInput): Promise<TeamItem> {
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
    const cleanMembers = memberIds.filter((id) => id !== managerId);

    if (payload.managerId !== undefined) {
      await this.assertActive([payload.managerId]);
    }
    if (payload.memberIds) {
      await this.assertActive(cleanMembers);
    }

    try {
      const team = await this.teamRepository.update(teamId, {
        name: payload.name?.trim(),
        managerId: payload.managerId,
        // Yönetici değişip eski üyelerden biri yönetici olduysa listeden çıkar
        memberIds:
          payload.memberIds || payload.managerId !== undefined
            ? cleanMembers
            : undefined,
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

  private async assertActive(ids: number[]): Promise<void> {
    const wanted = unique(ids);
    if (wanted.length === 0) return;

    const found = await this.teamRepository.countActiveUsers(wanted);

    if (found !== wanted.length) {
      throw new AppError("Seçilen kişilerden biri bulunamadı ya da pasif.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "TEAM_PERSON_INVALID",
      });
    }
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
      members: team.members.map((member) => member.user),
    };
  }
}
