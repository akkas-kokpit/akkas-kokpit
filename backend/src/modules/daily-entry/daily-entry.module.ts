import { DailyEntryController } from "../../controllers/daily-entry.controller.js";
import { DailyEntryRepository } from "../../repositories/daily-entry.repository.js";
import { DailyEntryService } from "../../services/daily-entry.service.js";

const dailyEntryRepository = new DailyEntryRepository();
const dailyEntryService = new DailyEntryService(dailyEntryRepository);

export const dailyEntryController = new DailyEntryController(dailyEntryService);
