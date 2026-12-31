import type { NextFunction, Request, Response } from "express";

import type { RoleService } from "../services/role.service.js";
import type {
  CreateRoleInput,
  UpdateRoleInput,
  UpdateUserAccessInput,
} from "../types/role.js";
import { prisma } from "../config/env.js";
import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import {
  auditChange,
  auditJoin,
  auditListDiff,
  auditUserName,
  writeAudit,
} from "../utils/audit.js";
import { permissionHistorySchema } from "../schemas/role.schema.js";
import {
  EXPORT_PREFIX,
  listPermissionHistory,
  USER_ACCESS_PREFIX,
} from "../services/permission-history.service.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type IdParams = { id: string };

function requireActorId(req: Request): number {
  const actorId = req.user?.id;

  if (!actorId) {
    throw new Error("Authenticated user information is missing.");
  }

  return actorId;
}

/** Rolün o anki adı ve izinleri (kayıt geçmişi için) */
async function roleSnapshot(id: number) {
  return prisma.role
    .findUnique({
      where: { id },
      select: { name: true, permissions: { select: { permission: true } } },
    })
    .then((role) =>
      role
        ? { name: role.name, permissions: role.permissions.map((p) => p.permission) }
        : null,
    )
    .catch(() => null);
}

/** Kişinin rolleri (adlarıyla) ve kişiye özel izinleri */
async function userAccessSnapshot(userId: number) {
  const [roles, extras, denied] = await Promise.all([
    prisma.userRoleAssignment
      .findMany({ where: { userId }, select: { role: { select: { name: true } } } })
      .catch(() => []),
    prisma.userPermission
      .findMany({ where: { userId }, select: { permission: true } })
      .catch(() => []),
    prisma.userPermissionDeny
      .findMany({ where: { userId }, select: { permission: true } })
      .catch(() => []),
  ]);
  return {
    roles: roles.map((item) => item.role.name),
    extras: extras.map((item) => item.permission),
    denied: denied.map((item) => item.permission),
  };
}

export class RoleController {
  constructor(private readonly roleService: RoleService) {}

  list = async (
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const roles = await this.roleService.list();
      res.status(HTTP_STATUS.OK).json({ roles });
    } catch (error) {
      next(error);
    }
  };

  create = async (
    req: Request<Record<string, never>, unknown, CreateRoleInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const role = await this.roleService.create(req.body);

      await writeAudit({
        userId: req.user?.id ?? null,
        action: AuditAction.CREATE,
        module: AuditModule.PERMISSION,
        entityId: role.id,
        details: `Rol oluşturuldu: ${role.name}${role.permissions.length ? ` — izinler: ${role.permissions.join(", ")}` : ""}`,
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.CREATED).json({ role });
    } catch (error) {
      next(error);
    }
  };

  update = async (
    req: Request<IdParams, unknown, UpdateRoleInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const actorId = requireActorId(req);
      const roleId = Number(req.params.id);
      const before = await roleSnapshot(roleId);
      const role = await this.roleService.update(actorId, roleId, req.body);

      const changes = auditJoin([
        auditChange("Ad", before?.name, role.name),
        auditListDiff(before?.permissions ?? [], role.permissions, {
          added: "verilen izinler",
          removed: "kaldırılan izinler",
        }),
      ]);
      // Hiçbir şey değişmediyse kayıt yazılmaz
      if (changes) {
        await writeAudit({
          userId: actorId,
          action: AuditAction.UPDATE,
          module: AuditModule.PERMISSION,
          entityId: roleId,
          details: `Rol güncellendi: ${role.name} — ${changes}`,
          ipAddress: req.ip,
        });
      }
      res.status(HTTP_STATUS.OK).json({ role });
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
      const roleId = Number(req.params.id);
      const before = await roleSnapshot(roleId);
      await this.roleService.remove(roleId);

      await writeAudit({
        userId: req.user?.id ?? null,
        action: AuditAction.DELETE,
        module: AuditModule.PERMISSION,
        entityId: roleId,
        details: `Rol silindi: ${before?.name ?? `#${roleId}`}`,
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  history = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const { query } = permissionHistorySchema.parse({ query: req.query });
      res.status(HTTP_STATUS.OK).json(await listPermissionHistory(query));
    } catch (error) {
      next(error);
    }
  };

  logMatrixExport = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      await writeAudit({
        userId: requireActorId(req),
        action: AuditAction.CREATE,
        module: AuditModule.PERMISSION,
        details: EXPORT_PREFIX,
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  listUsers = async (
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const users = await this.roleService.listUsers();
      res.status(HTTP_STATUS.OK).json({ users });
    } catch (error) {
      next(error);
    }
  };

  updateUserAccess = async (
    req: Request<IdParams, unknown, UpdateUserAccessInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const actorId = requireActorId(req);
      const userId = Number(req.params.id);
      const before = await userAccessSnapshot(userId);
      const user = await this.roleService.updateUserAccess(
        actorId,
        userId,
        req.body,
      );
      const after = await userAccessSnapshot(userId);

      const changes = auditJoin([
        auditListDiff(before.roles, after.roles, {
          added: "verilen roller",
          removed: "alınan roller",
        }),
        auditListDiff(before.extras, after.extras, {
          added: "kişiye özel verilen izinler",
          removed: "kişiye özel kaldırılan izinler",
        }),
        auditListDiff(before.denied, after.denied, {
          added: "kişiye özel kapatılan izinler",
          removed: "kapatması kaldırılan izinler",
        }),
      ]);
      // Hiçbir şey değişmediyse kayıt yazılmaz
      if (changes) {
        await writeAudit({
          userId: actorId,
          action: AuditAction.UPDATE,
          module: AuditModule.PERMISSION,
          entityId: userId,
          details: `${USER_ACCESS_PREFIX}${await auditUserName(userId)} — ${changes}`,
          ipAddress: req.ip,
        });
      }
      res.status(HTTP_STATUS.OK).json({ user });
    } catch (error) {
      next(error);
    }
  };
}