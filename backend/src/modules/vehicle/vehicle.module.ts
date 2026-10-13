import { VehicleController } from "../../controllers/vehicle.controller.js";
import { VehicleRepository } from "../../repositories/vehicle.repository.js";
import { VehicleService } from "../../services/vehicle.service.js";

const vehicleRepository = new VehicleRepository();
const vehicleService = new VehicleService(vehicleRepository);

export const vehicleController = new VehicleController(vehicleService);
