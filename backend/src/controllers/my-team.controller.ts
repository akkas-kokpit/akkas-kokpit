import type { NextFunction, Request, Response } from "express";

import type { MyTeamService } from "../services/my-team.service.js";
import { HTTP_STATUS } from "../utils/http-status.js";

export class MyTeamController {
  constructor(private readonly myTeamService: MyTeamService) { }

  /** Ekibim: GET /my-team */
  getOverview = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const user = req.user;
      if (!user?.id || !user.role) {
        throw new Error("Authenticated user information is missing.");
      }

      const result = await this.myTeamService.getOverview(user.id, user.role);
      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };
}
