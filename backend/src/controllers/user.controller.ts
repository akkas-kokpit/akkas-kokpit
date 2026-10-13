import type { NextFunction, Request, Response } from "express";

import type { UserService } from "../services/user.service.js";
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
  constructor(private readonly userService: UserService) {}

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

  create = async (
    req: Request<Record<string, never>, unknown, CreateUserInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const user = await this.userService.create(req.body);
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
      res.status(HTTP_STATUS.OK).json({ user });
    } catch (error) {
      next(error);
    }
  };
}
