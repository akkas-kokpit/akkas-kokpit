/**
 * Özel gün kutlaması: telefon bildirimi (Web Push).
 *
 * GREETING_PUSHES listesindeki gün ve saatte (İstanbul), aktif olan ve en az
 * bir cihazda bildirimi açmış herkese bir kez kutlama gider. Bildirime
 * basınca ana sayfa açılır; oradaki kartın metinleri frontend/lib/season.ts'te.
 *
 * Aynı kişiye aynı kutlama ikinci kez gitmez: (kişi, kutlama) veritabanında
 * tekil. Sunucu o saatte kapalıysa iki saat içinde açılınca gönderilir, daha
 * sonra gönderilmez.
 *
 * Yeni bir gün için listeye bir satır eklemek yeterlidir.
 *
 * Doğum günü: kişi kartında doğum tarihi olan herkese kendi gününde, yılda bir
 * kez gider. Yaş ve doğum yılı hiçbir yerde yazmaz.
 *
 * Ayar: GREETING_PUSH=on / off. Canlıda varsayılan açık (compose.prod.yml);
 * tanımlı olmayan ortamda (dev, yerel) kapalıdır, oradan kimseye bildirim gitmez.
 */
import { prisma } from "../config/env.js";
import { isBirthdayOn } from "../utils/birthday.js";
import { pushConfigured, sendPushToUser } from "./push.service.js";

type GreetingPush = {
    /** Gönderim kaydında tutulan ad; değiştirilirse bildirim yeniden gider */
    id: string;
    /** YYYY-AA-GG */
    day: string;
    /** Gönderim saati (İstanbul, 0-23) */
    hour: number;
    title: (fullName: string) => string;
    body: (fullName: string) => string;
};

const NEW_YEAR_2027: GreetingPush = {
    id: "yeni-yil-2027",
    day: "2027-01-01",
    hour: 10,
    title: (fullName) => `Hayırlı seneler${fullName ? `, Sayın ${fullName}` : ""}`,
    body: () => "2027'nin sağlık, huzur ve bereket getirmesini dileriz. Akkaş Group",
};

/** Akşamı mübarek gece olan günler; hepsi aynı metinle, sabah 10:00'da */
function holyNight(id: string, day: string, title: string): GreetingPush {
    return {
        id,
        day,
        hour: 10,
        title: () => title,
        body: (fullName) =>
            `${fullName ? `Sayın ${fullName}, bu` : "Bu"} mübarek gecenin size ve sevdiklerinize sağlık, huzur ve bereket getirmesini dileriz. Akkaş Group`,
    };
}

/** Bayramın birinci günü */
function bayram(id: string, day: string, title: string): GreetingPush {
    return {
        id,
        day,
        hour: 10,
        title: () => title,
        body: (fullName) =>
            `${fullName ? `Sayın ${fullName}, size` : "Size"} ve sevdiklerinize sağlık, huzur ve bereket dolu bir bayram dileriz. Akkaş Group`,
    };
}

/** Dini günler: Diyanet 2027 takvimi. Ekrandaki karşılıkları: frontend/lib/season.ts */
const GREETING_PUSHES: GreetingPush[] = [
    NEW_YEAR_2027,
    holyNight("mirac-2027-01", "2027-01-04", "Miraç Kandiliniz mübarek olsun"),
    holyNight("berat-2027", "2027-01-22", "Berat Kandiliniz mübarek olsun"),
    {
        id: "ramazan-2027",
        day: "2027-02-08",
        hour: 10,
        title: () => "Hayırlı Ramazanlar",
        body: (fullName) =>
            `${fullName ? `Sayın ${fullName}, Ramazan` : "Ramazan"} ayının size ve sevdiklerinize sağlık, huzur ve bereket getirmesini dileriz. Akkaş Group`,
    },
    holyNight("kadir-2027", "2027-03-05", "Kadir Geceniz mübarek olsun"),
    bayram("ramazan-bayrami-2027", "2027-03-09", "Ramazan Bayramınız mübarek olsun"),
    bayram("kurban-bayrami-2027", "2027-05-16", "Kurban Bayramınız mübarek olsun"),
    holyNight("mevlid-2027", "2027-08-13", "Mevlid Kandiliniz mübarek olsun"),
    holyNight("regaip-2027", "2027-12-02", "Regaip Kandiliniz mübarek olsun"),
    holyNight("mirac-2027-12", "2027-12-24", "Miraç Kandiliniz mübarek olsun"),
];

const BIRTHDAY_ID = "dogum-gunu";
const BIRTHDAY_HOUR = 10;

/** Doğum günü kutlaması; kayıt adı yılı taşır ki gelecek yıl yeniden gitsin */
function birthdayGreeting(day: string): GreetingPush {
    return {
        id: `${BIRTHDAY_ID}-${day.slice(0, 4)}`,
        day,
        hour: BIRTHDAY_HOUR,
        title: (fullName) => `İyi ki doğdunuz${fullName ? `, Sayın ${fullName}` : ""}`,
        body: () =>
            "Yeni yaşınızın size sağlık, huzur ve mutluluk getirmesini dileriz. Akkaş Group",
    };
}

/** Bildirim durumu sayfasındaki deneme listesi; günü kişiye göre değişende day null */
export function listGreetings(): { id: string; day: string | null; hour: number; title: string }[] {
    return [
        { id: BIRTHDAY_ID, day: null, hour: BIRTHDAY_HOUR, title: "İyi ki doğdunuz" },
        ...GREETING_PUSHES.map(({ id, day, hour, title }) => ({ id, day, hour, title: title("") })),
    ];
}

const CHECK_EVERY_MS = 60 * 1000;
/** Belirlenen saatten sonra en fazla bu kadar saat gönderilir (sunucu kapalıysa) */
const WINDOW_HOURS = 2;
/** Aynı anda en fazla bu kadar kişi */
const CONCURRENCY = 10;

type Person = { id: number; firstName: string; lastName: string };

function istanbulHour(date: Date): number {
    return Number(
        new Intl.DateTimeFormat("en-GB", {
            timeZone: "Europe/Istanbul",
            hour: "2-digit",
            hour12: false,
        }).format(date),
    );
}

/** İstanbul'da gün: YYYY-AA-GG */
function istanbulDay(date: Date): string {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(date);
}

function payloadOf(greeting: GreetingPush, person: Omit<Person, "id">) {
    const fullName = `${person.firstName} ${person.lastName}`.trim().replace(/\s+/g, " ");
    return {
        title: greeting.title(fullName),
        body: greeting.body(fullName),
        url: "/anasayfa",
        tag: `greeting-${greeting.id}`,
    };
}

/** Deneme: yalnız isteği yapan kişiye gerçek kutlamanın aynısı; kayıt tutulmaz. Kutlama yoksa null. */
export async function sendGreetingTest(userId: number, greetingId: string) {
    const greeting =
        greetingId === BIRTHDAY_ID
            ? birthdayGreeting(istanbulDay(new Date()))
            : GREETING_PUSHES.find((item) => item.id === greetingId);
    if (!greeting) return null;
    const person = await prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { firstName: true, lastName: true },
    });
    return sendPushToUser(userId, {
        ...payloadOf(greeting, person),
        tag: `push-test-${greeting.id}`,
    });
}

async function greet(
    greeting: GreetingPush,
    person: Person,
): Promise<"sent" | "failed" | "skipped"> {
    // Önce kayıt: (kişi, kutlama) tekil olduğu için ikinci bildirim atılamaz
    const created = await prisma.greetingPush.createMany({
        data: { userId: person.id, greetingId: greeting.id },
        skipDuplicates: true,
    });
    if (created.count === 0) return "skipped";

    const result = await sendPushToUser(person.id, payloadOf(greeting, person));
    await prisma.greetingPush.update({
        where: { userId_greetingId: { userId: person.id, greetingId: greeting.id } },
        data:
            result.delivered > 0
                ? { status: "SENT", devices: result.delivered }
                : { status: "FAILED", error: result.error ?? "Hiçbir cihaza ulaşmadı" },
    });
    return result.delivered > 0 ? "sent" : "failed";
}

/** Verilen anda gönderilecek kutlama varsa gönderir */
export async function sendDueGreetings(now = new Date()): Promise<{
    sent: number;
    failed: number;
    skipped: number;
}> {
    const counts = { sent: 0, failed: 0, skipped: 0 };
    const hour = istanbulHour(now);
    const today = istanbulDay(now);
    const birthday = birthdayGreeting(today);
    for (const greeting of [birthday, ...GREETING_PUSHES]) {
        if (greeting.day !== today) continue;
        if (hour < greeting.hour || hour >= greeting.hour + WINDOW_HOURS) continue;

        const candidates = await prisma.user.findMany({
            where: {
                isActive: true,
                pushSubscriptions: { some: {} },
                greetingPushes: { none: { greetingId: greeting.id } },
                ...(greeting === birthday
                    ? { profile: { is: { birthDate: { not: null } } } }
                    : {}),
            },
            select: {
                id: true,
                firstName: true,
                lastName: true,
                profile: { select: { birthDate: true } },
            },
            orderBy: { id: "asc" },
        });
        const people =
            greeting === birthday
                ? candidates.filter((person) =>
                      isBirthdayOn(person.profile?.birthDate, today),
                  )
                : candidates;

        for (let i = 0; i < people.length; i += CONCURRENCY) {
            const results = await Promise.allSettled(
                people.slice(i, i + CONCURRENCY).map((person) => greet(greeting, person)),
            );
            for (const result of results) {
                if (result.status === "fulfilled") counts[result.value] += 1;
                else {
                    counts.failed += 1;
                    console.error("[kutlama bildirimi] Gönderilemedi:", result.reason);
                }
            }
        }
    }
    return counts;
}

/** Sunucu açılışında çağrılır; her dakika başında gönderilecek kutlama var mı bakar */
export function startGreetingPushes(): void {
    if (process.env.GREETING_PUSH !== "on") {
        console.info("[kutlama bildirimi] Kapalı. Açmak için .env: GREETING_PUSH=on");
        return;
    }
    if (!pushConfigured()) {
        console.warn(
            "[kutlama bildirimi] VAPID anahtarları tanımlı değil; bildirim gönderilemez.",
        );
        return;
    }

    const next = GREETING_PUSHES.find((greeting) => greeting.day >= istanbulDay(new Date()));
    console.info(
        next
            ? `[kutlama bildirimi] Açık: sıradaki ${next.id}, ${next.day} ${next.hour}:00.`
            : "[kutlama bildirimi] Açık: sırada kutlama yok.",
    );

    let running = false;

    async function check(): Promise<void> {
        if (running) return;
        running = true;
        try {
            const counts = await sendDueGreetings();
            if (counts.sent + counts.failed > 0) {
                console.info(
                    `[kutlama bildirimi] ${counts.sent} kişiye gönderildi, ${counts.failed} kişiye ulaşmadı.`,
                );
            }
        } catch (error) {
            console.error("[kutlama bildirimi] Gönderilemedi:", error);
        } finally {
            running = false;
        }
    }

    // Kontroller tam dakikaya hizalanır: bildirim tam saatinde (birkaç saniye içinde) çıkar
    const firstDelay = CHECK_EVERY_MS - (Date.now() % CHECK_EVERY_MS) + 5_000;
    setTimeout(() => {
        void check();
        setInterval(() => void check(), CHECK_EVERY_MS).unref();
    }, firstDelay).unref();
}
