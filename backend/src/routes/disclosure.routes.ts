import { Router } from "express";

import { authenticate, requirePasswordChanged, requirePermission } from "../middlewares/auth.js";
import { disclosureService } from "../services/disclosure.service.js";
import { HTTP_STATUS } from "../utils/http-status.js";

/**
 * Aydınlatma kayıtları: kim güncel aydınlatma metnini okudu.
 * Kişinin kendi okuma kaydı /auth/me/disclosure altında.
 */
export const disclosureRouter = Router();

disclosureRouter.use(authenticate, requirePasswordChanged);

disclosureRouter.get("/report", requirePermission("disclosure:view"), async (_req, res, next) => {
    try {
        const report = await disclosureService.getReport();
        res.setHeader("Cache-Control", "no-store");
        res.status(HTTP_STATUS.OK).json(report);
    } catch (error) {
        next(error);
    }
});