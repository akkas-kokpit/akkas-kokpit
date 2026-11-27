import type { NextFunction, Request, Response } from "express";

import type { SalesVisitService } from "../services/sales-visit.service.js";
import type { SalesVisitInput } from "../types/sales-visit.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type VisitParams = { id: string };
type SubmitDayInput = { date: string };

function requireUserId(req: Request): number {
  const userId = req.user?.id;

  if (!userId) {
    throw new Error("Authenticated user information is missing.");
  }

  return userId;
}

export class SalesVisitController {
  constructor(private readonly salesVisitService: SalesVisitService) { }

  getMyDay = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const date =
        typeof req.query.date === "string" ? req.query.date : undefined;

      const day = await this.salesVisitService.getMyDay(
        requireUserId(req),
        date,
      );

      res.status(HTTP_STATUS.OK).json({ day });
    } catch (error) {
      next(error);
    }
  };

  create = async (
    req: Request<Record<string, never>, unknown, SalesVisitInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const visit = await this.salesVisitService.create(
        requireUserId(req),
        req.body,
        req.user!.permissions,
      );

      res.status(HTTP_STATUS.CREATED).json({ visit });
    } catch (error) {
      next(error);
    }
  };

  update = async (
    req: Request<VisitParams, unknown, SalesVisitInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const visit = await this.salesVisitService.update(
        requireUserId(req),
        Number(req.params.id),
        req.body,
        req.user!.permissions,
      );

      res.status(HTTP_STATUS.OK).json({ visit });
    } catch (error) {
      next(error);
    }
  };

  remove = async (
    req: Request<VisitParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      await this.salesVisitService.remove(
        requireUserId(req),
        Number(req.params.id),
      );

      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  submitDay = async (
    req: Request<Record<string, never>, unknown, SubmitDayInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const day = await this.salesVisitService.submitDay(
        requireUserId(req),
        req.body.date,
      );

      res.status(HTTP_STATUS.OK).json({ day });
    } catch (error) {
      next(error);
    }
  };
  list = async (
    req: Request<
      Record<string, never>,
      unknown,
      unknown,
      { from: string; to: string }
    >,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const visits = await this.salesVisitService.list(
        req.query.from,
        req.query.to,
        requireUserId(req),
      );

      res.status(HTTP_STATUS.OK).json({ visits });
    } catch (error) {
      next(error);
    }
  };

  search = async (
    req: Request<Record<string, never>, unknown, unknown, { q: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const visits = await this.salesVisitService.search(
        req.query.q,
        requireUserId(req),
      );

      res.status(HTTP_STATUS.OK).json({ visits });
    } catch (error) {
      next(error);
    }
  };

  firmHistory = async (
    req: Request<Record<string, never>, unknown, unknown, { firmName: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const visits = await this.salesVisitService.firmHistory(
        req.query.firmName,
        requireUserId(req),
      );

      res.status(HTTP_STATUS.OK).json({ visits });
    } catch (error) {
      next(error);
    }
  };
  getTeamDay = async (
    req: Request<
      Record<string, never>,
      unknown,
      unknown,
      { date: string; from?: string; to?: string }
    >,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const { date, from, to } = req.query;
      const team = await this.salesVisitService.getTeamDay(
        date,
        from && to ? { from, to } : undefined,
      );

      res.status(HTTP_STATUS.OK).json({ team });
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
      const count = await this.salesVisitService.getUnreadCount();

      res.status(HTTP_STATUS.OK).json({ count });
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
      await this.salesVisitService.markRead(Number(req.params.id));

      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  // ---------- Dosyalar (teklif vb.) ----------

  uploadAttachment = async (
    req: Request<VisitParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const visit = await this.salesVisitService.addAttachment(
        requireUserId(req),
        Number(req.params.id),
        req.file as Express.Multer.File,
      );

      res.status(HTTP_STATUS.OK).json({ visit });
    } catch (error) {
      next(error);
    }
  };

  deleteAttachment = async (
    req: Request<VisitParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const visit = await this.salesVisitService.deleteAttachment(
        requireUserId(req),
        Number(req.params.id),
      );

      res.status(HTTP_STATUS.OK).json({ visit });
    } catch (error) {
      next(error);
    }
  };

  /** Dosyayı açar: PDF ve görseller tarayıcıda gösterilir, diğerleri indirilir. */
  downloadAttachment = async (
    req: Request<VisitParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const token = typeof req.query.token === "string" ? req.query.token : "";
      const file = await this.salesVisitService.getAttachmentFile(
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
