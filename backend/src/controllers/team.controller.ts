import type { NextFunction, Request, Response } from "express";

import type { TeamService } from "../services/team.service.js";
import type { CreateTeamInput, UpdateTeamInput } from "../types/team.js";
import { prisma } from "../config/env.js";
import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import {
  auditChange,
  auditJoin,
  auditListDiff,
  writeAudit,
} from "../utils/audit.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type IdParams = { id: string };

function requireActorId(req: Request): number {
  const actorId = req.user?.id;

  if (!actorId) {
    throw new Error("Authenticated user information is missing.");
  }

  return actorId;
}

const personName = (person: { firstName: string; lastName: string }) =>
  `${person.firstName} ${person.lastName}`;

/** Ekibin o anki adı, yöneticisi ve üyeleri (kayıt geçmişi için) */
async function teamSnapshot(id: number) {
  const team = await prisma.team
    .findUnique({
      where: { id },
      select: {
        name: true,
        manager: { select: { firstName: true, lastName: true } },
        members: {
          select: {
            user: { select: { firstName: true, lastName: true } },
            roleBlocks: { select: { teamRole: { select: { role: { select: { name: true } } } } } },
          },
        },
        roles: { select: { role: { select: { name: true } } } },
      },
    })
    .catch(() => null);
  if (!team) return null;
  return {
    name: team.name,
    manager: personName(team.manager),
    members: team.members.map((member) => personName(member.user)),
    noRole: team.members.flatMap((member) =>
      member.roleBlocks.map(
        (b) => `${personName(member.user)} (${b.teamRole.role.name})`,
      ),
    ),
    roles: team.roles.map((item) => item.role.name),
  };
}

/** Ekip rolü geçmeyen üyeler: "Ad Soyad (rol)" */
const noRoleNames = (team: {
  members: { firstName: string; lastName: string; blockedRoleIds: number[] }[];
  roles: { id: number; name: string }[];
}) =>
  team.members.flatMap((m) =>
    m.blockedRoleIds.map(
      (roleId) => `${personName(m)} (${team.roles.find((r) => r.id === roleId)?.name ?? roleId})`,
    ),
  );

export class TeamController {
  constructor(private readonly teamService: TeamService) {}

  list = async (
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const teams = await this.teamService.list();
      res.status(HTTP_STATUS.OK).json({ teams });
    } catch (error) {
      next(error);
    }
  };

  create = async (
    req: Request<Record<string, never>, unknown, CreateTeamInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const team = await this.teamService.create(requireActorId(req), req.body);

      await writeAudit({
        userId: req.user?.id ?? null,
        action: AuditAction.CREATE,
        module: AuditModule.TEAM,
        entityId: team.id,
        details: `Ekip oluşturuldu: ${team.name}, yönetici ${personName(team.manager)}${team.members.length ? `, üyeler: ${team.members.map(personName).join(", ")}` : ""}${team.roles.length ? `, roller: ${team.roles.map((role) => role.name).join(", ")}` : ""}${noRoleNames(team).length ? `, üyeye geçmeyen ekip rolleri: ${noRoleNames(team).join(", ")}` : ""}`,
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.CREATED).json({ team });
    } catch (error) {
      next(error);
    }
  };

  update = async (
    req: Request<IdParams, unknown, UpdateTeamInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const teamId = Number(req.params.id);
      const before = await teamSnapshot(teamId);
      const team = await this.teamService.update(
        requireActorId(req),
        teamId,
        req.body,
      );

      const changes = auditJoin([
        auditChange("Ad", before?.name, team.name),
        auditChange("Yönetici", before?.manager, personName(team.manager)),
        auditListDiff(before?.members ?? [], team.members.map(personName), {
          added: "eklenen üyeler",
          removed: "çıkarılan üyeler",
        }),
        auditListDiff(before?.roles ?? [], team.roles.map((role) => role.name), {
          added: "verilen roller",
          removed: "alınan roller",
        }),
        auditListDiff(before?.noRole ?? [], noRoleNames(team), {
          added: "üyeye geçmeyecek ekip rolleri",
          removed: "üyeye yeniden geçecek ekip rolleri",
        }),
      ]);
      // Hiçbir şey değişmediyse kayıt yazılmaz
      if (changes) {
        await writeAudit({
          userId: req.user?.id ?? null,
          action: AuditAction.UPDATE,
          module: AuditModule.TEAM,
          entityId: teamId,
          details: `Ekip güncellendi: ${team.name} — ${changes}`,
          ipAddress: req.ip,
        });
      }
      res.status(HTTP_STATUS.OK).json({ team });
    } catch (error) {
      next(error);
    }
  };

  remove = async (
    req: Request<IdParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const teamId = Number(req.params.id);
      const before = await teamSnapshot(teamId);
      await this.teamService.remove(teamId);

      await writeAudit({
        userId: req.user?.id ?? null,
        action: AuditAction.DELETE,
        module: AuditModule.TEAM,
        entityId: teamId,
        details: before
          ? `Ekip silindi: ${before.name} (yönetici ${before.manager}, ${before.members.length} üye)`
          : `Ekip silindi: #${teamId}`,
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };
}
