import type { NextFunction, Request, Response } from "express";

import type { TrainingService } from "../services/training.service.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import type { TrainingFileKind } from "../utils/training-storage.js";

type IdParams = { id: string };
type FileParams = { id: string; kind: TrainingFileKind };

const viewerOf = (req: Request) => ({
  id: req.user!.id,
  permissions: req.user!.permissions,
});

/** Tarayıcı ölçtüğü süreyi metin olarak gönderir ("83.4") */
function parseDuration(value: unknown): number | null {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0 && seconds < 24 * 60 * 60
    ? Math.round(seconds)
    : null;
}

export class TrainingController {
  constructor(private readonly trainingService: TrainingService) {}

  list = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const topics = await this.trainingService.listForViewer(viewerOf(req));
      res.status(HTTP_STATUS.OK).json({ topics });
    } catch (error) {
      next(error);
    }
  };

  listAll = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const topics = await this.trainingService.listAll(viewerOf(req));
      res.status(HTTP_STATUS.OK).json({ topics });
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const topic = await this.trainingService.create(req.body, req.user!.id);
      res.status(HTTP_STATUS.CREATED).json({ topic });
    } catch (error) {
      next(error);
    }
  };

  update = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      const topic = await this.trainingService.update(
        Number(req.params.id),
        req.body,
        req.user!.id,
      );
      res.status(HTTP_STATUS.OK).json({ topic });
    } catch (error) {
      next(error);
    }
  };

  remove = async (req: Request<IdParams>, res: Response, next: NextFunction) => {
    try {
      await this.trainingService.remove(Number(req.params.id));
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  reorder = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { pageHref, category, ids } = req.body;
      await this.trainingService.reorder(
        pageHref ? { pageHref } : { category },
        ids,
      );
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  setWatched = async (
    req: Request<IdParams>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      await this.trainingService.setWatched(
        viewerOf(req),
        Number(req.params.id),
        req.body.watched === true,
      );
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  uploadFile = async (
    req: Request<FileParams>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const topic = await this.trainingService.attachFile(
        Number(req.params.id),
        req.params.kind,
        req.file!,
        req.params.kind === "video" ? parseDuration(req.body?.duration) : null,
        req.user!.id,
      );
      res.status(HTTP_STATUS.OK).json({ topic });
    } catch (error) {
      next(error);
    }
  };

  deleteFile = async (
    req: Request<FileParams>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const topic = await this.trainingService.detachFile(
        Number(req.params.id),
        req.params.kind,
        req.user!.id,
      );
      res.status(HTTP_STATUS.OK).json({ topic });
    } catch (error) {
      next(error);
    }
  };

  /** Dosyanın süreli bağlantısı: { path: "/trainings/files/<anahtar>" } */
  fileLink = async (
    req: Request<FileParams>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const token = await this.trainingService.fileToken(
        viewerOf(req),
        Number(req.params.id),
        req.params.kind,
      );
      res.status(HTTP_STATUS.OK).json({ path: `/trainings/files/${token}` });
    } catch (error) {
      next(error);
    }
  };

  /**
   * Dosyanın kendisi. Oturum başlığı gerekmez, bağlantıdaki anahtar yeterli.
   * sendFile parça parça okumayı (Range) destekler: video ileri sarılabilir.
   */
  serveFile = async (
    req: Request<{ token: string }>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const file = await this.trainingService.resolveFileToken(req.params.token);

      // ?indir=1: tarayıcı açmak yerine indirir (İndir düğmesi)
      const disposition = req.query.indir === "1" ? "attachment" : "inline";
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
