import type { NextFunction, Request, Response } from "express";

import {
  addMemberSchema,
  addTaskCommentSchema,
  addTeamSchema,
  archiveProjectSchema,
  createLabelSchema,
  createProjectSchema,
  createTaskSchema,
  moveTaskSchema,
  projectReportSchema,
  updateLabelSchema,
  updateMemberSchema,
  updateProjectSchema,
  updateTaskSchema,
} from "../schemas/project.schema.js";
import type { ProjectReportService } from "../services/project-report.service.js";
import type { ProjectService, ProjectViewer } from "../services/project.service.js";
import { HTTP_STATUS } from "../utils/http-status.js";

type IdParams = { id: string };
type TaskParams = { taskId: string };

/**
 * Oturumdaki kişi (authenticate sonrası her zaman vardır). IP adresi denetim
 * kaydına (AuditLog) yazılır; kişi kartı ve oturum kayıtlarındaki gibi req.ip.
 */
function viewerOf(req: Request): ProjectViewer {
  return { id: req.user!.id, permissions: req.user!.permissions, ip: req.ip ?? null };
}

/**
 * Doğrulama ara katmanı (validate) isteği yalnızca kontrol eder; kırpılmış
 * ve varsayılanları doldurulmuş değerler burada şemadan yeniden alınır.
 */
export class ProjectController {
  constructor(
    private readonly service: ProjectService,
    private readonly reportService: ProjectReportService,
  ) {}

  /** Proje raporu ("Proje raporu" izni) */
  report = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { query } = projectReportSchema.parse({ query: req.query });
      res.status(HTTP_STATUS.OK).json(await this.reportService.report(query));
    } catch (error) {
      next(error);
    }
  };

  /* ---------------- Projeler ---------------- */

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.status(HTTP_STATUS.OK).json(await this.service.listProjects(viewerOf(req)));
    } catch (error) {
      next(error);
    }
  };

  options = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.status(HTTP_STATUS.OK).json(await this.service.options());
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

  myTasks = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.status(HTTP_STATUS.OK).json(await this.service.myTasks(viewerOf(req)));
    } catch (error) {
      next(error);
    }
  };

  get = async (req: Request<IdParams>, res: Response, next: NextFunction): Promise<void> => {
    try {
      const project = await this.service.getProject(viewerOf(req), Number(req.params.id));
      res.status(HTTP_STATUS.OK).json({ project });
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { body } = createProjectSchema.parse({ body: req.body });
      const project = await this.service.createProject(viewerOf(req), body);
      res.status(HTTP_STATUS.CREATED).json({ project });
    } catch (error) {
      next(error);
    }
  };

  update = async (req: Request<IdParams>, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { params, body } = updateProjectSchema.parse({ params: req.params, body: req.body });
      const project = await this.service.updateProject(viewerOf(req), params.id, body);
      res.status(HTTP_STATUS.OK).json({ project });
    } catch (error) {
      next(error);
    }
  };

  archive = async (req: Request<IdParams>, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { params, body } = archiveProjectSchema.parse({ params: req.params, body: req.body });
      const project = await this.service.setArchived(viewerOf(req), params.id, body.archived);
      res.status(HTTP_STATUS.OK).json({ project });
    } catch (error) {
      next(error);
    }
  };

  /* ---------------- Üyeler ve ekipler ---------------- */

  addMember = async (req: Request<IdParams>, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { params, body } = addMemberSchema.parse({ params: req.params, body: req.body });
      const project = await this.service.addMember(viewerOf(req), params.id, body.userId, body.role);
      res.status(HTTP_STATUS.OK).json({ project });
    } catch (error) {
      next(error);
    }
  };

  updateMember = async (
    req: Request<IdParams & { userId: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const { params, body } = updateMemberSchema.parse({ params: req.params, body: req.body });
      const project = await this.service.updateMember(
        viewerOf(req),
        params.id,
        params.userId,
        body.role,
      );
      res.status(HTTP_STATUS.OK).json({ project });
    } catch (error) {
      next(error);
    }
  };

  removeMember = async (
    req: Request<IdParams & { userId: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const project = await this.service.removeMember(
        viewerOf(req),
        Number(req.params.id),
        Number(req.params.userId),
      );
      res.status(HTTP_STATUS.OK).json({ project });
    } catch (error) {
      next(error);
    }
  };

  addTeam = async (req: Request<IdParams>, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { params, body } = addTeamSchema.parse({ params: req.params, body: req.body });
      const project = await this.service.addTeam(viewerOf(req), params.id, body.teamId);
      res.status(HTTP_STATUS.OK).json({ project });
    } catch (error) {
      next(error);
    }
  };

  removeTeam = async (
    req: Request<IdParams & { teamId: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const project = await this.service.removeTeam(
        viewerOf(req),
        Number(req.params.id),
        Number(req.params.teamId),
      );
      res.status(HTTP_STATUS.OK).json({ project });
    } catch (error) {
      next(error);
    }
  };

  /* ---------------- Etiketler ---------------- */

  createLabel = async (req: Request<IdParams>, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { params, body } = createLabelSchema.parse({ params: req.params, body: req.body });
      const project = await this.service.createLabel(viewerOf(req), params.id, body.name, body.color);
      res.status(HTTP_STATUS.OK).json({ project });
    } catch (error) {
      next(error);
    }
  };

  updateLabel = async (
    req: Request<{ labelId: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const { params, body } = updateLabelSchema.parse({ params: req.params, body: req.body });
      const project = await this.service.updateLabel(
        viewerOf(req),
        params.labelId,
        body.name,
        body.color,
      );
      res.status(HTTP_STATUS.OK).json({ project });
    } catch (error) {
      next(error);
    }
  };

  deleteLabel = async (
    req: Request<{ labelId: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const project = await this.service.deleteLabel(viewerOf(req), Number(req.params.labelId));
      res.status(HTTP_STATUS.OK).json({ project });
    } catch (error) {
      next(error);
    }
  };

  /* ---------------- Görevler ---------------- */

  listTasks = async (req: Request<IdParams>, res: Response, next: NextFunction): Promise<void> => {
    try {
      res
        .status(HTTP_STATUS.OK)
        .json(await this.service.listTasks(viewerOf(req), Number(req.params.id)));
    } catch (error) {
      next(error);
    }
  };

  createTask = async (req: Request<IdParams>, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { params, body } = createTaskSchema.parse({ params: req.params, body: req.body });
      const task = await this.service.createTask(viewerOf(req), params.id, body);
      res.status(HTTP_STATUS.CREATED).json({ task });
    } catch (error) {
      next(error);
    }
  };

  /** Görevi açmak onu "görüldü" yapar (bildirim rozeti düşer) */
  getTask = async (req: Request<TaskParams>, res: Response, next: NextFunction): Promise<void> => {
    try {
      const task = await this.service.getTask(viewerOf(req), Number(req.params.taskId), true);
      res.status(HTTP_STATUS.OK).json({ task });
    } catch (error) {
      next(error);
    }
  };

  updateTask = async (req: Request<TaskParams>, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { params, body } = updateTaskSchema.parse({ params: req.params, body: req.body });
      const task = await this.service.updateTask(viewerOf(req), params.taskId, body);
      res.status(HTTP_STATUS.OK).json({ task });
    } catch (error) {
      next(error);
    }
  };

  moveTask = async (req: Request<TaskParams>, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { params, body } = moveTaskSchema.parse({ params: req.params, body: req.body });
      const task = await this.service.moveTask(
        viewerOf(req),
        params.taskId,
        body.status,
        body.afterTaskId,
      );
      res.status(HTTP_STATUS.OK).json({ task });
    } catch (error) {
      next(error);
    }
  };

  deleteTask = async (req: Request<TaskParams>, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.service.deleteTask(viewerOf(req), Number(req.params.taskId));
      res.status(HTTP_STATUS.NO_CONTENT).send();
    } catch (error) {
      next(error);
    }
  };

  addComment = async (req: Request<TaskParams>, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { params, body } = addTaskCommentSchema.parse({ params: req.params, body: req.body });
      const task = await this.service.addComment(viewerOf(req), params.taskId, body.body);
      res.status(HTTP_STATUS.OK).json({ task });
    } catch (error) {
      next(error);
    }
  };

  deleteComment = async (
    req: Request<{ commentId: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const task = await this.service.deleteComment(viewerOf(req), Number(req.params.commentId));
      res.status(HTTP_STATUS.OK).json({ task });
    } catch (error) {
      next(error);
    }
  };

  /* ---------------- Dosyalar ---------------- */

  uploadAttachment = async (
    req: Request<TaskParams>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const task = await this.service.addAttachment(
        viewerOf(req),
        Number(req.params.taskId),
        req.file as Express.Multer.File,
      );
      res.status(HTTP_STATUS.OK).json({ task });
    } catch (error) {
      next(error);
    }
  };

  deleteAttachment = async (
    req: Request<{ attachmentId: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const task = await this.service.deleteAttachment(
        viewerOf(req),
        Number(req.params.attachmentId),
      );
      res.status(HTTP_STATUS.OK).json({ task });
    } catch (error) {
      next(error);
    }
  };

  downloadAttachment = async (
    req: Request<{ attachmentId: string }>,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const token = typeof req.query.token === "string" ? req.query.token : "";
      const file = await this.service.getAttachmentFile(Number(req.params.attachmentId), token);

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
