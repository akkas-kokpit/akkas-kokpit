import { Router } from "express";

import {
  authenticate,
  requirePasswordChanged,
  requirePermission,
} from "../middlewares/auth.js";
import { myTeamController } from "../modules/my-team/my-team.module.js";

/**
 * Ekibim. "my-teams:view" ekip yöneticisine kendiliğinden açılır
 * (utils/effective-permissions.ts); Admin'e Yetkilendirme'den verilir.
 * Kim hangi ekibi görür: services/my-team.service.ts
 */
export const myTeamRouter = Router();

myTeamRouter.use(authenticate, requirePasswordChanged, requirePermission("my-teams:view"));

myTeamRouter.get("/", myTeamController.getOverview);
