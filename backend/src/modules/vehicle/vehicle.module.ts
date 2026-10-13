import { VehicleController } from "../../controllers/vehicle.controller.js";
import { UserRepository } from "../../repositories/user.repository.js";
import { VehicleRepository } from "../../repositories/vehicle.repository.js";
import { VehicleService } from "../../services/vehicle.service.js";

const vehicleRepository = new VehicleRepository();
const userRepository = new UserRepository();

const vehicleService = new VehicleService(vehicleRepository, userRepository);

export const vehicleController = new VehicleController(vehicleService);
