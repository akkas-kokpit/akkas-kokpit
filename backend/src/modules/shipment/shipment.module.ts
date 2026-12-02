import { ShipmentController } from "../../controllers/shipment.controller.js";
import { ShipmentRepository } from "../../repositories/shipment.repository.js";
import { ShipmentService } from "../../services/shipment.service.js";

const shipmentService = new ShipmentService(new ShipmentRepository());

export const shipmentController = new ShipmentController(shipmentService);