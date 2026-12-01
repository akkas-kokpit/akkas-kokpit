import { VisitorController } from "../../controllers/visitor.controller.js";
import { VisitorRepository } from "../../repositories/visitor.repository.js";
import { startVisitorJobs } from "../../services/visitor-jobs.js";
import { VisitorService } from "../../services/visitor.service.js";

const visitorService = new VisitorService(new VisitorRepository());

// Otomatik çıkış saati geçen ziyaretleri kapatan arka plan işi
startVisitorJobs(visitorService);

export const visitorController = new VisitorController(visitorService);