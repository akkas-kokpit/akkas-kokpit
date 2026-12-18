import type { ProjectRepository } from "../repositories/project.repository.js";
import { todayInIstanbul, toDateOnly } from "../utils/istanbul-date.js";
import type { ProjectNotifier } from "./project-notifications.js";

/** Hatırlatma kontrol aralığı */
const CHECK_EVERY_MS = 15 * 60 * 1000;
/** E-postalar İstanbul saatiyle bu saatten önce gönderilmez */
const SEND_FROM_HOUR = 8;

const hourFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Istanbul",
  hour: "2-digit",
  hourCycle: "h23",
});

/**
 * Görev hatırlatmaları: son tarihi bugün olan ve son tarihi geçen açık görevler
 * için atanan kişiye (yoksa açan kişiye) birer kez e-posta. Geciken görevler
 * proje yöneticilerine de bildirilir. .env'de PROJECT_REMINDERS=off yazılırsa çalışmaz.
 */
export function startProjectReminders(
  repository: ProjectRepository,
  notifier: ProjectNotifier,
): void {
  if (process.env.PROJECT_REMINDERS === "off") {
    console.info("[projeler] Hatırlatmalar kapalı (PROJECT_REMINDERS=off).");
    return;
  }

  let running = false;

  async function check(): Promise<void> {
    if (running) return;
    if (Number(hourFormatter.format(new Date())) < SEND_FROM_HOUR) return;
    running = true;

    try {
      const today = toDateOnly(todayInIstanbul());

      for (const { id } of await repository.findDueToday(today)) {
        if (await repository.claimReminder(id, "dueSoonMailedAt")) {
          await notifier.deadline(id, "today");
        }
      }

      for (const { id } of await repository.findNewlyOverdue(today)) {
        if (await repository.claimReminder(id, "overdueMailedAt")) {
          await notifier.deadline(id, "overdue");
        }
      }
    } catch (error) {
      console.error("[projeler] Hatırlatma kontrolü yapılamadı:", error);
    } finally {
      running = false;
    }
  }

  // Sunucu açılır açılmaz değil, bir dakika sonra başlar
  setTimeout(() => void check(), 60_000).unref();
  setInterval(() => void check(), CHECK_EVERY_MS).unref();
}
