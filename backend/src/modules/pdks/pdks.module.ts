
import { PdksController } from "../../controllers/pdks.controller.js";
import { PdksRepository } from "../../repositories/pdks.repository.js";
import { PdksService } from "../../services/pdks.service.js";

const pdksRepository = new PdksRepository();
const pdksService = new PdksService(pdksRepository);

export const pdksController = new PdksController(pdksService);
