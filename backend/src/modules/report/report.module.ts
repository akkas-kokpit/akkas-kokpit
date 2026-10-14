import { ReportController } from "../../controllers/report.controller.js";
import { ReportRepository } from "../../repositories/report.repository.js";
import { ReportService } from "../../services/report.service.js";

const reportService = new ReportService(new ReportRepository());

export const reportController = new ReportController(reportService);
