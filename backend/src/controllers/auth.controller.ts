import type { NextFunction, Request, Response } from "express";

import type { AuthService } from "../services/auth.service.js";
import type { ChangePasswordInput, LoginInput } from "../types/auth.js";
import { HTTP_STATUS } from "../utils/http-status.js";

export class AuthController {
  constructor(private readonly authService: AuthService) {}

  login = async (
    req: Request<Record<string, never>, unknown, LoginInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const result = await this.authService.login(req.body);

      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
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
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const sessionId = res.locals.authSessionId as string | undefined;

      if (!sessionId) {
        throw new Error("Authenticated session information is missing.");
      }

      await this.authService.logout(sessionId);
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };
}
