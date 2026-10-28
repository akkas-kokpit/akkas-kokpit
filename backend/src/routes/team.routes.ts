import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { teamController } from "../modules/team/team.module.js";
import {
  createTeamSchema,
  teamIdSchema,
  updateTeamSchema,
} from "../schemas/team.schema.js";

export const teamRouter = Router();

// Ekipler Yetkilendirme ekranından yönetilir
teamRouter.use(
  authenticate,
  requirePasswordChanged,
  requirePermission("permissions:manage"),
);

teamRouter.get("/", teamController.list);
teamRouter.post("/", validate(createTeamSchema), teamController.create);
teamRouter.patch("/:id", validate(updateTeamSchema), teamController.update);
teamRouter.delete("/:id", validate(teamIdSchema), teamController.remove);
