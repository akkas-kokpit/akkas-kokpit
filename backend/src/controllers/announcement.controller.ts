import type { NextFunction, Request, Response } from "express";

import type { AnnouncementService } from "../services/announcement.service.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type IdParams = { id: string };
type AttachmentParams = { id: string; attachmentId: string };

export class AnnouncementController {
  constructor(private readonly announcementService: AnnouncementService) {}

  /** Açılır pencere için okunmamış duyurular */
  unread = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const announcements = await this.announcementService.listUnread(req.user!.id);
      res.setHeader("Cache-Control", "no-store");
      res.status(HTTP_STATUS.OK).json({ announcements });
    } catch (error) {
      next(error);
    }
  };

  list = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const announcements = await this.announcementService.listPublished(req.user!.id);
      res.setHeader("Cache-Control", "no-store");
      res.status(HTTP_STATUS.OK).json({ announcements });
    } catch (error) {
      next(error);
    }
  };

  markRead = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      await this.announcementService.markRead(req.user!.id, Number(req.params.id));
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  listAll = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await this.announcementService.listAll(req.user!.id);
      res.setHeader("Cache-Control", "no-store");
      res.status(HTTP_STATUS.OK).json(result);
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const announcement = await this.announcementService.create(req.body, req.user!.id);
      res.status(HTTP_STATUS.CREATED).json({ announcement });
    } catch (error) {
      next(error);
    }
  };

  update = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      const announcement = await this.announcementService.update(
        Number(req.params.id),
        req.body,
        req.user!.id,
      );
      res.status(HTTP_STATUS.OK).json({ announcement });
    } catch (error) {
      next(error);
    }
  };

  remove = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      await this.announcementService.remove(Number(req.params.id));
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  readers = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      const rows = await this.announcementService.readers(Number(req.params.id));
      res.setHeader("Cache-Control", "no-store");
      res.status(HTTP_STATUS.OK).json({ rows });
    } catch (error) {
      next(error);
    }
  };

  /* ---------- Görsel ve ekler ---------- */

  uploadImage = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      const announcement = await this.announcementService.setImage(
        Number(req.params.id),
        req.file!,
        req.user!.id,
      );
      res.status(HTTP_STATUS.OK).json({ announcement });
    } catch (error) {
      next(error);
    }
  };

  deleteImage = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      const announcement = await this.announcementService.removeImage(Number(req.params.id), req.user!.id);
      res.status(HTTP_STATUS.OK).json({ announcement });
    } catch (error) {
      next(error);
    }
  };

  uploadAttachment = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      const announcement = await this.announcementService.addAttachment(
        Number(req.params.id),
        req.file!,
        req.user!.id,
      );
      res.status(HTTP_STATUS.OK).json({ announcement });
    } catch (error) {
      next(error);
    }
  };

  deleteAttachment = async (req: Request<AttachmentParams>, res: Response, next: NextFunction) => {
    try {
      const announcement = await this.announcementService.removeAttachment(
        Number(req.params.id),
        Number(req.params.attachmentId),
        req.user!.id,
      );
      res.status(HTTP_STATUS.OK).json({ announcement });
    } catch (error) {
      next(error);
    }
  };

  /**
   * Dosyanın kendisi. Oturum başlığı gerekmez, bağlantıdaki anahtar yeterli.
   * PDF ve görsel tarayıcıda açılır; Word, Excel, PowerPoint indirilir.
   */
  serveFile = async (req: Request<{ token: string }>, res: Response, next: NextFunction) => {
    try {
      const file = await this.announcementService.resolveFileToken(req.params.token);

      // ?indir=1: tarayıcı açmak yerine indirir (İndir düğmesi)
      const disposition = file.inline && req.query.indir !== "1" ? "inline" : "attachment";
      res.setHeader("Content-Type", file.mimeType);
      res.setHeader(
        "Content-Disposition",
        `${disposition}; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      );
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.setHeader("X-Content-Type-Options", "nosniff");

      res.sendFile(file.path, (error) => {
        if (error && !res.headersSent) next(error);
      });
    } catch (error) {
      next(error);
    }
  };
}
