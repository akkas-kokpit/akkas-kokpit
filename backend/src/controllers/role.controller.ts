import type { NextFunction, Request, Response } from "express";

import type { RoleService } from "../services/role.service.js";
import type {
  CreateRoleInput,
  UpdateRoleInput,
  UpdateUserAccessInput,
} from "../types/role.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type IdParams = { id: string };

function requireActorId(req: Request): number {
  const actorId = req.user?.id;

  if (!actorId) {
    throw new Error("Authenticated user information is missing.");
  }

  return actorId;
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
      const role = await this.roleService.update(
        requireActorId(req),
        Number(req.params.id),
        req.body,
      );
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
      await this.roleService.remove(Number(req.params.id));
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
      const user = await this.roleService.updateUserAccess(
        requireActorId(req),
        Number(req.params.id),
        req.body,
      );
      res.status(HTTP_STATUS.OK).json({ user });
    } catch (error) {
      next(error);
    }
  };
}