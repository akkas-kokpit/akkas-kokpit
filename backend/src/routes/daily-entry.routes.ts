import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { entryPhotoUpload } from "../middlewares/entry-photo-upload.js";
import { validate } from "../middlewares/validate.js";
import { dailyEntryController } from "../modules/daily-entry/daily-entry.module.js";
import {
  createDailyEntrySchema,
  dailyEntryIdSchema,
  dailyEntryPhotoSchema,
  myDaySchema,
  updateDailyEntrySchema,
} from "../schemas/daily-entry.schema.js";

export const dailyEntryRouter = Router();

/**
 * Fotoğrafı açma: <img> oturum başlığı taşıyamadığı için oturum kontrolünden
 * ÖNCE tanımlıdır; adresteki süreli anahtar kontrol edilir.
 */
dailyEntryRouter.get("/photos/:token", dailyEntryController.servePhoto);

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


/** Araç fotoğrafı ekle / kaldır (yalnız kendi kaydı, gün kilitlenmeden) */
dailyEntryRouter.post(
  "/:id/photos",
  validate(dailyEntryIdSchema),
  entryPhotoUpload,
  dailyEntryController.addPhoto,
);

dailyEntryRouter.delete(
  "/:id/photos/:photoId",
  validate(dailyEntryPhotoSchema),
  dailyEntryController.removePhoto,
);
