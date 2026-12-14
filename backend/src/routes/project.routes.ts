import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { reportFileUpload } from "../middlewares/report-upload.js";
import { validate } from "../middlewares/validate.js";
import { projectController } from "../modules/project/project.module.js";
import {
  addMemberSchema,
  addTaskCommentSchema,
  addTeamSchema,
  archiveProjectSchema,
  attachmentIdSchema,
  commentIdSchema,
  createLabelSchema,
  createProjectSchema,
  createTaskSchema,
  labelIdSchema,
  memberParamsSchema,
  moveTaskSchema,
  projectIdSchema,
  projectReportSchema,
  taskIdSchema,
  teamParamsSchema,
  updateLabelSchema,
  updateMemberSchema,
  updateProjectSchema,
  updateTaskSchema,
} from "../schemas/project.schema.js";

/**
 * Proje yönetimi. "Proje Yönetimi" izni (projects:view) olan kişi üyesi
 * olduğu projeleri görür. Proje açmak "Proje oluştur" (projects:create),
 * bütün projeleri görüp yönetmek "Tüm projeleri yönet" (projects:admin) ister.
 * Proje içi roller (yönetici / üye) serviste kontrol edilir.
 */
export const projectRouter = Router();

/**
 * Dosyayı açma. Tarayıcı bağlantıları oturum başlığı taşıyamadığı için
 * oturum kontrolünden ÖNCE tanımlıdır; bağlantıdaki kısa süreli anahtar kontrol edilir.
 */
projectRouter.get(
  "/attachments/:attachmentId/file",
  validate(attachmentIdSchema),
  projectController.downloadAttachment,
);

/**
 * Proje raporu: "Proje raporu" (projects:report) izniyle açılır; bu yüzden
 * genel "projects:view" kontrolünden ÖNCE tanımlıdır.
 */
projectRouter.get(
  "/report",
  authenticate,
  requirePasswordChanged,
  requirePermission("projects:report"),
  validate(projectReportSchema),
  projectController.report,
);

projectRouter.use(authenticate, requirePasswordChanged, requirePermission("projects:view"));

/* ---------------- "/:id"den önce tanımlı olmalılar ---------------- */

projectRouter.get("/", projectController.list);
projectRouter.get("/options", projectController.options);
projectRouter.get("/summary", projectController.summary);
projectRouter.get("/my-tasks", projectController.myTasks);

// Görevler
projectRouter.get("/tasks/:taskId", validate(taskIdSchema), projectController.getTask);
projectRouter.patch("/tasks/:taskId", validate(updateTaskSchema), projectController.updateTask);
projectRouter.delete("/tasks/:taskId", validate(taskIdSchema), projectController.deleteTask);
projectRouter.post("/tasks/:taskId/move", validate(moveTaskSchema), projectController.moveTask);
projectRouter.post(
  "/tasks/:taskId/comments",
  validate(addTaskCommentSchema),
  projectController.addComment,
);
projectRouter.post(
  "/tasks/:taskId/attachments",
  validate(taskIdSchema),
  reportFileUpload,
  projectController.uploadAttachment,
);

projectRouter.delete(
  "/comments/:commentId",
  validate(commentIdSchema),
  projectController.deleteComment,
);
projectRouter.delete(
  "/attachments/:attachmentId",
  validate(attachmentIdSchema),
  projectController.deleteAttachment,
);

// Etiketler
projectRouter.patch("/labels/:labelId", validate(updateLabelSchema), projectController.updateLabel);
projectRouter.delete("/labels/:labelId", validate(labelIdSchema), projectController.deleteLabel);

/* ---------------- Proje ---------------- */

projectRouter.post("/", validate(createProjectSchema), projectController.create);
projectRouter.get("/:id", validate(projectIdSchema), projectController.get);
projectRouter.patch("/:id", validate(updateProjectSchema), projectController.update);
projectRouter.post("/:id/archive", validate(archiveProjectSchema), projectController.archive);

projectRouter.post("/:id/members", validate(addMemberSchema), projectController.addMember);
projectRouter.patch(
  "/:id/members/:userId",
  validate(updateMemberSchema),
  projectController.updateMember,
);
projectRouter.delete(
  "/:id/members/:userId",
  validate(memberParamsSchema),
  projectController.removeMember,
);

projectRouter.post("/:id/teams", validate(addTeamSchema), projectController.addTeam);
projectRouter.delete("/:id/teams/:teamId", validate(teamParamsSchema), projectController.removeTeam);

projectRouter.post("/:id/labels", validate(createLabelSchema), projectController.createLabel);

projectRouter.get("/:id/tasks", validate(projectIdSchema), projectController.listTasks);
projectRouter.post("/:id/tasks", validate(createTaskSchema), projectController.createTask);
