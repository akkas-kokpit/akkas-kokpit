import { KvkController } from "../../controllers/kvk.controller.js";
import { KvkImportService } from "../../services/kvk-import.service.js";
import { KvkService } from "../../services/kvk.service.js";

export const kvkController = new KvkController(new KvkService(), new KvkImportService());
