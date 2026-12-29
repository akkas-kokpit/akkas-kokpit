/**
 * Günlük rapor hatırlatması: telefon bildirimi (Web Push).
 *
 * Her iş günü belirlenen saatte (İstanbul, varsayılan 21:00), o gün henüz
 * rapor göndermemiş kişilerin bildirim açık olan bütün cihazlarına bir kez
 * "Raporunuz ulaşmadı" bildirimi gider. Bildirime basınca Günlük Raporum açılır.
 *
 * Kimlere: "Günlük raporum" yazabilen (admin olmayan herkes; Admin'de
 * Yetkilendirme'deki kutusu açıksa), aktif ve en az bir cihazda bildirimi
 * açmış kişiler. Atlananlar:
 * - Hafta sonu ve resmi tatil (arife yarım gün olduğu için atlanmaz)
 * - O gün tam gün onaylı izinli olanlar
 * - O gün en az bir rapor göndermiş olanlar (taslak gönderilmiş sayılmaz)
 *
 * Ayarlar (.env):
 * - DAILY_REPORT_REMINDERS=on        → açar (varsayılan kapalı)
 * - DAILY_REPORT_REMINDER_HOUR=21    → saat (İstanbul, 0-23; varsayılan 21)
 * - VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT (push.service.ts)
 *
 * Aynı kişiye aynı gün ikinci bildirim gitmez: (kişi, gün) veritabanında
 * tekil. Sunucu o saatte kapalıysa sonradan geç saatte bildirim atılmaz
 * (yalnız o saat içinde gönderilir).
 */
import { prisma } from "../config/env.js";
import { LEAVE_HOLIDAYS } from "../constants/leave-holidays.js";
import { todayInIstanbul } from "../utils/istanbul-date.js";
import { pushConfigured, sendPushToUser } from "./push.service.js";

/** Kontrol aralığı: her dakika (yalnız hatırlatma saati içinde iş yapar) */
const CHECK_EVERY_MS = 60 * 1000;
/** Aynı anda en fazla bu kadar kişi */
const CONCURRENCY = 10;

function reminderHour(): number {
  const hour = Number(process.env.DAILY_REPORT_REMINDER_HOUR ?? "21");
  return Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : 21;
}

function istanbulHour(date: Date): number {
  return Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Istanbul",
      hour: "2-digit",
      hour12: false,
    }).format(date),
  );
}

/** "2026-12-09" → "09.12.2026" */
const trDate = (iso: string) => iso.split("-").reverse().join(".");

/** Hafta sonu ya da tam gün resmi tatil mi? */
function isDayOff(day: string): boolean {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  if (weekday === 0 || weekday === 6) return true;
  const holiday = LEAVE_HOLIDAYS.get(day);
  return !!holiday && !holiday.half;
}

/** O gün hatırlatma gidecek kişiler (bildirimi açık olanlar) */
async function findCandidates(day: string): Promise<{ id: number }[]> {
  const date = new Date(`${day}T00:00:00Z`);

  return prisma.user.findMany({
    where: {
      isActive: true,
      // "Günlük raporum" yazabilenler: admin olmayan herkes (temel izin, her
      // çalışanda var; veritabanında ayrıca kayıtlı değil) ve Yetkilendirme'de
      // bu kutusu işaretli Admin'ler
      OR: [
        { roleAssignments: { none: { role: { isSystem: true } } } },
        {
          roleAssignments: {
            some: {
              role: {
                isSystem: true,
                permissions: { some: { permission: "my-report:write" } },
              },
            },
          },
        },
      ],
      // "Günlük raporum" kişiye özel kapatılmışsa hatırlatma gitmez
      deniedPermissions: { none: { permission: "my-report:write" } },
      // En az bir cihazda bildirim açık
      pushSubscriptions: { some: {} },
      // O gün rapor göndermiş olan hatırlatılmaz
      dailyReports: {
        none: { reportDate: date, status: "SUBMITTED" },
      },
      // O gün tam gün izinli olan hatırlatılmaz
      leaves: {
        none: {
          status: "APPROVED",
          period: "FULL_DAY",
          startDate: { lte: date },
          endDate: { gte: date },
        },
      },
      // Bugün zaten hatırlatma kaydı olan (gönderilmiş ya da denenmiş) atlanır
      dailyReportReminders: { none: { reportDate: date } },
    },
    select: { id: true },
    orderBy: { id: "asc" },
  });
}

/** Kişiye bugünün hatırlatmasını bir kez gönderir */
async function remind(
  userId: number,
  day: string,
): Promise<"sent" | "failed" | "skipped"> {
  const date = new Date(`${day}T00:00:00Z`);

  // Önce kayıt: (kişi, gün) tekil olduğu için başka bir sunucu / eş zamanlı
  // kontrol aynı kişiye ikinci bildirimi atamaz.
  let reminderId: number;
  try {
    const created = await prisma.dailyReportReminder.create({
      data: { userId, reportDate: date },
      select: { id: true },
    });
    reminderId = created.id;
  } catch {
    return "skipped";
  }

  // Kayıt ile gönderim arasında rapor gönderildiyse bildirim atılmaz
  const sentMeanwhile = await prisma.dailyReport.count({
    where: { userId, reportDate: date, status: "SUBMITTED" },
  });
  if (sentMeanwhile > 0) {
    await prisma.dailyReportReminder.update({
      where: { id: reminderId },
      data: { status: "SKIPPED", error: "Gönderim öncesi rapor gönderildi" },
    });
    return "skipped";
  }

  const result = await sendPushToUser(userId, {
    title: "Günlük raporunuz ulaşmadı",
    body: `${trDate(day)} tarihli günlük raporunuz henüz gönderilmedi. Göndermek için dokunun.`,
    url: "/my-report",
    tag: `daily-report-${day}`,
  });

  await prisma.dailyReportReminder.update({
    where: { id: reminderId },
    data:
      result.delivered > 0
        ? { status: "SENT", devices: result.delivered }
        : { status: "FAILED", error: result.error ?? "Hiçbir cihaza ulaşmadı" },
  });

  return result.delivered > 0 ? "sent" : "failed";
}

/** Bugün için hatırlatmaları gönderir (saat kontrolü çağıranda) */
export async function sendDailyReportReminders(day = todayInIstanbul()): Promise<{
  sent: number;
  failed: number;
  skipped: number;
}> {
  const counts = { sent: 0, failed: 0, skipped: 0 };
  if (isDayOff(day)) return counts;

  const candidates = await findCandidates(day);
  for (let i = 0; i < candidates.length; i += CONCURRENCY) {
    const batch = candidates.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map((candidate) => remind(candidate.id, day)),
    );
    for (const result of results) counts[result] += 1;
  }
  return counts;
}

/**
 * Sunucu açılışında çağrılır. DAILY_REPORT_REMINDERS=on değilse çalışmaz.
 * Belirlenen saat içinde (ör. 21:00–21:59) her dakika başında kontrol eder;
 * tekil kayıt sayesinde herkese yalnız bir kez gider.
 */
export function startDailyReportReminders(): void {
  if (process.env.DAILY_REPORT_REMINDERS !== "on") {
    console.info(
      "[rapor hatırlatma] Kapalı. Açmak için .env: DAILY_REPORT_REMINDERS=on",
    );
    return;
  }

  if (!pushConfigured()) {
    console.warn(
      "[rapor hatırlatma] VAPID anahtarları tanımlı değil (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY); bildirim gönderilemez.",
    );
    return;
  }

  const hour = reminderHour();
  console.info(
    `[rapor hatırlatma] Açık: iş günleri ${String(hour).padStart(2, "0")}:00'da telefon bildirimi.`,
  );

  let running = false;

  async function check(): Promise<void> {
    if (running || istanbulHour(new Date()) !== hour) return;
    running = true;
    try {
      const counts = await sendDailyReportReminders();
      if (counts.sent + counts.failed > 0) {
        console.info(
          `[rapor hatırlatma] ${counts.sent} kişiye gönderildi, ${counts.failed} kişiye ulaşmadı.`,
        );
      }
    } catch (error) {
      console.error("[rapor hatırlatma] Gönderilemedi:", error);
    } finally {
      running = false;
    }
  }

  // Kontroller tam dakikaya hizalanır: bildirim 21:00'da (birkaç saniye
  // içinde) çıkar, sunucunun açıldığı saniyeye göre kaymaz
  const firstDelay = CHECK_EVERY_MS - (Date.now() % CHECK_EVERY_MS) + 5_000;
  setTimeout(() => {
    void check();
    setInterval(() => void check(), CHECK_EVERY_MS).unref();
  }, firstDelay).unref();
}
