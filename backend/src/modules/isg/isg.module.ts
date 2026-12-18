import { IsgController } from "../../controllers/isg.controller.js";
import { IsgPlanService } from "../../services/isg-plan.service.js";
import { IsgService } from "../../services/isg.service.js";

const service = new IsgService();
export const isgController = new IsgController(service, new IsgPlanService(service));
