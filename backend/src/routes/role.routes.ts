import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { roleController } from "../modules/role/role.module.js";
import {
  createRoleSchema,
  roleIdSchema,
  updateRoleSchema,
  updateUserAccessSchema,
} from "../schemas/role.schema.js";

export const roleRouter = Router();

// Yetkilendirme ekranının bütün işlemleri "permissions:manage" ister
roleRouter.use(
  authenticate,
  requirePasswordChanged,
  requirePermission("permissions:manage"),
);

// Kişilerin rolleri ve kişiye özel izinleri
roleRouter.get("/users", roleController.listUsers);
roleRouter.put(
  "/users/:id",
  validate(updateUserAccessSchema),
  roleController.updateUserAccess,
);

// Roller
roleRouter.get("/", roleController.list);
roleRouter.post("/", validate(createRoleSchema), roleController.create);
roleRouter.patch("/:id", validate(updateRoleSchema), roleController.update);
roleRouter.delete("/:id", validate(roleIdSchema), roleController.remove);
