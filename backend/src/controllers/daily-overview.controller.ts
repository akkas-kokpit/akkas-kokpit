import type { NextFunction, Request, Response } from "express";

import type { DailyOverviewService } from "../services/daily-overview.service.js";
import { buildDailyOverviewWorkbook } from "../utils/daily-overview-excel.js";
import { HTTP_STATUS } from "../utils/http-status.js";

function dateOf(req: Request): string | undefined {
  return typeof req.query.date === "string" ? req.query.date : undefined;
}

export class DailyOverviewController {
  constructor(private readonly service: DailyOverviewService) {}

  getDay = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const overview = await this.service.getDay(dateOf(req));
      res.status(HTTP_STATUS.OK).json({ overview });
    } catch (error) {
      next(error);
    }
  };

  exportDay = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const overview = await this.service.getDay(dateOf(req));
      const buffer = await buildDailyOverviewWorkbook(overview);

      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="gunluk-kayitlar-${overview.date}.xlsx"`,
      );
      res.status(HTTP_STATUS.OK).send(buffer);
    } catch (error) {
      next(error);
    }
  };
}
