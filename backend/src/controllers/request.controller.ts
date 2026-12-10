import type { NextFunction, Request, Response } from "express";

import {
  addRequestCommentSchema,
  assignRequestSchema,
  changeRequestPrioritySchema,
  changeRequestStatusSchema,
  createRequestSchema,
  exportRequestsSchema,
  listRequestsSchema,
} from "../schemas/request.schema.js";
import type { RequestService, RequestViewer } from "../services/request.service.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type IdParams = { id: string };

/** Oturumdaki kişi (authenticate sonrası her zaman vardır) */
function viewerOf(req: Request): RequestViewer {
  return { id: req.user!.id, permissions: req.user!.permissions };
}

/**
 * Doğrulama ara katmanı (validate) isteği yalnızca kontrol eder; kırpılmış
 * ve varsayılanları doldurulmuş değerler burada şemadan yeniden alınır.
 */
export class RequestController {
  constructor(private readonly service: RequestService) {}

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { query } = listRequestsSchema.parse({ query: req.query });
      res.status(HTTP_STATUS.OK).json(await this.service.list(viewerOf(req), query.view));
    } catch (error) {
      next(error);
    }
  };

  summary = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.status(HTTP_STATUS.OK).json(await this.service.summary(viewerOf(req)));
    } catch (error) {
      next(error);
    }
  };

  unreadReplies = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.setHeader("Cache-Control", "no-store");
      res.status(HTTP_STATUS.OK).json({ replies: await this.service.unreadReplies(viewerOf(req)) });
    } catch (error) {
      next(error);
    }
  };

  people = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.status(HTTP_STATUS.OK).json(await this.service.people());
    } catch (error) {
      next(error);
    }
  };

  get = async (req: Request<IdParams>, res: Response, next: NextFunction): Promise<void> => {
    try {
      const request = await this.service.get(viewerOf(req), Number(req.params.id));
      res.status(HTTP_STATUS.OK).json({ request });
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { body } = createRequestSchema.parse({ body: req.body });
      const request = await this.service.create(viewerOf(req), body);
      res.status(HTTP_STATUS.CREATED).json({ request });
    } catch (error) {
      next(error);
    }
  };

  addComment = async (
    req: Request<IdParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const { params, body } = addRequestCommentSchema.parse({
        params: req.params,
        body: req.body,
      });
      const request = await this.service.addComment(
        viewerOf(req),
        params.id,
        body.body,
        body.internal,
      );
      res.status(HTTP_STATUS.OK).json({ request });
    } catch (error) {
      next(error);
    }
  };

  changeStatus = async (
    req: Request<IdParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const { params, body } = changeRequestStatusSchema.parse({
        params: req.params,
        body: req.body,
      });
      const request = await this.service.changeStatus(
        viewerOf(req),
        params.id,
        body.status,
        body.note,
      );
      res.status(HTTP_STATUS.OK).json({ request });
    } catch (error) {
      next(error);
    }
  };

  assign = async (req: Request<IdParams>, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { params, body } = assignRequestSchema.parse({
        params: req.params,
        body: req.body,
      });
      const request = await this.service.assign(
        viewerOf(req),
        params.id,
        body.assigneeId,
        body.note,
      );
      res.status(HTTP_STATUS.OK).json({ request });
    } catch (error) {
      next(error);
    }
  };

  changePriority = async (
    req: Request<IdParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const { params, body } = changeRequestPrioritySchema.parse({
        params: req.params,
        body: req.body,
      });
      const request = await this.service.changePriority(
        viewerOf(req),
        params.id,
        body.priority,
      );
      res.status(HTTP_STATUS.OK).json({ request });
    } catch (error) {
      next(error);
    }
  };

  uploadAttachment = async (
    req: Request<IdParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const request = await this.service.addAttachment(
        viewerOf(req),
        Number(req.params.id),
        req.file as Express.Multer.File,
      );
      res.status(HTTP_STATUS.OK).json({ request });
    } catch (error) {
      next(error);
    }
  };

  deleteAttachment = async (
    req: Request<IdParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const request = await this.service.deleteAttachment(
        viewerOf(req),
        Number(req.params.id),
      );
      res.status(HTTP_STATUS.OK).json({ request });
    } catch (error) {
      next(error);
    }
  };

  downloadAttachment = async (
    req: Request<IdParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const token = typeof req.query.token === "string" ? req.query.token : "";
      const file = await this.service.getAttachmentFile(Number(req.params.id), token);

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

  exportExcel = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { query } = exportRequestsSchema.parse({ query: req.query });
      const buffer = await this.service.exportExcel(viewerOf(req), query.view);

      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      );
      res.setHeader("Content-Disposition", 'attachment; filename="talepler.xlsx"');
      res.setHeader("Cache-Control", "private, no-store");
      res.status(HTTP_STATUS.OK).send(buffer);
    } catch (error) {
      next(error);
    }
  };
}
