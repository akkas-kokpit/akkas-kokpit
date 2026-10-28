import { VehicleRecordController } from "../../controllers/vehicle-record.controller.js";
import { VehicleRecordRepository } from "../../repositories/vehicle-record.repository.js";
import { VehicleRecordService } from "../../services/vehicle-record.service.js";
export const vehicleRecordController = new VehicleRecordController(new VehicleRecordService(new VehicleRecordRepository()));
