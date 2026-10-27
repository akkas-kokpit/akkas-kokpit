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

// Check-up ekranı: "checkup:manage" izni olanlar
checkupRouter.use(
  authenticate,
  requirePasswordChanged,
  requirePermission("checkup:manage"),
);

checkupRouter.get("/", checkupController.list);

checkupRouter.get(
  "/:id",
  validate(checkupIdSchema),
  checkupController.get,
);

checkupRouter.post(
  "/",
  validate(createCheckupSchema),
  checkupController.create,
);

checkupRouter.put(
  "/:id",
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
