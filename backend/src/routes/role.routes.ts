import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { auditDeniedPermission } from "../middlewares/audit-denied-permission.js";
import { validate } from "../middlewares/validate.js";
import { AuditModule } from "../generated/prisma/client.js";
import { roleController } from "../modules/role/role.module.js";
import {
  createRoleSchema,
  permissionHistorySchema,
  roleIdSchema,
  updateRoleSchema,
  updateUserAccessSchema,
} from "../schemas/role.schema.js";

export const roleRouter = Router();

// Yetkilendirme ekranını görmek "permissions:view" ister ("permissions:manage"
// onu da açar); rol, izin değiştiren bütün işlemler "permissions:manage" ister.
roleRouter.use(
  authenticate,
  requirePasswordChanged,
  requirePermission("permissions:view", "permissions:manage"),
);

const manage = requirePermission("permissions:manage");

// Geçmiş: kim, kime, hangi yetkiyi verdi. Yalnız yetki verebilenler görür.
roleRouter.get("/history", manage, validate(permissionHistorySchema), roleController.history);
// Excel tarayıcıda hazırlanır; aktaran kişi buradan kayda geçer
roleRouter.post("/matrix-export", roleController.logMatrixExport);

// Kişilerin rolleri ve kişiye özel izinleri
roleRouter.get("/users", roleController.listUsers);
roleRouter.put(
  "/users/:id",
  manage,
  validate(updateUserAccessSchema),
  roleController.updateUserAccess,
);

// Roller
roleRouter.get("/", roleController.list);
roleRouter.post("/", manage, validate(createRoleSchema), roleController.create);
roleRouter.patch("/:id", manage, validate(updateRoleSchema), roleController.update);
roleRouter.delete("/:id", manage, validate(roleIdSchema), roleController.remove);

roleRouter.use(auditDeniedPermission(AuditModule.PERMISSION));
