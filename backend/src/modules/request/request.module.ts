import { RequestController } from "../../controllers/request.controller.js";
import { RequestRepository } from "../../repositories/request.repository.js";
import { WorkTaskRepository } from "../../repositories/work-task.repository.js";
import { RequestNotifier } from "../../services/request-notifications.js";
import { RequestWorkTaskSync } from "../../services/request-work-task-sync.js";
import { startRequestReminders } from "../../services/request-reminders.js";
import { RequestService } from "../../services/request.service.js";

const requestRepository = new RequestRepository();
const requestNotifier = new RequestNotifier(requestRepository);
// İşleme alınan talep, karşılayan kişinin görevlerine düşer (Görev Yönetimi)
const requestTaskSync = new RequestWorkTaskSync(new WorkTaskRepository());
const requestService = new RequestService(requestRepository, requestNotifier, requestTaskSync);

export const requestController = new RequestController(requestService);

/** Görev Yönetimi: panoda talep görevi sürüklenince talep de yönlendirilir */
export { requestService };

/** server.ts açılışta çağırır: hedef süre hatırlatmaları */
export function startRequestJobs(): void {
  startRequestReminders(requestRepository, requestNotifier);
}
