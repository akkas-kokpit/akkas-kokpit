import type { NextFunction, Request, Response } from "express";

import type { DailyEntryService } from "../services/daily-entry.service.js";
import type {
  CreateDailyEntryInput,
  UpdateDailyEntryInput,
} from "../types/daily-entry.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type EntryParams = { id: string };

function requireUserId(req: Request): number {
  const userId = req.user?.id;

  if (!userId) {
    throw new Error("Authenticated user information is missing.");
  }

  return userId;
}

export class DailyEntryController {
  constructor(private readonly dailyEntryService: DailyEntryService) { }

  getMyDay = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const date =
        typeof req.query.date === "string" ? req.query.date : undefined;
      const result = await this.dailyEntryService.getMyDay(
        requireUserId(req),
        date,
      );

      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };

  getUpcoming = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const entries = await this.dailyEntryService.getUpcoming(
        requireUserId(req),
      );

      res.status(HTTP_STATUS.OK).json({ entries });
    } catch (error) {
      next(error);
    }
  };

  create = async (
    req: Request<Record<string, never>, unknown, CreateDailyEntryInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const entry = await this.dailyEntryService.create(
        requireUserId(req),
        req.body,
      );

      res.status(HTTP_STATUS.CREATED).json({ entry });
    } catch (error) {
      next(error);
    }
  };

  update = async (
    req: Request<EntryParams, unknown, UpdateDailyEntryInput>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const entry = await this.dailyEntryService.update(
        requireUserId(req),
        Number(req.params.id),
        req.body,
      );

      res.status(HTTP_STATUS.OK).json({ entry });
    } catch (error) {
      next(error);
    }
  };

  remove = async (
    req: Request<EntryParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      await this.dailyEntryService.remove(
        requireUserId(req),
        Number(req.params.id),
      );

      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };


  addPhoto = async (
    req: Request<EntryParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const entry = await this.dailyEntryService.addPhoto(
        requireUserId(req),
        Number(req.params.id),
        // entryPhotoUpload dosyasız isteği geçirmez
        req.file!.buffer,
      );

      res.status(HTTP_STATUS.CREATED).json({ entry });
    } catch (error) {
      next(error);
    }
  };

  removePhoto = async (
    req: Request<EntryParams & { photoId: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      await this.dailyEntryService.removePhoto(
        requireUserId(req),
        Number(req.params.id),
        Number(req.params.photoId),
      );

      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  servePhoto = async (
    req: Request<{ token: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const file = await this.dailyEntryService.getPhotoFile(req.params.token);

      res.setHeader("Content-Type", file.mimeType);
      res.setHeader("Content-Disposition", "inline");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "private, max-age=3600");

      res.sendFile(file.path, { cacheControl: false }, (error) => {
        if (error && !res.headersSent) next(error);
      });
    } catch (error) {
      next(error);
    }
  };
}
