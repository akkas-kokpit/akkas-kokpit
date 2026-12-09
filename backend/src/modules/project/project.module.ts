import { ProjectController } from "../../controllers/project.controller.js";
import { ProjectRepository } from "../../repositories/project.repository.js";
import { ProjectNotifier } from "../../services/project-notifications.js";
import { startProjectReminders } from "../../services/project-reminders.js";
import { ProjectService } from "../../services/project.service.js";

const projectRepository = new ProjectRepository();
const projectNotifier = new ProjectNotifier(projectRepository);
const projectService = new ProjectService(projectRepository, projectNotifier);

export const projectController = new ProjectController(projectService);

/** server.ts açılışta çağırır: görev son tarih hatırlatmaları */
export function startProjectJobs(): void {
  startProjectReminders(projectRepository, projectNotifier);
}
