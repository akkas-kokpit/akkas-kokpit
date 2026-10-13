import type { NextFunction, Request, Response } from "express";

import type { ReportService } from "../services/report.service.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
  buildDailyWorkbook,
  buildWeeklyWorkbook,
} from "../utils/report-excel.js";

const XLSX_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function sendWorkbook(res: Response, fileName: string, buffer: Buffer): void {
  res.setHeader("Content-Type", XLSX_TYPE);
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
  res.status(HTTP_STATUS.OK).send(buffer);
}

export class ReportController {
  constructor(private readonly reportService: ReportService) {}

  daily = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const report = await this.reportService.daily(String(req.query.date));
      res.status(HTTP_STATUS.OK).json({ report });
    } catch (error) {
      next(error);
    }
  };

  dailyExport = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const report = await this.reportService.daily(String(req.query.date));
      const buffer = await buildDailyWorkbook(report);
      sendWorkbook(res, `gunluk-arac-raporu-${report.date}.xlsx`, buffer);
    } catch (error) {
      next(error);
    }
  };

  weekly = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const report = await this.reportService.weekly(String(req.query.start));
      res.status(HTTP_STATUS.OK).json({ report });
    } catch (error) {
      next(error);
    }
  };

  weeklyExport = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const report = await this.reportService.weekly(String(req.query.start));
      const buffer = await buildWeeklyWorkbook(report);
      sendWorkbook(res, `haftalik-arac-raporu-${report.start}.xlsx`, buffer);
    } catch (error) {
      next(error);
    }
  };
}
