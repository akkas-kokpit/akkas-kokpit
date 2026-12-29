import type { NextFunction, Request, Response } from "express";

import type { Permission } from "../constants/permissions.js";
import {
  addWorkTaskCommentSchema,
  createWorkTaskSchema,
  updateWorkTaskSchema,
  workTaskReportSchema,
  workTaskStatusSchema,
} from "../schemas/work-task.schema.js";
import type { WorkTaskReportService } from "../services/work-task-report.service.js";
import type { WorkTaskService, WorkTaskViewer } from "../services/work-task.service.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type TaskParams = { taskId: string };

/** Oturumdaki kişi (authenticate sonrası her zaman vardır) */
function viewerOf(req: Pick<Request, "user" | "ip">): WorkTaskViewer {
  // IP adresi denetim kaydına yazılır (kişi kartı ve oturum kayıtlarındaki gibi req.ip)
  return { id: req.user!.id, permissions: req.user!.permissions, ip: req.ip ?? null };
}

type Handler<P = Record<string, string>> = (
  req: Request<P>,
  res: Response,
  next: NextFunction,
) => Promise<void>;

export class WorkTaskController {
  constructor(
    private readonly service: WorkTaskService,
    private readonly reportService: WorkTaskReportService,
    /** Dosya bağlantısında kişinin güncel izinleri (oturum başlığı yok) */
    private readonly permissionsOf: (userId: number) => Promise<Permission[]>,
  ) {}

  /** Ortak try/catch: sonuç JSON olarak döner */
  private json<P>(run: (req: Request<P>) => Promise<unknown>, status: number = HTTP_STATUS.OK): Handler<P> {
    return async (req, res, next) => {
      try {
        res.status(status).json(await run(req));
      } catch (error) {
        next(error);
      }
    };
  }

  list = this.json((req) => this.service.listMine(viewerOf(req)));

  listAll = this.json((req) => this.service.listAll(viewerOf(req)));

  options = this.json((req) => this.service.options(viewerOf(req)));

  summary = this.json((req) => this.service.summary(viewerOf(req)));

  report = this.json(async (req) => {
    const { query } = workTaskReportSchema.parse({ query: req.query });
    return this.reportService.board(viewerOf(req), query);
  });

  get = this.json<TaskParams>(async (req) => ({
    task: await this.service.getTask(viewerOf(req), Number(req.params.taskId), true),
  }));

  create = this.json(async (req) => {
    const { body } = createWorkTaskSchema.parse({ body: req.body });
    return { task: await this.service.create(viewerOf(req), body) };
  }, HTTP_STATUS.CREATED);

  update = this.json<TaskParams>(async (req) => {
    const { params, body } = updateWorkTaskSchema.parse({ params: req.params, body: req.body });
    return { task: await this.service.update(viewerOf(req), params.taskId, body) };
  });

  changeStatus = this.json<TaskParams>(async (req) => {
    const { params, body } = workTaskStatusSchema.parse({ params: req.params, body: req.body });
    return { task: await this.service.changeStatus(viewerOf(req), params.taskId, body.status) };
  });

  remove: Handler<TaskParams> = async (req, res, next) => {
    try {
      await this.service.remove(viewerOf(req), Number(req.params.taskId));
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  addComment = this.json<TaskParams>(async (req) => {
    const { params, body } = addWorkTaskCommentSchema.parse({ params: req.params, body: req.body });
    return { task: await this.service.addComment(viewerOf(req), params.taskId, body.body) };
  });

  deleteComment = this.json<{ commentId: string }>(async (req) => ({
    task: await this.service.deleteComment(viewerOf(req), Number(req.params.commentId)),
  }));

  uploadAttachment = this.json<TaskParams>(async (req) => ({
    task: await this.service.addAttachment(
      viewerOf(req),
      Number(req.params.taskId),
      req.file as Express.Multer.File,
    ),
  }));

  deleteAttachment = this.json<{ attachmentId: string }>(async (req) => ({
    task: await this.service.deleteAttachment(viewerOf(req), Number(req.params.attachmentId)),
  }));

  downloadAttachment: Handler<{ attachmentId: string }> = async (req, res, next) => {
    try {
      const token = typeof req.query.token === "string" ? req.query.token : "";
      const file = await this.service.getAttachmentFile(
        Number(req.params.attachmentId),
        token,
        this.permissionsOf,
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
