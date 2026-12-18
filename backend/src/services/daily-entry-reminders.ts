/**
 * Araç planı hatırlatması: telefon bildirimi (Web Push).
 *
 * Her iş günü sabah belirlenen saatte (İstanbul, varsayılan 09:00), o gün
 * atanmış aracı olup o gün için Panel'de ("Günün işi") hiç kayıt girmemiş
 * kişilerin bildirim açık olan bütün cihazlarına bir kez
 * "34 ABC 123 plakalı aracınızla bugünkü planınızı girmeyi unutmayın"
 * bildirimi gider. Bildirime basınca Panel açılır.
 *
 * Kişiler planı genelde bir gün önceden girdiği için, dün akşam bugünün
 * planını girmiş olan kişiye bildirim gitmez (kayıt tarihi bugün olan
 * herhangi bir kayıt yeterli).
 *
 * Kimlere: o gün aracı olan herkes (aracı süren, atamanın ilave kişisi ve
 * sabit araçta o güne eklenmiş ilave kişi), aktif, "Panel" (my-entries:manage)
 * yetkisi olan ve en az bir cihazda bildirimi açmış kişiler. Atlananlar:
 * - Hafta sonu ve tam gün resmi tatil (arife yarım gün olduğu için atlanmaz)
 * - O gün tam gün onaylı izinli olanlar
 * - O gün için en az bir kaydı olanlar
 * - Pasif araç, iptal edilmiş atama
 *
 * Ayarlar (.env):
 * - DAILY_ENTRY_REMINDERS=on / off   → yazılmazsa DAILY_REPORT_REMINDERS ile aynı
 * - DAILY_ENTRY_REMINDER_HOUR=9      → saat (İstanbul, 0-23; varsayılan 9)
 * - VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT (push.service.ts)
 *
 * Aynı kişiye aynı gün ikinci bildirim gitmez: (kişi, gün) veritabanında
 * tekil. Sunucu o saatte kapalıysa sonradan geç saatte bildirim atılmaz.
 */
import { prisma } from "../config/env.js";
import { LEAVE_HOLIDAYS } from "../constants/leave-holidays.js";
import { permissionHolderWhere } from "../utils/effective-permissions.js";
import { istanbulDayStart, todayInIstanbul } from "../utils/istanbul-date.js";
import { pushConfigured, sendPushToUser } from "./push.service.js";

/** Kontrol aralığı: her dakika (yalnız hatırlatma saati içinde iş yapar) */
const CHECK_EVERY_MS = 60 * 1000;
/** Aynı anda en fazla bu kadar kişi */
const CONCURRENCY = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

function remindersEnabled(): boolean {
    const own = process.env.DAILY_ENTRY_REMINDERS;
    if (own === "on") return true;
    if (own === "off") return false;
    return process.env.DAILY_REPORT_REMINDERS === "on";
}

function reminderHour(): number {
    const hour = Number(process.env.DAILY_ENTRY_REMINDER_HOUR ?? "9");
    return Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : 9;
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

/** Hafta sonu ya da tam gün resmi tatil mi? */
function isDayOff(day: string): boolean {
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
    if (weekday === 0 || weekday === 6) return true;
    const holiday = LEAVE_HOLIDAYS.get(day);
    return !!holiday && !holiday.half;
}

/**
 * O gün aracı olan kişiler ve bildirimde yazacak plaka. Gün içinde birden
 * fazla araç varsa: şu an elinde olan, yoksa günün ilk aracı.
 */
async function findVehicleHolders(day: string): Promise<Map<number, string>> {
    const dayStart = istanbulDayStart(day);
    const dayEnd = new Date(dayStart.getTime() + DAY_MS);
    const dateOnly = new Date(`${day}T00:00:00Z`);
    const now = new Date();

    const assignments = await prisma.vehicleAssignment.findMany({
        where: {
            cancelledAt: null,
            startedAt: { lt: dayEnd },
            OR: [{ endedAt: null }, { endedAt: { gt: dayStart } }],
            vehicle: { isActive: true },
        },
        orderBy: { startedAt: "asc" },
        select: {
            userId: true,
            startedAt: true,
            endedAt: true,
            vehicle: { select: { plate: true } },
            passengers: { where: { removedAt: null }, select: { userId: true } },
            dayPassengers: {
                where: { date: dateOnly, removedAt: null },
                select: { userId: true },
            },
        },
    });

    const plates = new Map<number, string>();
    const activeNow = new Set<number>();

    for (const item of assignments) {
        const isActive =
            item.startedAt <= now && (!item.endedAt || item.endedAt > now);
        const people = [
            item.userId,
            ...item.passengers.map((p) => p.userId),
            ...item.dayPassengers.map((p) => p.userId),
        ];
        for (const userId of people) {
            // Şu an elindeki araç, sıradaki / önceki aracın önüne geçer
            if (isActive && !activeNow.has(userId)) {
                plates.set(userId, item.vehicle.plate);
                activeNow.add(userId);
            } else if (!plates.has(userId)) {
                plates.set(userId, item.vehicle.plate);
            }
        }
    }

    return plates;
}

/** Hatırlatma gidecek kişiler (araç sahipleri içinden) */
async function findCandidates(
    day: string,
    userIds: number[],
): Promise<{ id: number }[]> {
    if (userIds.length === 0) return [];
    const date = new Date(`${day}T00:00:00Z`);

    return prisma.user.findMany({
        where: {
            id: { in: userIds },
            isActive: true,
            // Panel'e (Günün işi) kayıt girebilenler
            OR: permissionHolderWhere("my-entries:manage"),
            // En az bir cihazda bildirim açık
            pushSubscriptions: { some: {} },
            // Bugün için kaydı olan (dün akşam plan girmiş olan da) hatırlatılmaz
            dailyEntries: { none: { entryDate: date } },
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
            dailyEntryReminders: { none: { entryDate: date } },
        },
        select: { id: true },
        orderBy: { id: "asc" },
    });
}

/** Bildirimin içeriği (gerçek hatırlatma ve deneme aynı metni kullanır) */
export function dailyEntryReminderPayload(plate: string, day: string) {
    return {
        title: "Bugünkü araç planınızı girmeyi unutmayın",
        body: `${plate} plakalı aracınızla bugünkü planınızı henüz girmediniz. Girmek için dokunun.`,
        url: "/panel",
        tag: `daily-entry-${day}`,
    };
}

/** Deneme için: kişinin bugünkü aracının plakası (yoksa null) */
export async function todayPlateOf(userId: number): Promise<string | null> {
    const plates = await findVehicleHolders(todayInIstanbul());
    return plates.get(userId) ?? null;
}

/** Kişiye bugünün hatırlatmasını bir kez gönderir */
async function remind(
    userId: number,
    day: string,
    plate: string,
): Promise<"sent" | "failed" | "skipped"> {
    const date = new Date(`${day}T00:00:00Z`);

    // Önce kayıt: (kişi, gün) tekil olduğu için ikinci bildirim atılamaz
    let reminderId: number;
    try {
        const created = await prisma.dailyEntryReminder.create({
            data: { userId, entryDate: date },
            select: { id: true },
        });
        reminderId = created.id;
    } catch {
        return "skipped";
    }

    // Kayıt ile gönderim arasında plan girildiyse bildirim atılmaz
    const enteredMeanwhile = await prisma.dailyEntry.count({
        where: { userId, entryDate: date },
    });
    if (enteredMeanwhile > 0) {
        await prisma.dailyEntryReminder.update({
            where: { id: reminderId },
            data: { status: "SKIPPED", error: "Gönderim öncesi plan girildi" },
        });
        return "skipped";
    }

    const result = await sendPushToUser(
        userId,
        dailyEntryReminderPayload(plate, day),
    );

    await prisma.dailyEntryReminder.update({
        where: { id: reminderId },
        data:
            result.delivered > 0
                ? { status: "SENT", devices: result.delivered }
                : { status: "FAILED", error: result.error ?? "Hiçbir cihaza ulaşmadı" },
    });

    return result.delivered > 0 ? "sent" : "failed";
}

/** Bugün için hatırlatmaları gönderir (saat kontrolü çağıranda) */
export async function sendDailyEntryReminders(day = todayInIstanbul()): Promise<{
    sent: number;
    failed: number;
    skipped: number;
}> {
    const counts = { sent: 0, failed: 0, skipped: 0 };
    if (isDayOff(day)) return counts;

    const plates = await findVehicleHolders(day);
    const candidates = await findCandidates(day, [...plates.keys()]);

    for (let i = 0; i < candidates.length; i += CONCURRENCY) {
        const batch = candidates.slice(i, i + CONCURRENCY);
        const results = await Promise.all(
            batch.map((candidate) =>
                remind(candidate.id, day, plates.get(candidate.id)!),
            ),
        );
        for (const result of results) counts[result] += 1;
    }
    return counts;
}

/**
 * Sunucu açılışında çağrılır. Belirlenen saat içinde (ör. 09:00–09:59) her
 * dakika başında kontrol eder; tekil kayıt sayesinde herkese yalnız bir kez
 * gider. Saat içinde sonradan araç atanan kişiye de o saat bitene kadar gider.
 */
export function startDailyEntryReminders(): void {
    if (!remindersEnabled()) {
        console.info(
            "[araç planı hatırlatma] Kapalı. Açmak için .env: DAILY_ENTRY_REMINDERS=on",
        );
        return;
    }

    if (!pushConfigured()) {
        console.warn(
            "[araç planı hatırlatma] VAPID anahtarları tanımlı değil (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY); bildirim gönderilemez.",
        );
        return;
    }

    const hour = reminderHour();
    console.info(
        `[araç planı hatırlatma] Açık: iş günleri ${String(hour).padStart(2, "0")}:00'da telefon bildirimi.`,
    );

    let running = false;

    async function check(): Promise<void> {
        if (running || istanbulHour(new Date()) !== hour) return;
        running = true;
        try {
            const counts = await sendDailyEntryReminders();
            if (counts.sent + counts.failed > 0) {
                console.info(
                    `[araç planı hatırlatma] ${counts.sent} kişiye gönderildi, ${counts.failed} kişiye ulaşmadı.`,
                );
            }
        } catch (error) {
            console.error("[araç planı hatırlatma] Gönderilemedi:", error);
        } finally {
            running = false;
        }
    }

    // Kontroller tam dakikaya hizalanır: bildirim 09:00'da (birkaç saniye içinde) çıkar
    const firstDelay = CHECK_EVERY_MS - (Date.now() % CHECK_EVERY_MS) + 5_000;
    setTimeout(() => {
        void check();
        setInterval(() => void check(), CHECK_EVERY_MS).unref();
    }, firstDelay).unref();
}