import type { RequestRepository } from "../repositories/request.repository.js";
import type { RequestNotifier } from "./request-notifications.js";

/** Hatırlatma kontrol aralığı */
const CHECK_EVERY_MS = 15 * 60 * 1000;
/** Hedef zamana bu kadar kala "yaklaşıyor" e-postası gider */
const DUE_SOON_MS = 24 * 60 * 60 * 1000;

/**
 * Talep hatırlatmaları: hedef süresine 24 saatten az kalan ve hedefi geçen
 * açık talepler için atanan kişiye (yoksa yöneticilere) birer kez e-posta.
 * .env'de REQUEST_REMINDERS=off yazılırsa çalışmaz.
 */
export function startRequestReminders(
  repository: RequestRepository,
  notifier: RequestNotifier,
): void {
  if (process.env.REQUEST_REMINDERS === "off") {
    console.info("[talepler] Hatırlatmalar kapalı (REQUEST_REMINDERS=off).");
    return;
  }

  let running = false;

  async function check(): Promise<void> {
    if (running) return;
    running = true;

    try {
      const now = new Date();
      const soon = await repository.findDueSoon(now, new Date(now.getTime() + DUE_SOON_MS));
      for (const { id } of soon) {
        if (await repository.claimReminder(id, "dueSoonMailedAt")) {
          await notifier.deadline(id, "soon");
        }
      }

      const overdue = await repository.findNewlyOverdue(now);
      for (const { id } of overdue) {
        if (await repository.claimReminder(id, "overdueMailedAt")) {
          await notifier.deadline(id, "overdue");
        }
      }
    } catch (error) {
      console.error("[talepler] Hatırlatma kontrolü yapılamadı:", error);
    } finally {
      running = false;
    }
  }

  // Sunucu açılır açılmaz değil, bir dakika sonra başlar
  setTimeout(() => void check(), 60_000).unref();
  setInterval(() => void check(), CHECK_EVERY_MS).unref();
}
