import type { NextFunction, Request, Response } from "express";

import type { AuthService } from "../services/auth.service.js";
import {
  myProfileService,
  type EmergencyContactInput,
  type UpdateMyProfileInput,
} from "../services/my-profile.service.js";
import type { ChangePasswordInput, LoginInput } from "../types/auth.js";
import { auditLogService } from "../services/audit-log.service.js";
import { disclosureService } from "../services/disclosure.service.js";
import { findPermissionNews, markPermissionKnown } from "../utils/permission-grants.js";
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

  private requireUserId(req: Request): number {
    const userId = req.user?.id;
    if (!userId) throw new Error("Authenticated user information is missing.");
    return userId;
  }

  /** GET /auth/me/new-permissions: yeni verilmiş ve hiç girilmemiş yetkiler (menüde "Yeni" etiketi) */
  getMyNewPermissions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const news = await findPermissionNews(this.requireUserId(req));
      res.setHeader("Cache-Control", "no-store");
      res.status(HTTP_STATUS.OK).json(news);
    } catch (error) {
      next(error);
    }
  };

  /** POST /auth/me/known-permissions {permission}: kişi bu sayfaya girdi, artık "Yeni" değil */
  markMyPermissionKnown = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = (req.body ?? {}) as { permission?: unknown };
      const ok = await markPermissionKnown(this.requireUserId(req), body.permission);
      res.status(ok ? HTTP_STATUS.NO_CONTENT : HTTP_STATUS.BAD_REQUEST).end();
    } catch (error) {
      next(error);
    }
  };

  /** GET /auth/me/birthday: bugün kişinin doğum günü mü (tarihin kendisi gönderilmez) */
  getMyBirthday = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const today = await myProfileService.isBirthdayToday(this.requireUserId(req));
      res.setHeader("Cache-Control", "no-store");
      res.status(HTTP_STATUS.OK).json({ today });
    } catch (error) {
      next(error);
    }
  };

  /** GET /auth/me/disclosure: aydınlatma metni ve kişinin güncel sürümü okuyup okumadığı */
  getMyDisclosure = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const status = await disclosureService.getStatus(this.requireUserId(req));
      res.setHeader("Cache-Control", "no-store");
      res.status(HTTP_STATUS.OK).json(status);
    } catch (error) {
      next(error);
    }
  };

  /** POST /auth/me/disclosure/acknowledge: "Okudum ve anladım" kaydı */
  acknowledgeDisclosure = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = (req.body ?? {}) as { version?: unknown };
      const status = await disclosureService.acknowledge(this.requireUserId(req), body.version, {
        ipAddress: req.ip,
        userAgent: req.get("user-agent"),
      });
      res.status(HTTP_STATUS.OK).json(status);
    } catch (error) {
      next(error);
    }
  };

  /** GET /auth/me/profile: Profilim sayfası */
  getMyProfile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const profile = await myProfileService.get(this.requireUserId(req));
      res.status(HTTP_STATUS.OK).json({ profile });
    } catch (error) {
      next(error);
    }
  };

  /** PATCH /auth/me/profile: kişinin kendi kişisel bilgileri */
  updateMyProfile = async (
    req: Request<Record<string, never>, unknown, UpdateMyProfileInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const userId = this.requireUserId(req);
      const body = (req.body ?? {}) as UpdateMyProfileInput;
      const profile = await myProfileService.update(userId, body);
      await this.writeAuditLog({
        userId,
        action: AuditAction.UPDATE,
        module: AuditModule.PERSONNEL,
        entityId: userId,
        details: `Kullanıcı Profilim'den kendi bilgilerini güncelledi (${Object.keys(body).join(", ")})`,
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.OK).json({ profile });
    } catch (error) {
      next(error);
    }
  };

  /**
   * GET /auth/me/reveal/outlook-password ve
   * GET /auth/me/accounts/:accountId/reveal/password: kişinin kendi şifreleri
   */
  revealMyPassword = async (
    req: Request<{ accountId?: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const raw = req.params.accountId;
      const accountId = raw === undefined ? undefined : Number(raw);
      if (accountId !== undefined && (!Number.isInteger(accountId) || accountId <= 0)) {
        throw new AppError("Geçersiz hesap.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "INVALID_ID" });
      }
      const value = await myProfileService.revealOwnPassword(this.requireUserId(req), accountId);
      res.setHeader("Cache-Control", "no-store");
      res.status(HTTP_STATUS.OK).json({ value });
    } catch (error) {
      next(error);
    }
  };
  /**
     * POST /auth/me/emergency-contacts. Eklenen kişi 7 gün boyunca
   * PATCH / DELETE ile düzenlenip silinebilir, sonra kilitlenir.
   */
  addEmergencyContact = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = this.requireUserId(req);
      const profile = await myProfileService.addEmergencyContact(
        userId,
        (req.body ?? {}) as EmergencyContactInput,
      );
      await this.writeAuditLog({
        userId,
        action: AuditAction.CREATE,
        module: AuditModule.PERSONNEL,
        entityId: userId,
        details: "Kullanıcı Profilim'den acil durum kişisi ekledi",
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.OK).json({ profile });
    } catch (error) {
      next(error);
    }
  };


  private parseContactId(req: Request): number {
    const id = Number(req.params.contactId);
    if (!Number.isInteger(id) || id <= 0) {
      throw new AppError("Geçersiz kayıt.", { statusCode: HTTP_STATUS.BAD_REQUEST, code: "INVALID_ID" });
    }
    return id;
  }

  /** PATCH /auth/me/emergency-contacts/:contactId (eklendikten sonra 7 gün) */
  updateEmergencyContact = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = this.requireUserId(req);
      const contactId = this.parseContactId(req);
      const profile = await myProfileService.updateEmergencyContact(
        userId,
        contactId,
        (req.body ?? {}) as EmergencyContactInput,
      );
      await this.writeAuditLog({
        userId,
        action: AuditAction.UPDATE,
        module: AuditModule.PERSONNEL,
        entityId: userId,
        details: `Kullanıcı Profilim'den acil durum kişisini güncelledi. Kayıt ID: ${contactId}.`,
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.OK).json({ profile });
    } catch (error) {
      next(error);
    }
  };

  /** DELETE /auth/me/emergency-contacts/:contactId (eklendikten sonra 7 gün) */
  deleteEmergencyContact = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = this.requireUserId(req);
      const contactId = this.parseContactId(req);
      const profile = await myProfileService.deleteEmergencyContact(userId, contactId);
      await this.writeAuditLog({
        userId,
        action: AuditAction.DELETE,
        module: AuditModule.PERSONNEL,
        entityId: userId,
        details: `Kullanıcı Profilim'den acil durum kişisini sildi. Kayıt ID: ${contactId}.`,
        ipAddress: req.ip,
      });
      res.status(HTTP_STATUS.OK).json({ profile });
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