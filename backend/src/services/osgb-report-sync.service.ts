import { prisma } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";
import {
    OSGB_SOURCE,
    OsgbReportActivityRepository,
} from "../repositories/osgb-report-activity.repository.js";
import {
    fromDateOnly,
    todayInIstanbul,
    toDateOnly,
} from "../utils/istanbul-date.js";
import type {
    OsgbActivityType,
    OsgbContactDetails,
    OsgbNoteDetails,
    OsgbVisitDetails,
} from "../utils/osgb-report-html.js";
import {
    osgbApiClient,
    type OsgbActionReportItem,
    type OsgbApiClient,
} from "./osgb-api.client.js";

/**
 * OSGB aksiyon tipleri (16.12.2026'dan itibaren):
 *   9 durum değişti · 10/11/12 ziyaret eklendi/güncellendi/silindi ·
 *   13/14/15 not eklendi/güncellendi/silindi · 16/17/18 kişi eklendi/güncellendi/silindi
 * Not ve kişi işlemlerinin hepsi alınır. Ziyaretten yalnızca "tamamlandı"
 * bilgisi alınır (10 ve 11, aşağıdaki kurallarla). 9 ve 12 alınmaz.
 */
const NOTE_AND_CONTACT_TYPES: Record<number, OsgbActivityType> = {
    13: "NOTE_CREATED",
    14: "NOTE_UPDATED",
    15: "NOTE_DELETED",
    16: "CONTACT_CREATED",
    17: "CONTACT_UPDATED",
    18: "CONTACT_DELETED",
};
const VISIT_ADDED = 10;
const VISIT_UPDATED = 11;

/** Yalnızca OSGB modülünün kayıtları alınır (Teşvik kayıtları ayrı yoldan gelir). */
const OSGB_MODULE_ID = 8;
/** OSGB ziyaret türü (ZiyaretTuru) ve "sorunsuz tamamlandı" durumu (ZiyaretDurumu). */
const OSGB_VISIT_TYPE = 8;
const VISIT_STATUS_COMPLETED = 1;

/** OSGB ziyaret türleri (ZiyaretTuru). Rapora yalnızca 8 (OSGB) gelir. */
const VISIT_TYPES: Record<number, string> = {
    8: "OSGB",
};

/**
 * Ziyaret aksiyonu "OSGB ziyareti tamamlandı" sayılır mı?
 * Eklendi (10): tür OSGB ve durum Tamamlandı.
 * Güncellendi (11): tür OSGB ve durum bu güncellemeyle Tamamlandı'ya geçti.
 */
function isCompletedOsgbVisit(item: OsgbActionReportItem): boolean {
    const change = item.changeData;
    if (!change) return false;
    if (Number(change.ziyaretTuru) !== OSGB_VISIT_TYPE) return false;

    const status = Number(item.newStatusId ?? change.ziyaretDurumu);
    if (status !== VISIT_STATUS_COMPLETED) return false;

    if (Number(item.aksiyonType) === VISIT_UPDATED) {
        return Number(item.oldStatusId) !== VISIT_STATUS_COMPLETED;
    }

    return true;
}

function activityTypeOf(item: OsgbActionReportItem): OsgbActivityType | null {
    if (Number(item.aksiyonModuleId) !== OSGB_MODULE_ID) return null;

    const type = Number(item.aksiyonType);
    if (type === VISIT_ADDED || type === VISIT_UPDATED) {
        return isCompletedOsgbVisit(item) ? "VISIT_COMPLETED" : null;
    }

    return NOTE_AND_CONTACT_TYPES[type] ?? null;
}

/** Raporu açarken art arda gelen isteklerde OSGB'ye en fazla bu sıklıkla gidilir. */
const SYNC_INTERVAL_MS = 60_000;
/** Senkronizasyon bu süreyi geçerse rapor beklemeden açılır; iş arkada sürer. */
const SYNC_WAIT_LIMIT_MS = 10_000;
/** En fazla bu kadar gün geriye bakılır (ilk açılışta eski kayıtlar rapora dolmasın). */
const MAX_LOOKBACK_DAYS = 7;

const istanbulDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
});

function addDays(day: string, days: number): string {
    const date = toDateOnly(day);
    date.setUTCDate(date.getUTCDate() + days);
    return fromDateOnly(date);
}

function parseDate(value: unknown): Date | null {
    if (typeof value !== "string" || !value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

function text(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
}

function idText(value: unknown): string | null {
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    return text(value);
}

type ActivityRow = Prisma.ExternalReportActivityCreateManyInput;

/**
 * OSGB aksiyon raporundaki kaydı günlük rapor hareketine çevirir.
 * changeData eski kayıtlarda boş gelir; o zaman yalnızca firma ve tür yazılır.
 */
export function toActivityRow(
    item: OsgbActionReportItem,
    userId: number,
): ActivityRow | null {
    const activityType = activityTypeOf(item);
    const activityAt = parseDate(item.aksiyonTarihi);
    const aksiyonId = idText(item.aksiyonId);

    if (!activityType || !activityAt || !aksiyonId) return null;

    const change = item.changeData ?? {};
    const reportDay = istanbulDate.format(activityAt);
    const companyName =
        text(item.companyUnvan) ??
        text(change.companyUnvan) ??
        `Firma #${idText(item.companyId) ?? "?"}`;

    let sourceId = `aksiyon-${aksiyonId}`;
    let details: OsgbVisitDetails | OsgbNoteDetails | OsgbContactDetails;
    let note: string;

    if (activityType === "VISIT_COMPLETED") {
        const start = parseDate(change.ziyaretTarihi);
        const visitTypeId = Number(change.ziyaretTuru);
        // Raporda yalnızca tarih, açıklama ve tür gösterilir.
        const visit: OsgbVisitDetails = {
            description: text(change.description),
            visitDate: start ? istanbulDate.format(start) : null,
            visitType: Number.isFinite(visitTypeId)
                ? (VISIT_TYPES[visitTypeId] ?? String(visitTypeId))
                : null,
        };
        // Aynı ziyaret aynı gün yeniden tamamlanırsa raporda tek satır olur.
        const visitId = idText(change.ziyaretId) ?? idText(item.aksiyonPkId);
        if (visitId) sourceId = `ziyaret-${visitId}-${reportDay}`;
        details = visit;
        note = visit.description ?? "Ziyaret tamamlandı";
    } else if (activityType.startsWith("NOTE_")) {
        const noteText = text(change.note) ?? "";
        details = { text: noteText };
        note = noteText || "Not";
    } else {
        const contact: OsgbContactDetails = {
            fullName: text(change.yetkili) ?? "",
            title: text(change.aciklama),
            phone: text(change.tel1) ?? text(change.tel2),
            email: text(change.email) ?? text(change.email2),
        };
        details = contact;
        note = contact.fullName || "İletişim kişisi";
    }

    return {
        source: OSGB_SOURCE,
        sourceId,
        userId,
        companyName,
        note,
        activityType,
        details: details as Prisma.InputJsonValue,
        activityAt,
        sourceUpdatedAt: activityAt,
        reportDate: toDateOnly(reportDay),
    };
}

/**
 * Kullanıcının OSGB hareketlerini Kokpit'e çeker. Günlük rapor açılırken ve
 * gönderilirken çağrılır; hata fırlatmaz (OSGB'ye ulaşılamazsa rapor yine çalışır).
 */
export class OsgbReportSyncService {
    private readonly lastSyncAt = new Map<number, number>();

    constructor(
        private readonly client: OsgbApiClient = osgbApiClient,
        private readonly repository = new OsgbReportActivityRepository(),
    ) { }

    /** force: aralık sınırını yok sayar (rapor gönderilirken). */
    async syncSafely(userId: number, options: { force?: boolean } = {}) {
        if (!this.client.isConfigured) return;

        const last = this.lastSyncAt.get(userId) ?? 0;
        if (!options.force && Date.now() - last < SYNC_INTERVAL_MS) return;
        this.lastSyncAt.set(userId, Date.now());

        const work = this.sync(userId).catch((error: unknown) => {
            // Sonraki açılışta tekrar denensin.
            this.lastSyncAt.delete(userId);
            console.error("[osgb-sync] OSGB hareketleri alınamadı:", {
                userId,
                error: error instanceof Error ? error.message : error,
            });
        });

        let timer: NodeJS.Timeout | undefined;
        await Promise.race([
            work,
            new Promise<void>((resolve) => {
                timer = setTimeout(resolve, SYNC_WAIT_LIMIT_MS);
            }),
        ]);
        clearTimeout(timer);
    }

    private async sync(userId: number): Promise<void> {
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { osgbUsername: true },
        });
        const userKod = user?.osgbUsername?.trim();
        if (!userKod) return;

        const today = todayInIstanbul();
        const lastSent = await prisma.dailyReport.findFirst({
            where: { userId, status: "SUBMITTED" },
            orderBy: { reportDate: "desc" },
            select: { reportDate: true },
        });

        // Son gönderilen raporun gününden bugüne; en fazla 7 gün, rapor yoksa yalnız bugün.
        const oldest = addDays(today, -MAX_LOOKBACK_DAYS);
        const lastDay = lastSent ? fromDateOnly(lastSent.reportDate) : today;
        const fromDay = lastDay > oldest ? lastDay : oldest;

        // OSGB tarihe UTC gününe göre süzüyor: Türkiye'de gece 00-03 arası
        // kayıtlar bir önceki UTC gününe düşer. Bir gün geniş istenip burada süzülür.
        const items = await this.client.getActionReport({
            startDate: addDays(fromDay, -1),
            endDate: today,
            userKod,
        });

        const rows = items
            .map((item) => toActivityRow(item, userId))
            .filter((row): row is ActivityRow => {
                if (!row) return false;
                const day = fromDateOnly(row.reportDate as Date);
                return day >= fromDay && day <= today;
            });

        await this.repository.insertMany(rows);
    }
}

export const osgbReportSyncService = new OsgbReportSyncService();
