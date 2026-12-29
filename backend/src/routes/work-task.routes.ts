import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { reportFileUpload } from "../middlewares/report-upload.js";
import { validate } from "../middlewares/validate.js";
import { workTaskController } from "../modules/work-task/work-task.module.js";
import {
  addWorkTaskCommentSchema,
  createWorkTaskSchema,
  updateWorkTaskSchema,
  workTaskAttachmentIdSchema,
  workTaskCommentIdSchema,
  workTaskIdSchema,
  workTaskReportSchema,
  workTaskStatusSchema,
} from "../schemas/work-task.schema.js";

/**
 * Görev Yönetimi. "Görevlerim" (tasks:view) olan kişi kendisine atanan
 * görevleri görür. Görev atamak ekip yöneticiliği ya da "Bütün görevleri
 * yönet" (tasks:manage-all) ister; bunlar serviste kontrol edilir.
 * Görev Dashboard "task-reports:view" ile açılır (ekip yöneticisine kendiliğinden).
 */
export const workTaskRouter = Router();

/**
 * Dosyayı açma. Tarayıcı bağlantıları oturum başlığı taşıyamadığı için
 * oturum kontrolünden ÖNCE tanımlıdır; bağlantıdaki kısa süreli anahtar kontrol edilir.
 */
workTaskRouter.get(
  "/attachments/:attachmentId/file",
  validate(workTaskAttachmentIdSchema),
  workTaskController.downloadAttachment,
);

/** Görev Dashboard: kendi izniyle açılır, genel kontrolden ÖNCE tanımlı */
workTaskRouter.get(
  "/report",
  authenticate,
  requirePasswordChanged,
  requirePermission("task-reports:view"),
  validate(workTaskReportSchema),
  workTaskController.report,
);

workTaskRouter.use(authenticate, requirePasswordChanged, requirePermission("tasks:view"));

workTaskRouter.get("/", workTaskController.list);
/** Görevlerim → Tüm görevler: "tasks:view-all" / "tasks:view-team" serviste kontrol edilir */
workTaskRouter.get("/all", workTaskController.listAll);
workTaskRouter.get("/options", workTaskController.options);
workTaskRouter.get("/summary", workTaskController.summary);
workTaskRouter.post("/", validate(createWorkTaskSchema), workTaskController.create);

workTaskRouter.delete(
  "/comments/:commentId",
  validate(workTaskCommentIdSchema),
  workTaskController.deleteComment,
);
workTaskRouter.delete(
  "/attachments/:attachmentId",
  validate(workTaskAttachmentIdSchema),
  workTaskController.deleteAttachment,
);

workTaskRouter.get("/:taskId", validate(workTaskIdSchema), workTaskController.get);
workTaskRouter.patch("/:taskId", validate(updateWorkTaskSchema), workTaskController.update);
workTaskRouter.delete("/:taskId", validate(workTaskIdSchema), workTaskController.remove);
workTaskRouter.post("/:taskId/status", validate(workTaskStatusSchema), workTaskController.changeStatus);
workTaskRouter.post(
  "/:taskId/comments",
  validate(addWorkTaskCommentSchema),
  workTaskController.addComment,
);
workTaskRouter.post(
  "/:taskId/attachments",
  validate(workTaskIdSchema),
  reportFileUpload,
  workTaskController.uploadAttachment,
);
