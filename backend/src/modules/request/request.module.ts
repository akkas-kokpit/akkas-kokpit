import { RequestController } from "../../controllers/request.controller.js";
import { RequestRepository } from "../../repositories/request.repository.js";
import { RequestNotifier } from "../../services/request-notifications.js";
import { startRequestReminders } from "../../services/request-reminders.js";
import { RequestService } from "../../services/request.service.js";

const requestRepository = new RequestRepository();
const requestNotifier = new RequestNotifier(requestRepository);
const requestService = new RequestService(requestRepository, requestNotifier);

export const requestController = new RequestController(requestService);

/** server.ts açılışta çağırır: hedef süre hatırlatmaları */
export function startRequestJobs(): void {
  startRequestReminders(requestRepository, requestNotifier);
}
