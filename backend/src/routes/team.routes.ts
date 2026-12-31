import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { AuditModule } from "../generated/prisma/client.js";
import { auditDeniedPermission } from "../middlewares/audit-denied-permission.js";
import { validate } from "../middlewares/validate.js";
import { teamController } from "../modules/team/team.module.js";
import {
  createTeamSchema,
  teamIdSchema,
  updateTeamSchema,
} from "../schemas/team.schema.js";

export const teamRouter = Router();

// Ekipler Yetkilendirme ekranından yönetilir: görmek "permissions:view",
// değiştirmek "permissions:manage" ister
teamRouter.use(
  authenticate,
  requirePasswordChanged,
  requirePermission("permissions:view", "permissions:manage"),
);

const manage = requirePermission("permissions:manage");

teamRouter.get("/", teamController.list);
teamRouter.post("/", manage, validate(createTeamSchema), teamController.create);
teamRouter.patch("/:id", manage, validate(updateTeamSchema), teamController.update);
teamRouter.delete("/:id", manage, validate(teamIdSchema), teamController.remove);

teamRouter.use(auditDeniedPermission(AuditModule.TEAM));
