import { KvkCalendarController } from "../../controllers/kvk-calendar.controller.js";
import { KvkController } from "../../controllers/kvk.controller.js";
import { KvkCalendarService } from "../../services/kvk-calendar.service.js";
import { KvkImportService } from "../../services/kvk-import.service.js";
import { KvkService } from "../../services/kvk.service.js";

export const kvkController = new KvkController(new KvkService(), new KvkImportService());
export const kvkCalendarController = new KvkCalendarController(new KvkCalendarService());
