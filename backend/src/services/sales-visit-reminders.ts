/**
 * Müşteri ziyareti hatırlatması: telefon bildirimi (Web Push).
 *
 * Her iş günü belirlenen saatte (İstanbul, varsayılan 18:30), ziyaret girip
 * "Günü kapat ve gönder" demediği günü olan satışçının bildirim açık bütün
 * cihazlarına bir kez "Ziyaretleriniz bize ulaşmadı" bildirimi gider.
 * Geçmiş günler ve bugün birlikte tek bildirimde toplu sayılır. Bildirime basınca
 * Müşteri Ziyaret Raporum, gönderilmemiş ilk günle açılır.
 *
 * Uygulama içindeki bildirim (zil, menü sayısı) bundan bağımsızdır: geçmiş
 * günler için hemen, bugün için aynı saatten sonra görünür
 * (sales-visit.service.ts → getUnsentDays).
 *
 * Kimlere: aktif, en az bir cihazda bildirimi açık ve gönderilmemiş ziyaret
 * günü olan kişiler. Atlananlar:
 * - Hafta sonu ve resmi tatil (arife yarım gün olduğu için atlanmaz)
 * - O gün tam gün onaylı izinli olanlar
 * - O gün zaten hatırlatma kaydı olanlar
 *
 * Ayarlar (.env):
 * - SALES_VISIT_REMINDERS=on           → açar (varsayılan kapalı)
 * - SALES_VISIT_REMINDER_TIME=18:30    → saat (İstanbul, SS:DD; varsayılan 18:30)
 * - VAPID anahtarları: push.service.ts (günlük rapor hatırlatmasıyla ortak)
 *
 * Aynı kişiye aynı gün ikinci bildirim gitmez: (kişi, gün) veritabanında
 * tekil. Sunucu o saatte kapalıysa, o saatin sonuna kadar açılırsa gönderir;
 * daha sonra geç saatte bildirim atılmaz.
 */
import { prisma } from "../config/env.js";
import { LEAVE_HOLIDAYS } from "../constants/leave-holidays.js";
import { todayInIstanbul } from "../utils/istanbul-date.js";
import { pushConfigured, sendPushToUser } from "./push.service.js";

/** Kontrol aralığı: her dakika (yalnız hatırlatma saati içinde iş yapar) */
const CHECK_EVERY_MS = 60 * 1000;
/** Aynı anda en fazla bu kadar kişi */
const CONCURRENCY = 10;

/** "18:30" → { hour: 18, minute: 30 } (geçersizse 18:30) */
function reminderTime(): { hour: number; minute: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(
    process.env.SALES_VISIT_REMINDER_TIME ?? "18:30",
  );
  const hour = match ? Number(match[1]) : NaN;
  const minute = match ? Number(match[2]) : NaN;
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59
    ? { hour, minute }
    : { hour: 18, minute: 30 };
}

/** İstanbul'da şu anki saat ve dakika */
function istanbulTime(date: Date): { hour: number; minute: number } {
  const [hour, minute] = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Istanbul",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(date)
    .split(":")
    .map(Number);
  return { hour, minute };
}

/**
 * Hatırlatma penceresi: ayarlanan saatten o saatin sonuna kadar
 * (ör. 18:30–18:59). Sunucu 18:30'da kapalıysa 18:59'a kadar yakalar.
 */
function inReminderWindow(now: Date): boolean {
  const target = reminderTime();
  const current = istanbulTime(now);
  return current.hour === target.hour && current.minute >= target.minute;
}

/** Hafta sonu ya da tam gün resmi tatil mi? */
function isDayOff(day: string): boolean {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  if (weekday === 0 || weekday === 6) return true;
  const holiday = LEAVE_HOLIDAYS.get(day);
  return !!holiday && !holiday.half;
}

type UnsentDay = { date: string; count: number };

/** Kişinin bugün dahil gönderilmemiş ziyaret günleri (eskiden yeniye) */
async function findUnsentDays(userId: number, day: string): Promise<UnsentDay[]> {
  const until = new Date(`${day}T00:00:00Z`);
  const rows = await prisma.salesVisit.groupBy({
    by: ["date"],
    where: { repId: userId, date: { lte: until } },
    _count: { _all: true },
    orderBy: { date: "asc" },
  });
  if (rows.length === 0) return [];

  const submitted = await prisma.salesVisitDay.findMany({
    where: {
      userId,
      status: "SUBMITTED",
      date: { in: rows.map((row) => row.date) },
    },
    select: { date: true },
  });
  const sent = new Set(submitted.map((item) => item.date.getTime()));

  return rows
    .filter((row) => !sent.has(row.date.getTime()))
    .map((row) => ({
      date: row.date.toISOString().slice(0, 10),
      count: row._count._all,
    }));
}

/**
 * Hatırlatma gidebilecek kişiler: bildirimi açık, bugün izinli değil, bugün
 * henüz hatırlatılmamış ve en az bir ziyaret girmiş olanlar. Gönderilmemiş
 * günü olup olmadığı kişi kişi ayrıca bakılır.
 */
async function findCandidates(day: string): Promise<{ id: number }[]> {
  const date = new Date(`${day}T00:00:00Z`);

  return prisma.user.findMany({
    where: {
      isActive: true,
      pushSubscriptions: { some: {} },
      salesVisits: { some: { date: { lte: date } } },
      leaves: {
        none: {
          status: "APPROVED",
          period: "FULL_DAY",
          startDate: { lte: date },
          endDate: { gte: date },
        },
      },
      salesVisitReminders: { none: { reminderDate: date } },
    },
    select: { id: true },
    orderBy: { id: "asc" },
  });
}

/**
 * Bildirim metni. Yalnız bugün kaldıysa bugünün ziyaret sayısı yazılır;
 * eski gün de varsa toplu tek cümle (tarihler sayfada görünür).
 */
function messageFor(days: UnsentDay[], today: string): { body: string } {
  if (days.length === 1 && days[0].date === today) {
    return {
      body: `Bugünkü ${days[0].count} ziyaretiniz henüz gönderilmedi. "Günü kapat ve gönder" için dokunun.`,
    };
  }
  return {
    body: `${days.length} gün için gönderilmemiş ziyaretiniz var. Ayrıntılar için dokunun.`,
  };
}

/** Kişiye bugünün hatırlatmasını bir kez gönderir */
async function remind(
  userId: number,
  day: string,
): Promise<"sent" | "failed" | "skipped"> {
  // Gönderilmemiş gün yoksa kayıt bile açılmaz (yarın yeniden bakılır)
  const days = await findUnsentDays(userId, day);
  if (days.length === 0) return "skipped";

  const date = new Date(`${day}T00:00:00Z`);

  // Önce kayıt: (kişi, gün) tekil olduğu için başka bir sunucu / eş zamanlı
  // kontrol aynı kişiye ikinci bildirimi atamaz.
  let reminderId: number;
  try {
    const created = await prisma.salesVisitReminder.create({
      data: { userId, reminderDate: date, dayCount: days.length },
      select: { id: true },
    });
    reminderId = created.id;
  } catch {
    return "skipped";
  }

  const first = days[0];
  const result = await sendPushToUser(userId, {
    title: "Ziyaretleriniz bize ulaşmadı",
    body: messageFor(days, day).body,
    // Gönderilmemiş ilk gün açılır (bugünse tarih yazılmaz, sayfa bugünle açılır)
    url:
      first.date === day
        ? "/satis-ziyaretlerim"
        : `/satis-ziyaretlerim?tarih=${first.date}`,
    tag: `sales-visit-${day}`,
  });

  await prisma.salesVisitReminder.update({
    where: { id: reminderId },
    data:
      result.delivered > 0
        ? { status: "SENT", devices: result.delivered }
        : { status: "FAILED", error: result.error ?? "Hiçbir cihaza ulaşmadı" },
  });

  return result.delivered > 0 ? "sent" : "failed";
}

/** Bugün için hatırlatmaları gönderir (saat kontrolü çağıranda) */
export async function sendSalesVisitReminders(day = todayInIstanbul()): Promise<{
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
 * Sunucu açılışında çağrılır. SALES_VISIT_REMINDERS=on değilse çalışmaz.
 * Hatırlatma penceresinde (ör. 18:30–18:59) her dakika başında kontrol eder;
 * tekil kayıt sayesinde herkese yalnız bir kez gider.
 */
export function startSalesVisitReminders(): void {
  if (process.env.SALES_VISIT_REMINDERS !== "on") {
    console.info(
      "[ziyaret hatırlatma] Kapalı. Açmak için .env: SALES_VISIT_REMINDERS=on",
    );
    return;
  }

  if (!pushConfigured()) {
    console.warn(
      "[ziyaret hatırlatma] VAPID anahtarları tanımlı değil (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY); bildirim gönderilemez.",
    );
    return;
  }

  const { hour, minute } = reminderTime();
  console.info(
    `[ziyaret hatırlatma] Açık: iş günleri ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}'da telefon bildirimi.`,
  );

  let running = false;

  async function check(): Promise<void> {
    if (running || !inReminderWindow(new Date())) return;
    running = true;
    try {
      const counts = await sendSalesVisitReminders();
      if (counts.sent + counts.failed > 0) {
        console.info(
          `[ziyaret hatırlatma] ${counts.sent} kişiye gönderildi, ${counts.failed} kişiye ulaşmadı.`,
        );
      }
    } catch (error) {
      console.error("[ziyaret hatırlatma] Gönderilemedi:", error);
    } finally {
      running = false;
    }
  }

  // Kontroller tam dakikaya hizalanır
  const firstDelay = CHECK_EVERY_MS - (Date.now() % CHECK_EVERY_MS) + 5_000;
  setTimeout(() => {
    void check();
    setInterval(() => void check(), CHECK_EVERY_MS).unref();
  }, firstDelay).unref();
}
