import { DailyReportController } from "../../controllers/daily-report.controller.js";
import { DailyReportRepository } from "../../repositories/daily-report.repository.js";
import { DailyReportService } from "../../services/daily-report.service.js";
import { startDailyReportReminders } from "../../services/daily-report-reminders.js";
import { startLeaveJobs } from "../../services/leave-jobs.js";

const dailyReportRepository = new DailyReportRepository();
const dailyReportService = new DailyReportService(dailyReportRepository);

export const dailyReportController = new DailyReportController(
  dailyReportService,
);

/** server.ts açılışta çağırır: izin gün sonu kontrolü, rapor hatırlatması */
export function startDailyReportJobs(): void {
  startLeaveJobs(dailyReportService);
  startDailyReportReminders();
}