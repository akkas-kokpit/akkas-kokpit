import { WorkTaskController } from "../../controllers/work-task.controller.js";
import { ProjectRepository } from "../../repositories/project.repository.js";
import { WorkTaskRepository } from "../../repositories/work-task.repository.js";
import { WorkTaskNotifier } from "../../services/work-task-notifications.js";
import { WorkTaskReportService } from "../../services/work-task-report.service.js";
import { WorkTaskService } from "../../services/work-task.service.js";
import { requestService } from "../request/request.module.js";

const workTaskRepository = new WorkTaskRepository();
const workTaskNotifier = new WorkTaskNotifier(workTaskRepository);
const workTaskService = new WorkTaskService(workTaskRepository, workTaskNotifier, (viewer, requestId, assigneeId) =>
  requestService.assign(viewer, requestId, assigneeId),
);
const workTaskReportService = new WorkTaskReportService(workTaskRepository, workTaskService);

// Dosya bağlantısında kişinin güncel izinleri (Proje Yönetimi ile aynı hesap)
const projectRepository = new ProjectRepository();

export const workTaskController = new WorkTaskController(
  workTaskService,
  workTaskReportService,
  (userId) => projectRepository.findPermissions(userId),
);
