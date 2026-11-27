import type { NextFunction, Request, Response } from "express";

import type { AuthService } from "../services/auth.service.js";
import type { ChangePasswordInput, LoginInput } from "../types/auth.js";
import { auditLogService } from "../services/audit-log.service.js";
import { AuditAction, AuditModule } from "../generated/prisma/client.js";
import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
  isValidPhotoStoredName,
  photoFilePath,
  removePhotoFile,
} from "../utils/profile-photo-storage.js";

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

  /** PUT /auth/me/photo: kişinin kendi profil fotoğrafını yükler / değiştirir */
  uploadPhoto = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const userId = req.user?.id;

      if (!userId || !req.file) {
        throw new Error("Authenticated user or uploaded file is missing.");
      }

      const result = await this.authService.updatePhoto(
        userId,
        req.file.filename,
        req.file.path,
      );

      await this.writeAuditLog({
        userId,
        action: AuditAction.UPDATE,
        module: AuditModule.USER,
        entityId: userId,
        details: "Kullanıcı profil fotoğrafını değiştirdi",
        ipAddress: req.ip,
      });

      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      // Kaydedilemeyen fotoğraf klasörde artık dosya olarak kalmasın
      await removePhotoFile(req.file?.filename);
      next(error);
    }
  };

  /** DELETE /auth/me/photo: profil fotoğrafını kaldırır */
  removePhoto = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const userId = req.user?.id;

      if (!userId) {
        throw new Error("Authenticated user information is missing.");
      }

      const result = await this.authService.removePhoto(userId);

      await this.writeAuditLog({
        userId,
        action: AuditAction.UPDATE,
        module: AuditModule.USER,
        entityId: userId,
        details: "Kullanıcı profil fotoğrafını kaldırdı",
        ipAddress: req.ip,
      });

      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };

  /**
   * GET /auth/photos/:storedName: profil fotoğrafını verir.
   * <img> etiketi token gönderemediği için giriş kontrolü yoktur;
   * dosya adı tahmin edilemez UUID olduğundan yalnızca adresi bilen görür.
   */
  servePhoto = (
    req: Request<{ storedName: string }>,
    res: Response,
    next: NextFunction,
  ): void => {
    const { storedName } = req.params;
    const notFound = new AppError("Fotoğraf bulunamadı.", {
      statusCode: HTTP_STATUS.NOT_FOUND,
      code: "PHOTO_NOT_FOUND",
    });

    if (!isValidPhotoStoredName(storedName)) {
      next(notFound);
      return;
    }

    // Frontend farklı adreste çalıştığı için fotoğrafın orada gösterilmesine izin ver
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("X-Content-Type-Options", "nosniff");

    // Fotoğraf değişince adı da değiştiği için uzun süre önbellekte tutulabilir
    res.sendFile(
      photoFilePath(storedName),
      { maxAge: "365d", immutable: true },
      (error) => {
        if (error && !res.headersSent) next(notFound);
      },
    );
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