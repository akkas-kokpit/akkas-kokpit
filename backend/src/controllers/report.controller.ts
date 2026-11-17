import type { NextFunction, Request, Response } from "express";

import type { ReportService } from "../services/report.service.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { AppError } from "../errors/app-error.js";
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
  constructor(private readonly reportService: ReportService) { }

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

  updateManagerNote = async (
    req: Request<
      { assignmentId: string },
      unknown,
      { date: string; note: string }
    >,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const actorId = req.user?.id;

      if (!actorId) {
        throw new AppError("Oturum bilgisi bulunamadı.", {
          statusCode: HTTP_STATUS.UNAUTHORIZED,
          code: "UNAUTHORIZED",
        });
      }

      const managerNote = await this.reportService.updateManagerNote(
        actorId,
        Number(req.params.assignmentId),
        req.body.date,
        req.body.note,
      );

      res.status(HTTP_STATUS.OK).json({ managerNote });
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

  /** Aracın tüm yönetici notları, en yeni üstte */
  noteHistory = async (
    req: Request<{ vehicleId: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const items = await this.reportService.noteHistory(
        Number(req.params.vehicleId),
      );
      res.status(HTTP_STATUS.OK).json({ items });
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
