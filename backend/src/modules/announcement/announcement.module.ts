import { AnnouncementController } from "../../controllers/announcement.controller.js";
import { AnnouncementRepository } from "../../repositories/announcement.repository.js";
import { AnnouncementService } from "../../services/announcement.service.js";

const announcementRepository = new AnnouncementRepository();
const announcementService = new AnnouncementService(announcementRepository);

export const announcementController = new AnnouncementController(announcementService);
