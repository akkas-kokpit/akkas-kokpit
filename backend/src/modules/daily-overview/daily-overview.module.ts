import { DailyOverviewController } from "../../controllers/daily-overview.controller.js";
import { DailyOverviewRepository } from "../../repositories/daily-overview.repository.js";
import { DailyOverviewService } from "../../services/daily-overview.service.js";

const dailyOverviewService = new DailyOverviewService(
  new DailyOverviewRepository(),
);

export const dailyOverviewController = new DailyOverviewController(
  dailyOverviewService,
);
