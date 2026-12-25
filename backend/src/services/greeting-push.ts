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
 * Ayar: GREETING_PUSH=on / off. Canlıda varsayılan açık (compose.prod.yml);
 * tanımlı olmayan ortamda (dev, yerel) kapalıdır, oradan kimseye bildirim gitmez.
 */
import { prisma } from "../config/env.js";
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

const MIRAC_2027: GreetingPush = {
    id: "mirac-2027-01",
    day: "2027-01-04",
    hour: 10,
    title: () => "Miraç Kandiliniz mübarek olsun",
    body: (fullName) =>
        `${fullName ? `Sayın ${fullName}, bu` : "Bu"} mübarek gecenin size ve sevdiklerinize sağlık, huzur ve bereket getirmesini dileriz. Akkaş Group`,
};

const GREETING_PUSHES: GreetingPush[] = [NEW_YEAR_2027, MIRAC_2027];

/** Bildirim durumu sayfasındaki deneme düğmeleri */
const TESTS = { greeting: NEW_YEAR_2027, "greeting-mirac": MIRAC_2027 };
export type GreetingTest = keyof typeof TESTS;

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

/** Deneme: yalnız isteği yapan kişiye gerçek kutlamanın aynısı; kayıt tutulmaz */
export async function sendGreetingTest(userId: number, test: GreetingTest) {
    const person = await prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { firstName: true, lastName: true },
    });
    return sendPushToUser(userId, {
        ...payloadOf(TESTS[test], person),
        tag: `push-test-${test}`,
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
    for (const greeting of GREETING_PUSHES) {
        if (greeting.day !== today) continue;
        if (hour < greeting.hour || hour >= greeting.hour + WINDOW_HOURS) continue;

        const people = await prisma.user.findMany({
            where: {
                isActive: true,
                pushSubscriptions: { some: {} },
                greetingPushes: { none: { greetingId: greeting.id } },
            },
            select: { id: true, firstName: true, lastName: true },
            orderBy: { id: "asc" },
        });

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
