import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { dailyEntryController } from "../modules/daily-entry/daily-entry.module.js";
import {
  createDailyEntrySchema,
  dailyEntryIdSchema,
  myDaySchema,
  updateDailyEntrySchema,
} from "../schemas/daily-entry.schema.js";

export const dailyEntryRouter = Router();

dailyEntryRouter.use(
  authenticate,
  requirePasswordChanged,
  requirePermission("my-entries:manage"),
);

dailyEntryRouter.get(
  "/me",
  validate(myDaySchema),
  dailyEntryController.getMyDay,
);

dailyEntryRouter.get("/me/upcoming", dailyEntryController.getUpcoming);

dailyEntryRouter.post(
  "/",
  validate(createDailyEntrySchema),
  dailyEntryController.create,
);

dailyEntryRouter.patch(
  "/:id",
  validate(updateDailyEntrySchema),
  dailyEntryController.update,
);

dailyEntryRouter.delete(
  "/:id",
  validate(dailyEntryIdSchema),
  dailyEntryController.remove,
);
