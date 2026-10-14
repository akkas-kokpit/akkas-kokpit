import type { NextFunction, Request, Response } from "express";

import type { DailyReportService } from "../services/daily-report.service.js";
import type { SaveReportInput } from "../types/daily-report.js";
import { HTTP_STATUS } from "../utils/http-status.js";

function requireUserId(req: Request): number {
  const userId = req.user?.id;

  if (!userId) {
    throw new Error("Authenticated user information is missing.");
  }

  return userId;
}

export class DailyReportController {
  constructor(private readonly dailyReportService: DailyReportService) {}

  getMyDay = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const date =
        typeof req.query.date === "string" ? req.query.date : undefined;
      const result = await this.dailyReportService.getMyDay(
        requireUserId(req),
        date,
      );

      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };

  getRecipientOptions = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const people = await this.dailyReportService.getRecipientOptions(
        requireUserId(req),
      );

      res.status(HTTP_STATUS.OK).json({ people });
    } catch (error) {
      next(error);
    }
  };

  getRecent = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const reports = await this.dailyReportService.getRecent(
        requireUserId(req),
      );

      res.status(HTTP_STATUS.OK).json({ reports });
    } catch (error) {
      next(error);
    }
  };

  saveDraft = async (
    req: Request<Record<string, never>, unknown, SaveReportInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const report = await this.dailyReportService.saveDraft(
        requireUserId(req),
        req.body,
      );

      res.status(HTTP_STATUS.OK).json({ report });
    } catch (error) {
      next(error);
    }
  };

  submit = async (
    req: Request<Record<string, never>, unknown, SaveReportInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const report = await this.dailyReportService.submit(
        requireUserId(req),
        req.body,
      );

      res.status(HTTP_STATUS.OK).json({ report });
    } catch (error) {
      next(error);
    }
  };
}
