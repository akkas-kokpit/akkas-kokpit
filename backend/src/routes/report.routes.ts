import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { reportController } from "../modules/report/report.module.js";
import {
  dailyReportSchema,
  weeklyReportSchema,
  updateManagerNoteSchema,
} from "../schemas/report.schema.js";

export const reportRouter = Router();

reportRouter.use(
  authenticate,
  requirePasswordChanged,
  requirePermission("reports:view"),
);

// GET /api/reports/vehicles/daily?date=2026-10-13
reportRouter.get(
  "/vehicles/daily",
  validate(dailyReportSchema),
  reportController.daily,
);
reportRouter.get(
  "/vehicles/daily/export",
  validate(dailyReportSchema),
  reportController.dailyExport,
);

// Yönetici notu ekleme, güncelleme veya boşaltma
// Yalnızca bugün ve gelecek tarihler için işlem yapılabilir.
reportRouter.patch(
  "/vehicles/daily/assignments/:assignmentId/manager-note",
  requirePermission("assignments:manage"),
  validate(updateManagerNoteSchema),
  reportController.updateManagerNote,
);

// GET /api/reports/vehicles/12/note-history: aracın tüm yönetici notları, en yeni üstte
reportRouter.get(
  "/vehicles/:vehicleId/note-history",
  reportController.noteHistory,
);

// GET /api/reports/vehicles/weekly?start=2026-10-12 (haftanın herhangi bir günü olabilir)
reportRouter.get(
  "/vehicles/weekly",
  validate(weeklyReportSchema),
  reportController.weekly,
);
reportRouter.get(
  "/vehicles/weekly/export",
  validate(weeklyReportSchema),
  reportController.weeklyExport,
);
