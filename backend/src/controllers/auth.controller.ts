import type { NextFunction, Request, Response } from "express";

import type { AuthService } from "../services/auth.service.js";
import type { ChangePasswordInput, LoginInput } from "../types/auth.js";
import { auditLogService } from "../services/audit-log.service.js";
import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import { HTTP_STATUS } from "../utils/http-status.js";

export class AuthController {
  constructor(private readonly authService: AuthService) { }

  private async writeAuditLog(
    input: Parameters<typeof auditLogService.create>[0],
  ): Promise<void> {
    try {
      await auditLogService.create(input);
    } catch (error) {
      console.error("Audit log kaydedilemedi:", error);
    }
  }

  login = async (
    req: Request<Record<string, never>, unknown, LoginInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const result = await this.authService.login(req.body);
      await this.writeAuditLog({
        userId: result.user.id,
        action: AuditAction.LOGIN,
        module: AuditModule.AUTH,
        entityId: result.user.id,
        details: "Başarılı oturum açma",
        ipAddress: req.ip,
      });

      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      if (
        error !== null &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "INVALID_CREDENTIALS"
      ) {
        await this.writeAuditLog({
          action: AuditAction.LOGIN_FAILED,
          module: AuditModule.AUTH,
          details: "Başarısız oturum açma denemesi",
          ipAddress: req.ip,
        });
      }

      next(error);
    }
  };

  getProfile = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const userId = req.user?.id;

      if (!userId) {
        throw new Error("Authenticated user information is missing.");
      }

      const result = await this.authService.getProfile(userId);

      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };

  changePassword = async (
    req: Request<Record<string, never>, unknown, ChangePasswordInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const userId = req.user?.id;
      const sessionId = res.locals.authSessionId as string | undefined;

      if (!userId || !sessionId) {
        throw new Error("Authenticated session information is missing.");
      }

      const result = await this.authService.changePassword(
        userId,
        sessionId,
        req.body,
      );

      await this.writeAuditLog({
        userId,
        action: AuditAction.UPDATE,
        module: AuditModule.USER,
        entityId: userId,
        details: "Kullanıcı kendi şifresini değiştirdi",
        ipAddress: req.ip,
      });

      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };

  recordActivity = async (
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const sessionId = res.locals.authSessionId as string | undefined;

      if (!sessionId) {
        throw new Error("Authenticated session information is missing.");
      }

      await this.authService.recordActivity(sessionId);
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  logout = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const sessionId = res.locals.authSessionId as string | undefined;

      if (!sessionId) {
        throw new Error("Authenticated session information is missing.");
      }

      await this.authService.logout(sessionId);
      await this.writeAuditLog({
        userId: req.user?.id,
        action: AuditAction.LOGOUT,
        module: AuditModule.AUTH,
        entityId: req.user?.id,
        details: "Kullanıcı oturumunu kapattı",
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };
}
