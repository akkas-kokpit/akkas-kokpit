import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { reportFileUpload } from "../middlewares/report-upload.js";
import { validate } from "../middlewares/validate.js";
import { requestController } from "../modules/request/request.module.js";
import {
  addRequestCommentSchema,
  assignRequestSchema,
  changeRequestPrioritySchema,
  changeRequestStatusSchema,
  createRequestSchema,
  exportRequestsSchema,
  listRequestsSchema,
  requestAttachmentIdSchema,
  requestIdSchema,
} from "../schemas/request.schema.js";

/**
 * Talepler. "Yazılım Talepleri" izni (requests:view) olan talep
 * açar, kimin karşılayacağını seçer ve kendisiyle ilgili talepleri görür.
 * "Talepleri yönet" (requests:manage) izni olanlar tüm talepleri görür, atar
 * ve Excel'e aktarır. Atanan kişi durumu değiştirir, iç not yazar, devreder.
 * Ayrıntılı kontroller serviste yapılır.
 */
export const requestRouter = Router();

/**
 * Dosyayı açma. Tarayıcı bağlantıları oturum başlığı taşıyamadığı için
 * oturum kontrolünden ÖNCE tanımlıdır; bağlantıdaki kısa süreli anahtar kontrol edilir.
 */
requestRouter.get(
  "/attachments/:id/file",
  validate(requestAttachmentIdSchema),
  requestController.downloadAttachment,
);

requestRouter.use(
  authenticate,
  requirePasswordChanged,
  requirePermission("requests:view"),
);

const managers = requirePermission("requests:manage");

requestRouter.get("/", validate(listRequestsSchema), requestController.list);

// "/:id"den önce tanımlı olmalılar
requestRouter.get("/summary", requestController.summary);
requestRouter.get("/unread-replies", requestController.unreadReplies);
requestRouter.get("/people", requestController.people);
requestRouter.get(
  "/export",
  managers,
  validate(exportRequestsSchema),
  requestController.exportExcel,
);

requestRouter.delete(
  "/attachments/:id",
  validate(requestAttachmentIdSchema),
  requestController.deleteAttachment,
);

requestRouter.post("/", validate(createRequestSchema), requestController.create);

requestRouter.get("/:id", validate(requestIdSchema), requestController.get);

requestRouter.post(
  "/:id/comments",
  validate(addRequestCommentSchema),
  requestController.addComment,
);

requestRouter.post(
  "/:id/status",
  validate(changeRequestStatusSchema),
  requestController.changeStatus,
);

requestRouter.post("/:id/assign", validate(assignRequestSchema), requestController.assign);

requestRouter.post(
  "/:id/priority",
  validate(changeRequestPrioritySchema),
  requestController.changePriority,
);

requestRouter.post(
  "/:id/attachments",
  validate(requestIdSchema),
  reportFileUpload,
  requestController.uploadAttachment,
);
