
import { PdksController } from "../../controllers/pdks.controller.js";
import { PdksRepository } from "../../repositories/pdks.repository.js";
import { PdksService } from "../../services/pdks.service.js";
import { notifyWeeklyLateArrivals } from "../../services/pdks-late-alerts.js";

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

  // Haftada 3'ten fazla geç kalanlar: "pdks:late-alerts" izni olanlara uygulama içi uyarı (5 dk'da bir)
  let lateRunning = false;
  async function checkLate() {
    if (lateRunning) return;
    lateRunning = true;
    try {
      const sent = await notifyWeeklyLateArrivals();
      if (sent > 0) console.info(`[ÇSYS] ${sent} geç kalma uyarısı oluşturuldu.`);
    } catch (error) {
      console.error("ÇSYS geç kalma kontrolü yapılamadı:", error);
    } finally {
      lateRunning = false;
    }
  }

  void check();
  const timer = setInterval(() => void check(), 30_000);
  timer.unref();
  // Sunucu açılınca hemen değil, bir dakika sonra başlar
  const lateStart = setTimeout(() => void checkLate(), 60_000);
  lateStart.unref();
  const lateTimer = setInterval(() => void checkLate(), 5 * 60_000);
  lateTimer.unref();
  return () => {
    clearInterval(timer);
    clearTimeout(lateStart);
    clearInterval(lateTimer);
  };
}

export const pdksController = new PdksController(pdksService);
