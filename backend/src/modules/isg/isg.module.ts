import { IsgController } from "../../controllers/isg.controller.js";
import { IsgImportService } from "../../services/isg-import.service.js";
import { IsgPlanService } from "../../services/isg-plan.service.js";
import { IsgService } from "../../services/isg.service.js";

const service = new IsgService();
export const isgController = new IsgController(service, new IsgPlanService(service), new IsgImportService(service));
