import { DailyReportController } from "../../controllers/daily-report.controller.js";
import { DailyReportRepository } from "../../repositories/daily-report.repository.js";
import { DailyReportService } from "../../services/daily-report.service.js";

const dailyReportRepository = new DailyReportRepository();
const dailyReportService = new DailyReportService(dailyReportRepository);

export const dailyReportController = new DailyReportController(
  dailyReportService,
);