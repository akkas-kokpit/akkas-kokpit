import { Router } from "express";
import { z } from "zod";
import type { NextFunction, Request, Response } from "express";

import { AppError } from "../errors/app-error.js";
import { HTTP_STATUS } from "../utils/http-status.js";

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
  attachmentFromUrlSchema,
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
  deleteDraftSchema,
  trashIdSchema,
  searchMyReportsSchema,
  reportCalendarSchema,
} from "../schemas/daily-report.schema.js";

export const dailyReportRouter = Router();

/* ---------- İzin yetkileri (menüdeki izinlerle aynı) ---------- */

/** "İzinlerim" sayfasının izni: kendi izinlerini görme ve talep etme */
const LEAVES_VIEW = "leaves:view";
/** "İzin Talepleri" sayfasının izni: ekibin izinlerini görme ve onaylama */
const LEAVE_REQUESTS_VIEW = "leave-requests:view";
/** "Tüm izinleri yönet (İK)": şirketteki herkesin izinleri, "X izinli" bildirimi */
const LEAVES_APPROVE = "leaves:approve";

/** Bu izinlerden biri yoksa 403 (kimin izni olduğu ayrıca serviste kontrol edilir) */
function requireAnyLeavePermission(...permissions: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const own: readonly string[] = req.user?.permissions ?? [];
    if (permissions.some((permission) => own.includes(permission))) {
      next();
      return;
    }
    next(
      new AppError("Bu işlem için yetkiniz bulunmuyor.", {
        statusCode: HTTP_STATUS.FORBIDDEN,
        code: "FORBIDDEN",
      }),
    );
  };
}

/** Menü rozetleri: izni yoksa hata yerine 0 döner (menü sessizce boş kalır) */
function countOrZero(permission: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const own: readonly string[] = req.user?.permissions ?? [];
    if (own.includes(permission)) {
      next();
      return;
    }
    res.status(HTTP_STATUS.OK).json({ count: 0 });
  };
}

const leavesView = requireAnyLeavePermission(LEAVES_VIEW);
const leaveRequestsView = requireAnyLeavePermission(LEAVE_REQUESTS_VIEW);
const anyLeaveView = requireAnyLeavePermission(LEAVES_VIEW, LEAVE_REQUESTS_VIEW);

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

/** Raporlarımda ara: kişinin kendi raporlarında başlık, içerik ve ek adı */
dailyReportRouter.get(
  "/me/search",
  reportWriters,
  validate(searchMyReportsSchema),
  dailyReportController.searchMine,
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

dailyReportRouter.delete(
  "/me/draft",
  reportWriters,
  validate(deleteDraftSchema),
  dailyReportController.deleteDraft,
);

dailyReportRouter.get(
  "/me/trash",
  reportWriters,
  dailyReportController.getTrash,
);

dailyReportRouter.post(
  "/me/trash/:id/restore",
  reportWriters,
  validate(trashIdSchema),
  dailyReportController.restoreDraft,
);

dailyReportRouter.delete(
  "/me/trash/:id",
  reportWriters,
  validate(trashIdSchema),
  dailyReportController.purgeDraft,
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

dailyReportRouter.post(
  "/me/attachments/from-url",
  reportWriters,
  validate(attachmentFromUrlSchema),
  dailyReportController.attachFromUrl,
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
/** Rapor takvimi: kişiler × günler (ayrı yetki: Rapor takvimini görüntüle) */
dailyReportRouter.get(
  "/calendar",
  requirePermission("report-calendar:view"),
  validate(reportCalendarSchema),
  dailyReportController.getReportCalendar,
);

dailyReportRouter.get(
  "/my-teams",
  validate(myReportSchema),
  dailyReportController.getMyTeams,
);

/** İzinlerim: herkes kendi izinlerini görür, talep eder, iptal eder */
dailyReportRouter.get("/leaves/mine", leavesView, dailyReportController.getMyLeaves);

/** İzin durumu raporu (Excel): yetki serviste (Admin herkes, yönetici ekibi) */
dailyReportRouter.get(
  "/leaves/report.xlsx",
  leaveRequestsView,
  dailyReportController.downloadLeaveReport,
);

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
  anyLeaveView,
  validate(leaveIdSchema),
  reportFileUpload,
  dailyReportController.uploadLeaveAttachment,
);

dailyReportRouter.delete(
  "/leaves/attachments/:id",
  anyLeaveView,
  validate(attachmentIdSchema),
  dailyReportController.deleteLeaveAttachment,
);

/** Resmi tatiller (izin formu ve takvim) */
dailyReportRouter.get("/leaves/holidays", dailyReportController.getLeaveHolidays);

/** Menü rozeti: sonuçlanmış ama henüz görülmemiş izinlerim */
dailyReportRouter.get(
  "/leaves/mine/unseen-count",
  countOrZero(LEAVES_VIEW),
  dailyReportController.getUnseenLeaveDecisionCount,
);

dailyReportRouter.post(
  "/leaves/request",
  leavesView,
  validate(requestLeaveSchema),
  dailyReportController.requestLeave,
);

dailyReportRouter.post(
  "/leaves/:id/cancel",
  leavesView,
  validate(leaveIdSchema),
  dailyReportController.cancelOwnLeave,
);

/** Çalışan işe erken döner: dönüş gününden itibaren kalan izin günleri iptal */
const returnToWorkSchema = z.object({
  params: z.object({
    id: z.coerce.number().int().positive("Geçersiz izin numarası."),
  }),
  body: z.object({
    returnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Dönüş tarihini seç."),
  }),
});

dailyReportRouter.post(
  "/leaves/:id/return",
  leavesView,
  validate(returnToWorkSchema),
  dailyReportController.returnToWork,
);

/** İzin yönetimi: Admin herkes için, yönetici kendi ekibi için (serviste kontrol edilir) */
dailyReportRouter.get(
  "/leaves/pending-count",
  countOrZero(LEAVE_REQUESTS_VIEW),
  dailyReportController.getPendingLeaveCount,
);

/**
 * Zil: yeni onaylanan izinler ("X izinli"). İK herkesinkini (Tüm İzinler),
 * yönetici ?scope=team ile ekibininkini (İzin Talepleri) görür. Yetkisi olmayana 0.
 * İK mi yönetici mi olduğu serviste ayrılır.
 */
dailyReportRouter.get(
  "/leaves/info-count",
  (req: Request, res: Response, next: NextFunction) =>
    countOrZero(req.query.scope === "team" ? LEAVE_REQUESTS_VIEW : LEAVES_APPROVE)(
      req,
      res,
      next,
    ),
  dailyReportController.getLeaveInfoCount,
);

dailyReportRouter.get(
  "/leaves/info",
  requireAnyLeavePermission(LEAVES_APPROVE, LEAVE_REQUESTS_VIEW),
  dailyReportController.getLeaveInfo,
);

dailyReportRouter.post(
  "/leaves/info/seen",
  requireAnyLeavePermission(LEAVES_APPROVE, LEAVE_REQUESTS_VIEW),
  dailyReportController.markLeaveInfoSeen,
);

/** İzinli günde PDKS kaydı çıkan izin için karar (yetki serviste) */
dailyReportRouter.post(
  "/leaves/:id/attendance",
  leaveRequestsView,
  validate(attendanceDecisionSchema),
  dailyReportController.resolveAttendance,
);

dailyReportRouter.post(
  "/leaves/:id/decide",
  leaveRequestsView,
  validate(decideLeaveSchema),
  dailyReportController.decideLeave,
);

dailyReportRouter.get(
  "/leaves",
  leaveRequestsView,
  validate(listLeavesSchema),
  dailyReportController.listLeaves,
);

dailyReportRouter.post(
  "/leaves",
  leaveRequestsView,
  validate(createLeaveSchema),
  dailyReportController.createLeave,
);

dailyReportRouter.delete(
  "/leaves/:id",
  leaveRequestsView,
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

/** Gelen raporların altındaki "Önceki raporlar" (seçili günden öncekiler, sayfa sayfa) */
dailyReportRouter.get(
  "/history",
  reportReaders,
  dailyReportController.getInboxHistory,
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
