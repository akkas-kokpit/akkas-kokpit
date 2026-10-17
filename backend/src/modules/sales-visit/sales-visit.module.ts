import { SalesVisitController } from "../../controllers/sales-visit.controller.js";
import { SalesVisitRepository } from "../../repositories/sales-visit.repository.js";
import { SalesVisitService } from "../../services/sales-visit.service.js";

const salesVisitRepository = new SalesVisitRepository();
const salesVisitService = new SalesVisitService(salesVisitRepository);

export const salesVisitController = new SalesVisitController(salesVisitService);