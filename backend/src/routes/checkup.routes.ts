import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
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

checkupRouter.use(authenticate, requirePasswordChanged);

checkupRouter.get("/", checkupReaders, checkupController.list);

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
  checkupReaders,
  validate(checkupIdSchema),
  checkupReportController.state,
);

// Formdaki güncel bilgilerle yeni Word taslağı oluşturur
checkupRouter.post(
  "/:id/report/generate",
  checkupWriters,
  validate(checkupIdSchema),
  checkupReportController.generate,
);

// Düzeltilmiş Word dosyasını yeni sürüm olarak yükler
checkupRouter.post(
  "/:id/report/files",
  checkupWriters,
  validate(checkupIdSchema),
  checkupReportUpload,
  checkupReportController.upload,
);

checkupRouter.get(
  "/:id/report/files/:fileId",
  checkupReaders,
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

checkupRouter.get(
  "/:id/report/pdf",
  checkupReaders,
  validate(checkupIdSchema),
  checkupReportController.downloadPdf,
);
