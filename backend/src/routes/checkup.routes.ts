import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { checkupLogoUpload } from "../middlewares/checkup-logo-upload.js";
import { checkupReportUpload } from "../middlewares/checkup-report-upload.js";
import { validate } from "../middlewares/validate.js";
import {
  checkupController,
  checkupReportController,
} from "../modules/checkup/checkup.module.js";
import {
  approveCheckupReportSchema,
  checkupIdSchema,
  checkupReportFileSchema,
  createCheckupSchema,
  updateCheckupSchema,
} from "../schemas/checkup.schema.js";

export const checkupRouter = Router();

/** Formları doldurabilenler */
const checkupWriters = requirePermission("checkup:manage");
/** Formları görebilenler: dolduranlar ve Check-up raporu izni olanlar */
const checkupReaders = requirePermission("checkup:manage", "checkup:report");
/** Firma analiz raporunu görebilenler: raporu yükleyenler ve onaylayanlar */
const analysisReportUsers = requirePermission("checkup:report-upload", "checkup:approve");

checkupRouter.use(authenticate, requirePasswordChanged);

checkupRouter.get("/", checkupReaders, checkupController.list);

// Raporlar sayfası: filtreleme için tüm form cevapları ("/:id"den önce olmalı)
checkupRouter.get("/details", checkupReaders, checkupController.listDetails);

checkupRouter.get(
  "/:id",
  checkupReaders,
  validate(checkupIdSchema),
  checkupController.get,
);

checkupRouter.post(
  "/",
  checkupWriters,
  validate(createCheckupSchema),
  checkupController.create,
);

checkupRouter.put(
  "/:id",
  checkupWriters,
  validate(updateCheckupSchema),
  checkupController.update,
);

// Silme ayrı izin: "checkup:delete" (varsayılan: Admin)
checkupRouter.delete(
  "/:id",
  requirePermission("checkup:delete"),
  validate(checkupIdSchema),
  checkupController.remove,
);

// ---------------------------------------------------------------
// Firma analiz raporu: Word taslağı → kontrol / düzeltme → onay → PDF
// ---------------------------------------------------------------

checkupRouter.get(
  "/:id/report",
  analysisReportUsers,
  validate(checkupIdSchema),
  checkupReportController.state,
);

// Kayıtlı firma bilgilerinden anında hazırlanan Word (saklanmaz)
checkupRouter.get(
  "/:id/report/draft",
  analysisReportUsers,
  validate(checkupIdSchema),
  checkupReportController.downloadDraft,
);

// Marka durum raporu eklenmiş Word'ü yeni sürüm olarak yükler.
// Ayrı izin: "checkup:report-upload" (markacılar; varsayılan: Admin)
checkupRouter.post(
  "/:id/report/files",
  requirePermission("checkup:report-upload"),
  validate(checkupIdSchema),
  checkupReportUpload,
  checkupReportController.upload,
);

checkupRouter.get(
  "/:id/report/files/:fileId",
  analysisReportUsers,
  validate(checkupReportFileSchema),
  checkupReportController.downloadWord,
);

// Onay ayrı izin: "checkup:approve" (varsayılan: Admin)
checkupRouter.post(
  "/:id/report/approve",
  requirePermission("checkup:approve"),
  validate(approveCheckupReportSchema),
  checkupReportController.approve,
);

// Rapor kapağındaki firma logosu (Analiz raporu sekmesini görebilenler yönetir)
checkupRouter.get(
  "/:id/report/logo",
  analysisReportUsers,
  validate(checkupIdSchema),
  checkupReportController.downloadLogo,
);

checkupRouter.post(
  "/:id/report/logo",
  analysisReportUsers,
  validate(checkupIdSchema),
  checkupLogoUpload,
  checkupReportController.uploadLogo,
);

checkupRouter.delete(
  "/:id/report/logo",
  analysisReportUsers,
  validate(checkupIdSchema),
  checkupReportController.removeLogo,
);

checkupRouter.get(
  "/:id/report/pdf",
  analysisReportUsers,
  validate(checkupIdSchema),
  checkupReportController.downloadPdf,
);
