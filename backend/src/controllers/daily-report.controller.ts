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

function requireRoleName(req: Request): string {
  const role = req.user?.role;

  if (!role) {
    throw new Error("Authenticated user information is missing.");
  }

  return role;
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

  // ---------- Gelen raporlar ----------

  getInbox = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const date =
        typeof req.query.date === "string" ? req.query.date : undefined;
      const result = await this.dailyReportService.getInbox(
        requireUserId(req),
        requireRoleName(req),
        date,
      );

      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };

  markRead = async (
    req: Request<{ id: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const report = await this.dailyReportService.markRead(
        requireUserId(req),
        requireRoleName(req),
        Number(req.params.id),
      );

      res.status(HTTP_STATUS.OK).json({ report });
    } catch (error) {
      next(error);
    }
  };

    getUnreadCount = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const count = await this.dailyReportService.getUnreadCount(
        requireUserId(req),
        requireRoleName(req),
      );

      res.status(HTTP_STATUS.OK).json({ count });
    } catch (error) {
      next(error);
    }
  };
  
  // ---------- Dosya ekleri ----------

  uploadAttachment = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const reportDate =
        typeof req.body?.reportDate === "string"
          ? req.body.reportDate
          : undefined;
      const report = await this.dailyReportService.addAttachment(
        requireUserId(req),
        reportDate,
        req.file as Express.Multer.File,
      );

      res.status(HTTP_STATUS.OK).json({ report });
    } catch (error) {
      next(error);
    }
  };

  deleteAttachment = async (
    req: Request<{ id: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const report = await this.dailyReportService.deleteAttachment(
        requireUserId(req),
        Number(req.params.id),
      );

      res.status(HTTP_STATUS.OK).json({ report });
    } catch (error) {
      next(error);
    }
  };

  /** Dosyayı açar: PDF ve görseller tarayıcıda gösterilir, diğerleri indirilir. */
  downloadAttachment = async (
    req: Request<{ id: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const token = typeof req.query.token === "string" ? req.query.token : "";
      const file = await this.dailyReportService.getAttachmentFile(
        Number(req.params.id),
        token,
      );

      res.setHeader("Content-Type", file.mimeType);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader(
        "Content-Disposition",
        `${file.inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      );

      res.sendFile(file.path, (error) => {
        if (error && !res.headersSent) next(error);
      });
    } catch (error) {
      next(error);
    }
  };
}