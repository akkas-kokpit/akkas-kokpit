import type { NextFunction, Request, Response } from "express";

import type {
  CheckupReportService,
  ReportDownload,
} from "../services/checkup-report.service.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type CheckupParams = { id: string };
type FileParams = { id: string; fileId: string };

function sendDownload(
  res: Response,
  next: NextFunction,
  file: ReportDownload,
): void {
  res.setHeader("Content-Type", file.mimeType);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
  );

  res.sendFile(file.path, (error) => {
    if (error && !res.headersSent) next(error);
  });
}

export class CheckupReportController {
  constructor(private readonly reportService: CheckupReportService) {}

  state = async (
    req: Request<CheckupParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const report = await this.reportService.getState(Number(req.params.id));
      res.status(HTTP_STATUS.OK).json({ report });
    } catch (error) {
      next(error);
    }
  };

  generate = async (
    req: Request<CheckupParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const report = await this.reportService.generate(
        Number(req.params.id),
        req.user!.id,
      );
      res.status(HTTP_STATUS.CREATED).json({ report });
    } catch (error) {
      next(error);
    }
  };

  upload = async (
    req: Request<CheckupParams, unknown, { force?: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const report = await this.reportService.upload(
        Number(req.params.id),
        req.file as Express.Multer.File,
        req.body?.force === "true",
        req.user!.id,
      );
      res.status(HTTP_STATUS.CREATED).json({ report });
    } catch (error) {
      next(error);
    }
  };

  approve = async (
    req: Request<CheckupParams, unknown, { fileId: number }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const report = await this.reportService.approve(
        Number(req.params.id),
        req.body.fileId,
        req.user!.id,
      );
      res.status(HTTP_STATUS.OK).json({ report });
    } catch (error) {
      next(error);
    }
  };

  downloadWord = async (
    req: Request<FileParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const file = await this.reportService.getWordFile(
        Number(req.params.id),
        Number(req.params.fileId),
      );
      sendDownload(res, next, file);
    } catch (error) {
      next(error);
    }
  };

  downloadPdf = async (
    req: Request<CheckupParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const file = await this.reportService.getApprovedPdf(Number(req.params.id));
      sendDownload(res, next, file);
    } catch (error) {
      next(error);
    }
  };
}
