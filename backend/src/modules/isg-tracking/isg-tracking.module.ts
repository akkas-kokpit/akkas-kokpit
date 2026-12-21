import { IsgTrackingController } from "../../controllers/isg-tracking.controller.js";
import { IsgTrackingRepository } from "../../repositories/isg-tracking.repository.js";
import { IsgTrackingService } from "../../services/isg-tracking.service.js";

const repository = new IsgTrackingRepository();
const service = new IsgTrackingService(repository);

export const isgTrackingController = new IsgTrackingController(service);
