import type { DailyReportService } from "./daily-report.service.js";

/** Kontrol aralığı */
const CHECK_EVERY_MS = 15 * 60 * 1000;
/** Bildirimler bu saatten (İstanbul) sonra gider: gece mail atılmaz */
const START_HOUR = 8;

function istanbulHour(date: Date): number {
  return Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Istanbul",
      hour: "2-digit",
      hour12: false,
    }).format(date),
  );
}

/**
 * İzin gün sonu kontrolü: günleri geçen onaylı izinler PDKS ile
 * karşılaştırılır; uyumluysa yıllık izinden düşülür ve çalışana bildirim
 * gider, uyumsuzsa yöneticiye uyarı gider.
 * .env'de LEAVE_JOBS=off yazılırsa çalışmaz.
 */
export function startLeaveJobs(service: DailyReportService): void {
  if (process.env.LEAVE_JOBS === "off") {
    console.info("[izinler] Gün sonu kontrolü kapalı (LEAVE_JOBS=off).");
    return;
  }

  let running = false;

  async function check(): Promise<void> {
    if (running || istanbulHour(new Date()) < START_HOUR) return;
    running = true;

    try {
      await service.processFinishedLeaves();
      // 2 günden uzun onay bekleyen taleplerde onaycılara hatırlatma
      await service.processPendingReminders();
      // İşe giriş yıldönümünde "yıllık izin hakkınız eklendi" bildirimi
      await service.processGrantNotices();
    } catch (error) {
      console.error("[izinler] Gün sonu kontrolü yapılamadı:", error);
    } finally {
      running = false;
    }
  }

  // Sunucu açılır açılmaz değil, bir dakika sonra başlar
  setTimeout(() => void check(), 60_000).unref();
  setInterval(() => void check(), CHECK_EVERY_MS).unref();
}
