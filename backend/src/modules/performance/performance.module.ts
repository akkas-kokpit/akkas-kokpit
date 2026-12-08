import { PerformanceController } from "../../controllers/performance.controller.js";
import { performanceService } from "../../services/performance.service.js";

export const performanceController = new PerformanceController(
  performanceService,
);
