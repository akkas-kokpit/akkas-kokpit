import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requireRole,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { reportController } from "../modules/report/report.module.js";
import {
  dailyReportSchema,
  weeklyReportSchema,
} from "../schemas/report.schema.js";

export const reportRouter = Router();

reportRouter.use(
  authenticate,
  requirePasswordChanged,
  requireRole("ADMIN", "VEHICLE_MANAGER"),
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
