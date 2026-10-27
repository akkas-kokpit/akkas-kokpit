import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { reportFileUpload } from "../middlewares/report-upload.js";
import { validate } from "../middlewares/validate.js";
import { dailyReportController } from "../modules/daily-report/daily-report.module.js";
import {
  attachmentIdSchema,
  myReportSchema,
  reportIdSchema,
  saveReportSchema,
} from "../schemas/daily-report.schema.js";

export const dailyReportRouter = Router();

/**
 * Ek dosyasını açma. Tarayıcı bağlantıları oturum başlığı taşıyamadığı için
 * oturum kontrolünden ÖNCE tanımlıdır; bağlantıdaki kısa süreli anahtar kontrol edilir.
 */
dailyReportRouter.get(
  "/attachments/:id/file",
  validate(attachmentIdSchema),
  dailyReportController.downloadAttachment,
);

dailyReportRouter.use(authenticate, requirePasswordChanged);

/** Kendi raporunu yazabilenler: çalışanlar ve araç yöneticisi */
const reportWriters = requirePermission("my-report:write");

/** Gelen raporları görebilenler: Admin ve araç yöneticisi */
const reportReaders = requirePermission("work-reports:view");

dailyReportRouter.get(
  "/me",
  reportWriters,
  validate(myReportSchema),
  dailyReportController.getMyDay,
);

dailyReportRouter.get(
  "/me/recipient-options",
  reportWriters,
  dailyReportController.getRecipientOptions,
);

dailyReportRouter.get(
  "/me/recent",
  reportWriters,
  dailyReportController.getRecent,
);

dailyReportRouter.put(
  "/me",
  reportWriters,
  validate(saveReportSchema),
  dailyReportController.saveDraft,
);

dailyReportRouter.post(
  "/me/submit",
  reportWriters,
  validate(saveReportSchema),
  dailyReportController.submit,
);

dailyReportRouter.post(
  "/me/attachments",
  reportWriters,
  reportFileUpload,
  dailyReportController.uploadAttachment,
);

dailyReportRouter.delete(
  "/me/attachments/:id",
  reportWriters,
  validate(attachmentIdSchema),
  dailyReportController.deleteAttachment,
);

/** Gelen raporlar: Admin hepsini, araç yöneticisi kendine gönderilenleri görür. */
dailyReportRouter.get(
  "/",
  reportReaders,
  validate(myReportSchema),
  dailyReportController.getInbox,
);

dailyReportRouter.post(
  "/:id/read",
  reportReaders,
  validate(reportIdSchema),
  dailyReportController.markRead,
);

dailyReportRouter.get(
  "/unread-count",
  reportReaders,
  dailyReportController.getUnreadCount,
);