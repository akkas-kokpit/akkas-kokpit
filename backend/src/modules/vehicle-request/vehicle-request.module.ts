import { VehicleRequestController } from "../../controllers/vehicle-request.controller.js";
import { VehicleRequestRepository } from "../../repositories/vehicle-request.repository.js";
import { VehicleRequestService } from "../../services/vehicle-request.service.js";

const vehicleRequestService = new VehicleRequestService(
    new VehicleRequestRepository(),
);

export const vehicleRequestController = new VehicleRequestController(
    vehicleRequestService,
);