/**
 * Gelen aramalar akşam raporu.
 *
 * Her akşam belirlenen saatte (İstanbul, varsayılan 19:00) günün gelen
 * aramaları Excel yapılır; Koqpit'te saklanır (Gelen Aramalar > Akşam
 * raporları), aynı dosya e-postayla gider ve alıcının bildirimi açık
 * cihazlarına bildirim düşer.
 *
 * - Rapor saatinden sonra kaydedilen aramalar ertesi raporda yer alır.
 * - Hafta sonu ve tatilde yalnız arama varsa gider; iş günü arama yoksa
 *   "arama yok" bilgisi gider.
 * - Gün başına tek rapor (reportDate tekil). Sunucu o saatte kapalıysa aynı
 *   gün açılınca gönderir. E-posta gitmezse 5 dakikada bir, en fazla 5 kez denenir.
 *
 * Ayarlar (.env):
 * - SWITCHBOARD_REPORT=on             → açar (varsayılan kapalı)
 * - SWITCHBOARD_REPORT_TIME=19:00     → saat (İstanbul)
 * - SWITCHBOARD_REPORT_EMAILS=a@x,b@x → alıcılar; boşsa Erkan Akkaş'ın
 *                                       Kişiler'deki adresi
 * - SWITCHBOARD_REPORT_CC=c@x,d@x     → bilgi (CC) alıcıları; boş olabilir
 */
import { prisma } from "../config/env.js";
import { LEAVE_HOLIDAYS } from "../constants/leave-holidays.js";
import { fromDateOnly, istanbulDayStart, todayInIstanbul, toDateOnly } from "../utils/istanbul-date.js";
import { appUrl, sendMail } from "../utils/mailer.js";
import { buildSwitchboardExcel } from "../utils/switchboard-excel.js";
import { titleCaseName } from "../utils/title-case.js";
import { sendPushToUser } from "./push.service.js";

const CHECK_EVERY_MS = 60 * 1000;
const RETRY_AFTER_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;
/** Koqpit'te listelenen son rapor sayısı */
const LIST_LIMIT = 90;
const DEFAULT_RECIPIENT_NAME = "erkan akkaş";
const REPORTS_PATH = "/iletisim-merkezi?sekme=raporlar";

type Recipients = { emails: string[]; userIds: number[]; names: string[] };

/** "19:00" → gün içindeki dakika (geçersizse 19:00) */
function reportMinute(): number {
    const match = /^(\d{1,2}):(\d{2})$/.exec(process.env.SWITCHBOARD_REPORT_TIME?.trim() ?? "");
    const hour = Number(match?.[1]);
    const minute = Number(match?.[2]);
    return match && hour <= 23 && minute <= 59 ? hour * 60 + minute : 19 * 60;
}

function isDue(now: Date): boolean {
    const dayStart = istanbulDayStart(todayInIstanbul());
    return now.getTime() - dayStart.getTime() >= reportMinute() * 60 * 1000;
}

function isDayOff(day: string): boolean {
    const weekday = toDateOnly(day).getUTCDay();
    if (weekday === 0 || weekday === 6) return true;
    const holiday = LEAVE_HOLIDAYS.get(day);
    return !!holiday && !holiday.half;
}

/** "2026-12-22" → "22 Aralık 2026 Salı" */
function longDate(day: string): string {
    return new Intl.DateTimeFormat("tr-TR", {
        timeZone: "UTC",
        day: "numeric",
        month: "long",
        year: "numeric",
        weekday: "long",
    }).format(toDateOnly(day));
}

function fullName(user: { firstName: string; lastName: string }): string {
    return `${user.firstName} ${user.lastName}`.trim().replace(/\s+/g, " ");
}

/** Hitap: "Erkan Bey", "Nazlı Hanım". Cinsiyet kişi kartında yoksa ad soyad. */
function addressName(user: {
    firstName: string;
    lastName: string;
    profile: { gender: "FEMALE" | "MALE" | null } | null;
}): string {
    const isDefault = fullName(user).toLocaleLowerCase("tr-TR") === DEFAULT_RECIPIENT_NAME;
    const gender = user.profile?.gender ?? (isDefault ? "MALE" : null);
    if (!gender) return titleCaseName(fullName(user));
    return `${titleCaseName(user.firstName.trim())} ${gender === "MALE" ? "Bey" : "Hanım"}`;
}

function escapeHtml(value: string): string {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** ".env"deki virgüllü adres listesi */
function emailList(value: string | undefined): string[] {
    return (value ?? "")
        .split(",")
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean);
}

async function findRecipients(): Promise<Recipients> {
    const configured = emailList(process.env.SWITCHBOARD_REPORT_EMAILS);
    const users = await prisma.user.findMany({
        where: { isActive: true },
        select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            profile: { select: { gender: true } },
        },
    });

    if (configured.length > 0) {
        const known = users.filter((user) => configured.includes(user.email.toLowerCase()));
        return {
            emails: configured,
            userIds: known.map((user) => user.id),
            // Kişiler'de olmayan adres varsa isimle hitap edilmez
            names: known.length === configured.length ? known.map(addressName) : [],
        };
    }

    const matched = users.filter(
        (user) =>
            fullName(user).toLocaleLowerCase("tr-TR") === DEFAULT_RECIPIENT_NAME,
    );
    return {
        emails: matched.map((user) => user.email),
        userIds: matched.map((user) => user.id),
        names: matched.map(addressName),
    };
}

/** Günün raporunu hazırlar. Zaten varsa ya da gerek yoksa null. */
async function createReport(day: string, now: Date, recipientIds: number[]) {
    const previous = await prisma.switchboardDailyReport.findFirst({
        where: { reportDate: { lt: toDateOnly(day) } },
        orderBy: { reportDate: "desc" },
        select: { cutoffAt: true },
    });
    // Kayıt anına göre: önceki rapordan sonra girilenler. İlk raporda yalnız bugün.
    const calls = await prisma.switchboardCall.findMany({
        where: { createdAt: { gt: previous?.cutoffAt ?? istanbulDayStart(day), lte: now } },
        include: { employee: { select: { firstName: true, lastName: true } } },
        orderBy: { calledAt: "asc" },
    });
    if (calls.length === 0 && isDayOff(day)) return null;

    const file = await buildSwitchboardExcel(calls, `Gelen aramalar · ${longDate(day)}`);
    try {
        return await prisma.switchboardDailyReport.create({
            data: {
                reportDate: toDateOnly(day),
                cutoffAt: now,
                callCount: calls.length,
                callbackCount: calls.filter((call) => call.outcome === "CALLBACK" && !call.callbackAt).length,
                fileName: `Gelen aramalar ${day}.xlsx`,
                file: new Uint8Array(file),
                recipientIds,
            },
        });
    } catch (error) {
        // Aynı anda başka bir sunucu oluşturdu
        if ((error as { code?: string }).code === "P2002") return null;
        throw error;
    }
}

function mailContent(day: string, callCount: number, callbackCount: number, names: string[]) {
    const date = longDate(day);
    const greeting = names.length > 0 ? `Merhaba ${names.join(", ")},` : "Merhaba,";
    const intro =
        callCount === 0
            ? `${date} tarihinde santralde kayda alınan gelen arama bulunmamaktadır.`
            : `${date} tarihli gelen arama raporu ekte bilgilerinize sunulmuştur.`;
    const totals: [string, number][] =
        callCount === 0
            ? []
            : [
                ["Toplam gelen arama", callCount],
                ["Sonuçlanan", callCount - callbackCount],
                ["Geri dönüş bekleyen", callbackCount],
            ];
    const detail =
        callCount === 0
            ? ""
            : "Arayan, görüşen kişi ve görüşme notlarını içeren ayrıntılı liste ekteki Excel dosyasında yer almaktadır.";
    const footer = "Bu rapor Koqpit tarafından otomatik olarak gönderilmiştir.";
    const url = appUrl(REPORTS_PATH);
    const cell = "padding:10px 14px;border:1px solid #d3dee2;font-size:14px";
    const rows = totals
        .map(
            ([label, value]) =>
                `<tr><td style="${cell};color:#374151">${label}</td><td align="right" style="${cell};width:90px;font-weight:600">${value}</td></tr>`,
        )
        .join("");
    return {
        subject: `Günlük Gelen Arama Raporu - ${date}`,
        text: [
            greeting,
            intro,
            totals.map(([label, value]) => `${label}: ${value}`).join("\n"),
            detail,
            "Saygılarımızla,\nAkkaş Group",
            `${footer}\nRaporu görüntüle: ${url}`,
        ]
            .filter(Boolean)
            .join("\n\n"),
        html: `<!doctype html><html lang="tr"><body style="margin:0;padding:24px;background:#f1f5f6;font-family:Segoe UI,Arial,sans-serif;color:#1f2937">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid #d3dee2">
<tr><td style="background:#0b3f4c;color:#ffffff;padding:18px 28px"><div style="font-size:18px;font-weight:600">Günlük Gelen Arama Raporu</div><div style="font-size:13px;color:#c9dadf;padding-top:4px">${date}</div></td></tr>
<tr><td style="padding:28px;font-size:14px;line-height:22px">
<p style="margin:0 0 14px">${escapeHtml(greeting)}</p>
<p style="margin:0 0 18px">${intro}</p>
${rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 18px">${rows}</table>` : ""}
${detail ? `<p style="margin:0 0 18px">${detail}</p>` : ""}
<p style="margin:0 0 22px"><a href="${url}" style="color:#0b3f4c;font-weight:600">Raporu Koqpit'te görüntüle</a></p>
<p style="margin:0">Saygılarımızla,<br><b>Akkaş Group</b></p>
</td></tr>
<tr><td style="border-top:1px solid #d3dee2;padding:14px 28px;font-size:12px;color:#5b6b70">${footer}</td></tr>
</table></td></tr></table></body></html>`,
    };
}

/** Bekleyen e-postayı gönderir. Deneme önce kaydedilir: eş zamanlı ikinci gönderim olmaz. */
async function deliverMail(day: string, recipients: Recipients): Promise<void> {
    const now = new Date();
    const claimed = await prisma.switchboardDailyReport.updateMany({
        where: {
            reportDate: toDateOnly(day),
            mailStatus: { in: ["PENDING", "FAILED"] },
            mailAttempts: { lt: MAX_ATTEMPTS },
            OR: [{ mailTriedAt: null }, { mailTriedAt: { lt: new Date(now.getTime() - RETRY_AFTER_MS) } }],
        },
        data: { mailTriedAt: now, mailAttempts: { increment: 1 } },
    });
    if (claimed.count === 0) return;

    const report = await prisma.switchboardDailyReport.findUniqueOrThrow({ where: { reportDate: toDateOnly(day) } });
    if (recipients.emails.length === 0) {
        console.error("[gelen aramalar] Akşam raporu için alıcı bulunamadı (SWITCHBOARD_REPORT_EMAILS).");
    }
    const result = await sendMail({
        to: recipients.emails,
        cc: emailList(process.env.SWITCHBOARD_REPORT_CC),
        ...mailContent(day, report.callCount, report.callbackCount, recipients.names),
        attachments: [
            {
                filename: report.fileName,
                content: Buffer.from(report.file),
                contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            },
        ],
    });
    await prisma.switchboardDailyReport.update({
        where: { id: report.id },
        data: {
            mailStatus: result === "sent" ? "SENT" : result === "off" ? "OFF" : "FAILED",
            mailTo: recipients.emails.join(", ") || null,
            mailedAt: result === "sent" ? new Date() : null,
        },
    });
}

/** Saat geldiyse günün raporunu hazırlar ve gönderir; yarım kalan e-postayı yeniden dener */
export async function runSwitchboardDailyReport(now = new Date()): Promise<void> {
    if (!isDue(now)) return;
    const day = todayInIstanbul();

    const existing = await prisma.switchboardDailyReport.findUnique({
        where: { reportDate: toDateOnly(day) },
        select: { mailStatus: true, mailAttempts: true },
    });
    if (existing && (!["PENDING", "FAILED"].includes(existing.mailStatus) || existing.mailAttempts >= MAX_ATTEMPTS)) {
        return;
    }

    const recipients = await findRecipients();
    if (!existing) {
        const report = await createReport(day, now, recipients.userIds);
        if (!report) return;
        console.info(`[gelen aramalar] Akşam raporu hazır: ${report.callCount} arama.`);
        await Promise.all(
            recipients.userIds.map((userId) =>
                sendPushToUser(userId, {
                    title: "Gelen aramalar raporu hazır",
                    body: report.callCount > 0 ? `Bugün ${report.callCount} arama kaydedildi.` : "Bugün kaydedilmiş arama yok.",
                    url: REPORTS_PATH,
                    tag: `calls-report-${day}`,
                }).catch((error) => console.error("[gelen aramalar] Bildirim gönderilemedi:", error)),
            ),
        );
    }
    await deliverMail(day, recipients);
}

export function startSwitchboardDailyReport(): void {
    if (process.env.SWITCHBOARD_REPORT !== "on") {
        console.info("[gelen aramalar] Akşam raporu kapalı. Açmak için .env: SWITCHBOARD_REPORT=on");
        return;
    }

    let running = false;
    async function check(): Promise<void> {
        if (running) return;
        running = true;
        try {
            await runSwitchboardDailyReport();
        } catch (error) {
            console.error("[gelen aramalar] Akşam raporu gönderilemedi:", error);
        } finally {
            running = false;
        }
    }

    // Kontroller tam dakikaya hizalanır
    const firstDelay = CHECK_EVERY_MS - (Date.now() % CHECK_EVERY_MS) + 1_000;
    setTimeout(() => {
        void check();
        setInterval(() => void check(), CHECK_EVERY_MS).unref();
    }, firstDelay).unref();
}

/* ---------- Koqpit: Akşam raporları sekmesi ve zil ---------- */

function unseenBy(userId: number) {
    return { recipientIds: { has: userId }, NOT: { seenByIds: { has: userId } } };
}

/** Kişi Akşam raporları sekmesini açtı: bildirimi zilden kalkar */
export async function markDailyReportsSeen(userId: number): Promise<number> {
    const { count } = await prisma.switchboardDailyReport.updateMany({
        where: unseenBy(userId),
        data: { seenByIds: { push: userId } },
    });
    return count;
}

/** userId verilirse yalnız kişiye bildirilen ve henüz görmediği raporlar (zil) */
export async function listDailyReports(unseenByUserId?: number) {
    const rows = await prisma.switchboardDailyReport.findMany({
        where: unseenByUserId === undefined ? {} : unseenBy(unseenByUserId),
        orderBy: { reportDate: "desc" },
        take: LIST_LIMIT,
        omit: { file: true },
    });
    return rows.map((row) => ({
        id: row.id,
        date: fromDateOnly(row.reportDate),
        callCount: row.callCount,
        callbackCount: row.callbackCount,
        fileName: row.fileName,
        mailStatus: row.mailStatus,
        mailedAt: row.mailedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
    }));
}

export function getDailyReportFile(id: number) {
    return prisma.switchboardDailyReport.findUnique({
        where: { id },
        select: { fileName: true, file: true },
    });
}
