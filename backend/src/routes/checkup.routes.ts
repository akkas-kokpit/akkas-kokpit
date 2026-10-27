import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { checkupController } from "../modules/checkup/checkup.module.js";
import {
  checkupIdSchema,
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
