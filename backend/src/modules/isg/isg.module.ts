import { IsgController } from "../../controllers/isg.controller.js";
import { IsgImportService } from "../../services/isg-import.service.js";
import { IsgPlanService } from "../../services/isg-plan.service.js";
import { IsgService } from "../../services/isg.service.js";

export const isgService = new IsgService();
export const isgController = new IsgController(isgService, new IsgPlanService(isgService), new IsgImportService(isgService));
