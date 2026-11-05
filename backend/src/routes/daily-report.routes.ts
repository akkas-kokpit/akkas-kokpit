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
  addCommentSchema,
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

/** Kendi raporunu yazabilenler */
const reportWriters = requirePermission("my-report:write");

/**
 * Gelen raporları görebilenler: "work-reports:view" izni olanlar
 * ve kendisine en az bir rapor gönderilmiş olan herkes.
 */
const reportReaders = dailyReportController.requireInboxAccess;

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

/** Görülmemiş cevaplar: menüdeki rozet ve rapor listeleri için (herkes) */
dailyReportRouter.get(
  "/me/replies/unread",
  dailyReportController.getUnreadReplies,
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

/** Menüde "Gelen raporlar"ın görünüp görünmeyeceği (herkes sorabilir) */
dailyReportRouter.get(
  "/inbox-access",
  dailyReportController.getInboxAccess,
);

/** Gelen raporlar: Admin hepsini, diğerleri kendine gönderilenleri görür. */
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

/**
 * Cevaplar. Raporun sahibi, alıcıları ve Admin okuyup yazabilir;
 * kimin görebileceği serviste kontrol edilir.
 */
dailyReportRouter.get(
  "/:id/comments",
  validate(reportIdSchema),
  dailyReportController.getComments,
);

dailyReportRouter.post(
  "/:id/comments",
  validate(addCommentSchema),
  dailyReportController.addComment,
);