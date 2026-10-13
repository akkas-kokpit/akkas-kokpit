import { AssignmentController } from "../../controllers/assignment.controller.js";
import { AssignmentRepository } from "../../repositories/assignment.repository.js";
import { UserRepository } from "../../repositories/user.repository.js";
import { VehicleRepository } from "../../repositories/vehicle.repository.js";
import { AssignmentService } from "../../services/assignment.service.js";

const assignmentService = new AssignmentService(
  new AssignmentRepository(),
  new VehicleRepository(),
  new UserRepository(),
);

export const assignmentController = new AssignmentController(assignmentService);
