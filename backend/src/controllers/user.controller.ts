import type { NextFunction, Request, Response } from "express";

import type { UserService } from "../services/user.service.js";
import { auditLogService } from "../services/audit-log.service.js";
import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import type { CreateUserInput, UpdateUserInput } from "../types/user.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type UserParams = { id: string };

function requireActorId(req: Request): number {
  const actorId = req.user?.id;

  if (!actorId) {
    throw new Error("Authenticated user information is missing.");
  }

  return actorId;
}

export class UserController {
  constructor(private readonly userService: UserService) { }

  private async writeAuditLog(
    input: Parameters<typeof auditLogService.create>[0],
  ): Promise<void> {
    try {
      await auditLogService.create(input);
    } catch (error) {
      console.error("Kullanıcı yönetimi audit log kaydedilemedi:", error);
    }
  }

  list = async (
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const users = await this.userService.list();
      res.status(HTTP_STATUS.OK).json({ users });
    } catch (error) {
      next(error);
    }
  };

  /** GET /users/avatars: avatar rehberi (id, fotoğraf, cinsiyet) */
  listAvatars = async (
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const avatars = await this.userService.listAvatars();
      res.status(HTTP_STATUS.OK).json({ avatars });
    } catch (error) {
      next(error);
    }
  };

  create = async (
    req: Request<Record<string, never>, unknown, CreateUserInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const user = await this.userService.create(req.body);
      await this.writeAuditLog({
        userId: requireActorId(req),
        action: AuditAction.CREATE,
        module: AuditModule.USER,
        entityId: user.id,
        details: "Yeni kullanıcı oluşturuldu",
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.CREATED).json({ user });
    } catch (error) {
      next(error);
    }
  };

  update = async (
    req: Request<UserParams, unknown, UpdateUserInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const user = await this.userService.update(
        requireActorId(req),
        Number(req.params.id),
        req.body,
      );
      await this.writeAuditLog({
        userId: requireActorId(req),
        action: AuditAction.UPDATE,
        module: AuditModule.USER,
        entityId: user.id,
        details: "Kullanıcı bilgileri güncellendi",
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.OK).json({ user });

    } catch (error) {
      next(error);
    }
  };

  resetPassword = async (
    req: Request<UserParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const user = await this.userService.resetPassword(
        requireActorId(req),
        Number(req.params.id),
      );
      await this.writeAuditLog({
        userId: requireActorId(req),
        action: AuditAction.UPDATE,
        module: AuditModule.USER,
        entityId: user.id,
        details: "Yönetici tarafından kullanıcı şifresi sıfırlandı",
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.OK).json({ user });
    } catch (error) {
      next(error);
    }
  };
}
