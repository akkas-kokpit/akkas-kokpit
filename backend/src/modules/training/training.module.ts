import { TrainingController } from "../../controllers/training.controller.js";
import { TrainingRepository } from "../../repositories/training.repository.js";
import { TrainingService } from "../../services/training.service.js";

const trainingRepository = new TrainingRepository();
const trainingService = new TrainingService(trainingRepository);

export const trainingController = new TrainingController(trainingService);
