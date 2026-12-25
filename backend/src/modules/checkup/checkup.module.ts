import { CheckupReportController } from "../../controllers/checkup-report.controller.js";
import { CheckupController } from "../../controllers/checkup.controller.js";
import { CheckupReportRepository } from "../../repositories/checkup-report.repository.js";
import { CheckupRepository } from "../../repositories/checkup.repository.js";
import { CheckupLinkService } from "../../services/checkup-link.service.js";
import { CheckupReportService } from "../../services/checkup-report.service.js";
import { CheckupService } from "../../services/checkup.service.js";

const checkupRepository = new CheckupRepository();
const checkupReportRepository = new CheckupReportRepository();

const checkupService = new CheckupService(
  checkupRepository,
  checkupReportRepository,
);
const checkupReportService = new CheckupReportService(
  checkupReportRepository,
  checkupService,
);

export const checkupLinkService = new CheckupLinkService(checkupService);

export const checkupController = new CheckupController(
  checkupService,
);
export const checkupReportController = new CheckupReportController(
  checkupReportService,
);
