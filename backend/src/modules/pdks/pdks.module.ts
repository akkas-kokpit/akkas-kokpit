
import { PdksController } from "../../controllers/pdks.controller.js";
import { PdksRepository } from "../../repositories/pdks.repository.js";
import { PdksService } from "../../services/pdks.service.js";

const pdksRepository = new PdksRepository();
const pdksService = new PdksService(pdksRepository);

export function startPdksJobs(): () => void {
  let running = false;

  async function check() {
    if (running) return;
    running = true;
    try {
      await pdksService.closeFinishedSessions();
    } catch (error) {
      console.error("ÇSYS mesai kontrolü yapılamadı:", error);
    } finally {
      running = false;
    }
  }

  void check();
  const timer = setInterval(() => void check(), 30_000);
  timer.unref();
  return () => clearInterval(timer);
}

export const pdksController = new PdksController(pdksService);
