import type { NextFunction, Request, Response } from "express";

import type { TeamService } from "../services/team.service.js";
import type { CreateTeamInput, UpdateTeamInput } from "../types/team.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type IdParams = { id: string };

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
      const team = await this.teamService.create(req.body);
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
      const team = await this.teamService.update(
        Number(req.params.id),
        req.body,
      );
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
      await this.teamService.remove(Number(req.params.id));
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };
}
