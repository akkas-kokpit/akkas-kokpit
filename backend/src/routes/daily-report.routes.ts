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
  attendanceDecisionSchema,
  attachmentIdSchema,
  createLeaveSchema,
  decideLeaveSchema,
  leaveIdSchema,
  leaveOpeningSchema,
  listLeavesSchema,
  personLeavesSchema,
  myReportSchema,
  requestLeaveSchema,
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

/** İzin belgesini açma (rapor ekleri gibi kısa süreli anahtarla) */
dailyReportRouter.get(
  "/leaves/attachments/:id/file",
  validate(attachmentIdSchema),
  dailyReportController.downloadLeaveAttachment,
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

/**
 * Ekip durumu: yönetici kendi ekiplerini, Admin bütün ekipleri görür
 * (ekibi olmayan kişi için boş liste döner).
 */
dailyReportRouter.get(
  "/my-teams",
  validate(myReportSchema),
  dailyReportController.getMyTeams,
);

/** İzinlerim: herkes kendi izinlerini görür, talep eder, iptal eder */
dailyReportRouter.get("/leaves/mine", dailyReportController.getMyLeaves);

/** İzin durumu raporu (Excel): yetki serviste (Admin herkes, yönetici ekibi) */
dailyReportRouter.get("/leaves/report.xlsx", dailyReportController.downloadLeaveReport);

/**
 * Kişi kartı › İzinler: hassas bilgileri görebilenler görür,
 * kişi kartını düzenleyebilenler devir girer.
 */
dailyReportRouter.get(
  "/leaves/person/:id",
  requirePermission("people:profile:view"),
  requirePermission("people:profile:sensitive"),
  validate(personLeavesSchema),
  dailyReportController.getPersonLeaves,
);

dailyReportRouter.put(
  "/leaves/person/:id/opening",
  requirePermission("people:profile:view"),
  requirePermission("people:profile:sensitive"),
  requirePermission("people:profile:edit"),
  validate(leaveOpeningSchema),
  dailyReportController.setLeaveOpening,
);

/** İzne belge ekle (sağlık raporu vb.) / sil */
dailyReportRouter.post(
  "/leaves/:id/attachments",
  validate(leaveIdSchema),
  reportFileUpload,
  dailyReportController.uploadLeaveAttachment,
);

dailyReportRouter.delete(
  "/leaves/attachments/:id",
  validate(attachmentIdSchema),
  dailyReportController.deleteLeaveAttachment,
);

/** Resmi tatiller (izin formu ve takvim) */
dailyReportRouter.get("/leaves/holidays", dailyReportController.getLeaveHolidays);

/** Menü rozeti: sonuçlanmış ama henüz görülmemiş izinlerim */
dailyReportRouter.get(
  "/leaves/mine/unseen-count",
  dailyReportController.getUnseenLeaveDecisionCount,
);

dailyReportRouter.post(
  "/leaves/request",
  validate(requestLeaveSchema),
  dailyReportController.requestLeave,
);

dailyReportRouter.post(
  "/leaves/:id/cancel",
  validate(leaveIdSchema),
  dailyReportController.cancelOwnLeave,
);

/** İzin yönetimi: Admin herkes için, yönetici kendi ekibi için (serviste kontrol edilir) */
dailyReportRouter.get(
  "/leaves/pending-count",
  dailyReportController.getPendingLeaveCount,
);

/** İzinli günde PDKS kaydı çıkan izin için karar (yetki serviste) */
dailyReportRouter.post(
  "/leaves/:id/attendance",
  validate(attendanceDecisionSchema),
  dailyReportController.resolveAttendance,
);

dailyReportRouter.post(
  "/leaves/:id/decide",
  validate(decideLeaveSchema),
  dailyReportController.decideLeave,
);

dailyReportRouter.get(
  "/leaves",
  validate(listLeavesSchema),
  dailyReportController.listLeaves,
);

dailyReportRouter.post(
  "/leaves",
  validate(createLeaveSchema),
  dailyReportController.createLeave,
);

dailyReportRouter.delete(
  "/leaves/:id",
  validate(leaveIdSchema),
  dailyReportController.deleteLeave,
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
