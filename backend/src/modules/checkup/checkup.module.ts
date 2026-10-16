import { CheckupController } from "../../controllers/checkup.controller.js";
import { CheckupRepository } from "../../repositories/checkup.repository.js";
import { CheckupService } from "../../services/checkup.service.js";

const checkupRepository = new CheckupRepository();
const checkupService = new CheckupService(
  checkupRepository,
);

export const checkupController = new CheckupController(
  checkupService,
);
