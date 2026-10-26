import type { NextFunction, Request, Response } from "express";

import { INACTIVITY_LIMIT_MS } from "../constants/auth.js";
import type { ModuleCode } from "../constants/modules.js";
import type { Permission } from "../constants/permissions.js";
import { AppError } from "../errors/app-error.js";
import type { UserRole } from "../generated/prisma/client.js";
import { AuthSessionRepository } from "../repositories/auth-session.repository.js";
import { collectPermissions } from "../utils/effective-permissions.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { verifyAccessToken } from "../utils/jwt.js";

const authSessionRepository = new AuthSessionRepository();

export const authenticate = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const authorizationHeader = req.headers.authorization;

    if (!authorizationHeader?.startsWith("Bearer ")) {
      throw new AppError("Oturum bilgisi bulunamadı.", {
        statusCode: HTTP_STATUS.UNAUTHORIZED,
        code: "AUTH_TOKEN_REQUIRED",
      });
    }

    const token = authorizationHeader.slice("Bearer ".length).trim();

    let payload: ReturnType<typeof verifyAccessToken>;

    try {
      payload = verifyAccessToken(token);
    } catch {
      throw new AppError("Oturum geçersiz veya süresi dolmuş.", {
        statusCode: HTTP_STATUS.UNAUTHORIZED,
        code: "INVALID_AUTH_TOKEN",
      });
    }

    const session = await authSessionRepository.findByIdWithUser(
      payload.sessionId,
    );
    const now = Date.now();

    if (
      !session ||
      session.userId !== payload.sub ||
      session.revokedAt ||
      session.expiresAt.getTime() <= now ||
      session.lastActivityAt.getTime() <= now - INACTIVITY_LIMIT_MS
    ) {
      throw new AppError("Oturum süresi doldu. Lütfen tekrar giriş yapın.", {
        statusCode: HTTP_STATUS.UNAUTHORIZED,
        code: "SESSION_EXPIRED",
      });
    }

    if (!session.user.isActive) {
      throw new AppError("Kullanıcı hesabı pasif durumda.", {
        statusCode: HTTP_STATUS.UNAUTHORIZED,
        code: "USER_INACTIVE",
      });
    }

    req.user = {
      id: session.user.id,
      role: session.user.role,
      mustChangePassword: session.user.mustChangePassword,
      modules: session.user.modules.map((item) => item.module.code),
      permissions: collectPermissions(session.user),
    };

    res.locals.authSessionId = session.id;
    next();
  } catch (error) {
    next(error);
  }
};

export const requirePasswordChanged = (
  req: Request,
  _res: Response,
  next: NextFunction,
): void => {
  if (req.user?.mustChangePassword) {
    next(
      new AppError("Devam etmek için şifrenizi değiştirmeniz gerekiyor.", {
        statusCode: HTTP_STATUS.FORBIDDEN,
        code: "PASSWORD_CHANGE_REQUIRED",
      }),
    );
    return;
  }

  next();
};

export const requireRole =
  (...roles: UserRole[]) =>
    (req: Request, _res: Response, next: NextFunction): void => {
      if (!req.user || !roles.includes(req.user.role)) {
        next(
          new AppError("Bu işlem için yetkiniz bulunmuyor.", {
            statusCode: HTTP_STATUS.FORBIDDEN,
            code: "FORBIDDEN",
          }),
        );
        return;
      }

      next();
    };
/**
 * İzin kontrolü. Verilen izinlerden en az biri kişide varsa geçer.
 * Örnek: requirePermission("vehicles:manage")
 */
export const requirePermission =
  (...permissions: Permission[]) =>
    (req: Request, _res: Response, next: NextFunction): void => {
      if (
        !req.user ||
        !permissions.some((permission) => req.user!.permissions.includes(permission))
      ) {
        next(
          new AppError("Bu işlem için yetkiniz bulunmuyor.", {
            statusCode: HTTP_STATUS.FORBIDDEN,
            code: "FORBIDDEN",
          }),
        );
        return;
      }

      next();
    };
/**
 * Modül (birim) kontrolü. Admin her zaman geçer; diğer kullanıcılarda
 * verilen modüllerden en az birinin atanmış olması gerekir.
 * Örnek: requireModule(MODULE_CODES.SALES)
 */
export const requireModule =
  (...codes: ModuleCode[]) =>
    (req: Request, _res: Response, next: NextFunction): void => {
      if (req.user?.role === "ADMIN") {
        next();
        return;
      }

      if (!req.user || !codes.some((code) => req.user!.modules.includes(code))) {
        next(
          new AppError("Bu modüle erişim yetkiniz bulunmuyor.", {
            statusCode: HTTP_STATUS.FORBIDDEN,
            code: "MODULE_FORBIDDEN",
          }),
        );
        return;
      }

      next();
    };