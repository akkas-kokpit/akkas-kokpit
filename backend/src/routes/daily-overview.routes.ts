import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requireRole,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { dailyOverviewController } from "../modules/daily-overview/daily-overview.module.js";
import { dailyOverviewSchema } from "../schemas/daily-overview.schema.js";

export const dailyOverviewRouter = Router();

// Herkesin günlük kayıtları sadece Erkan Bey'e (Admin) açık
dailyOverviewRouter.use(
  authenticate,
  requirePasswordChanged,
  requireRole("ADMIN"),
);

// GET /api/daily-overview?date=2026-10-14 (tarih verilmezse bugün)
dailyOverviewRouter.get(
  "/",
  validate(dailyOverviewSchema),
  dailyOverviewController.getDay,
);

// GET /api/daily-overview/export?date=2026-10-14
dailyOverviewRouter.get(
  "/export",
  validate(dailyOverviewSchema),
  dailyOverviewController.exportDay,
);
