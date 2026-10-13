import type { NextFunction, Request, Response } from "express";

import type { AssignmentService } from "../services/assignment.service.js";
import type {
  CreateAssignmentInput,
  UpdateAssignmentInput,
} from "../types/assignment.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type AssignmentParams = { id: string };

export class AssignmentController {
  constructor(private readonly assignmentService: AssignmentService) {}

  list = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const assignments = await this.assignmentService.list(
        String(req.query.from),
        String(req.query.to),
      );
      res.status(HTTP_STATUS.OK).json({ assignments });
    } catch (error) {
      next(error);
    }
  };

  create = async (
    req: Request<Record<string, never>, unknown, CreateAssignmentInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const actorId = req.user?.id;

      if (!actorId) {
        throw new Error("Authenticated user information is missing.");
      }

      const result = await this.assignmentService.create(actorId, req.body);
      res.status(HTTP_STATUS.CREATED).json(result);
    } catch (error) {
      next(error);
    }
  };

  update = async (
    req: Request<AssignmentParams, unknown, UpdateAssignmentInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const assignment = await this.assignmentService.update(
        Number(req.params.id),
        req.body,
      );
      res.status(HTTP_STATUS.OK).json({ assignment });
    } catch (error) {
      next(error);
    }
  };

  remove = async (
    req: Request<AssignmentParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const result = await this.assignmentService.remove(Number(req.params.id));
      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };
}
