import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requireRole,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { dailyReportController } from "../modules/daily-report/daily-report.module.js";
import {
  myReportSchema,
  saveReportSchema,
} from "../schemas/daily-report.schema.js";

export const dailyReportRouter = Router();

dailyReportRouter.use(authenticate, requirePasswordChanged);

/** Kendi raporunu yazabilenler: çalışanlar ve araç yöneticisi */
const reportWriters = requireRole("USER", "VEHICLE_MANAGER");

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