import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { reportFileUpload } from "../middlewares/report-upload.js";
import { validate } from "../middlewares/validate.js";
import { salesVisitController } from "../modules/sales-visit/sales-visit.module.js";
import {
  createSalesVisitSchema,
  myPastSalesVisitsSchema,
  mySalesVisitDaySchema,
  salesVisitAttachmentIdSchema,
  salesVisitIdSchema,
  submitSalesVisitDaySchema,
  updateSalesVisitSchema,
  listSalesVisitsSchema,
  searchSalesVisitsSchema,
  salesVisitFirmHistorySchema,
  teamSalesVisitDaySchema,
} from "../schemas/sales-visit.schema.js";
export const salesVisitRouter = Router();

/**
 * Dosyayı açma: tarayıcı bağlantısı oturum başlığı taşıyamadığı için
 * oturum kontrolünden ÖNCE tanımlıdır; bağlantıdaki kısa süreli anahtar kontrol edilir.
 */
salesVisitRouter.get(
  "/attachments/:id/file",
  validate(salesVisitAttachmentIdSchema),
  salesVisitController.downloadAttachment,
);

salesVisitRouter.use(authenticate, requirePasswordChanged);

/** Ziyarete dosya ekle (teklif vb.) / sil */
salesVisitRouter.post(
  "/:id/attachments",
  requirePermission("sales-visits:write"),
  validate(salesVisitIdSchema),
  reportFileUpload,
  salesVisitController.uploadAttachment,
);

salesVisitRouter.delete(
  "/attachments/:id",
  requirePermission("sales-visits:write"),
  validate(salesVisitAttachmentIdSchema),
  salesVisitController.deleteAttachment,
);

salesVisitRouter.get(
  "/my-day",
  requirePermission("sales-visits:write"),
  validate(mySalesVisitDaySchema),
  salesVisitController.getMyDay,
);

/** Kendi geçmiş görüşmeleri (tarih seçmeden liste); yalnız giriş yapanın kayıtları */
salesVisitRouter.get(
  "/mine",
  requirePermission("sales-visits:write"),
  validate(myPastSalesVisitsSchema),
  salesVisitController.getMyPastVisits,
);

/** Bildirim: ziyaret girilmiş ama gönderilmemiş günler (yalnız kendi günleri) */
salesVisitRouter.get(
  "/my-day/unsent",
  requirePermission("sales-visits:write"),
  salesVisitController.getUnsentDays,
);

salesVisitRouter.post(
  "/",
  requirePermission("sales-visits:write"),
  validate(createSalesVisitSchema),
  salesVisitController.create,
);

salesVisitRouter.patch(
  "/:id",
  requirePermission("sales-visits:write"),
  validate(updateSalesVisitSchema),
  salesVisitController.update,
);

salesVisitRouter.delete(
  "/:id",
  requirePermission("sales-visits:write"),
  validate(salesVisitIdSchema),
  salesVisitController.remove,
);

salesVisitRouter.post(
  "/my-day/submit",
  requirePermission("sales-visits:write"),
  validate(submitSalesVisitDaySchema),
  salesVisitController.submitDay,
);
salesVisitRouter.get(
  "/",
  requirePermission("sales-visits:view-all"),
  validate(listSalesVisitsSchema),
  salesVisitController.list,
);

salesVisitRouter.get(
  "/unread-count",
  requirePermission("sales-visits:view-all"),
  salesVisitController.getUnreadCount,
);

salesVisitRouter.get(
  "/search",
  requirePermission("sales-visits:view-all"),
  validate(searchSalesVisitsSchema),
  salesVisitController.search,
);

salesVisitRouter.get(
  "/firm-history",
  requirePermission("sales-visits:view-all"),
  validate(salesVisitFirmHistorySchema),
  salesVisitController.firmHistory,
);
salesVisitRouter.get(
  "/team",
  requirePermission("sales-visits:view-all"),
  validate(teamSalesVisitDaySchema),
  salesVisitController.getTeamDay,
);
salesVisitRouter.post(
  "/:id/read",
  requirePermission("sales-visits:view-all"),
  validate(salesVisitIdSchema),
  salesVisitController.markRead,
);

