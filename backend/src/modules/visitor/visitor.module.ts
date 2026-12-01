import { VisitorController } from "../../controllers/visitor.controller.js";
import { VisitorRepository } from "../../repositories/visitor.repository.js";
import { VisitorService } from "../../services/visitor.service.js";

const visitorService = new VisitorService(new VisitorRepository());

export const visitorController = new VisitorController(visitorService);