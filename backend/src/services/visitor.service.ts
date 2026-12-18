import { AppError } from "../errors/app-error.js";
import type { Prisma } from "../generated/prisma/client.js";
import type {
    VisitBookingRow,
    VisitorRepository,
    VisitWithRelations,
} from "../repositories/visitor.repository.js";
import type {
    CheckInVisitInput,
    CreateMyVisitInput,
    CreateVisitInput,
    RoomBooking,
    SaveLocationInput,
    SavePurposeInput,
    SaveRoomInput,
    UpdateVisitInput,
    VisitHost,
    VisitItem,
    VisitOptions,
    VisitSettings,
} from "../types/visitor.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
    formatIstanbulDateTime,
    istanbulDayStart,
    isValidDateString,
    todayInIstanbul,
} from "../utils/istanbul-date.js";
import { isUniqueConstraintError } from "../utils/prisma-errors.js";
import { titleCaseName } from "../utils/title-case.js";
import { auditLogService } from "./audit-log.service.js";
import { sendPushToUser } from "./push.service.js";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Bir toplantı en fazla bu kadar sürebilir */
const MAX_DURATION_MS = 12 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
/** Bitiş saati girilmemiş ziyaretin salonu tuttuğu varsayılan süre */
const DEFAULT_DURATION_MS = 60 * MINUTE_MS;

const istanbulTime = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    hour: "2-digit",
    minute: "2-digit",
});

/**
 * Ziyaretin salonu tuttuğu aralık: giriş yaptıysa girişten, yoksa beklenen
 * zamandan başlar. Çıkış yaptıysa çıkışta, yoksa planlanan bitişte biter;
 * bitiş girilmemişse varsayılan süre kullanılır.
 */
function bookingSpan(row: VisitBookingRow): { start: Date; end: Date; assumedEnd: boolean } | null {
    const start = row.checkedInAt ?? row.expectedAt;
    if (!start) return null;
    const planned = row.status === "CHECKED_OUT" && row.checkedOutAt ? row.checkedOutAt : row.expectedEndAt;
    const end = planned ?? new Date(start.getTime() + DEFAULT_DURATION_MS);
    // Planlanan bitişten sonra gelen ziyaretçi en az birkaç dakika salonu tutar
    return {
        start,
        end: end > start ? end : new Date(start.getTime() + 15 * MINUTE_MS),
        assumedEnd: !planned,
    };
}
/** Geçmiş aramasında en fazla bu kadar günlük aralık */
const MAX_HISTORY_DAYS = 366;

function unprocessable(message: string, code: string, field?: string): AppError {
    return new AppError(message, {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code,
        ...(field ? { errors: [{ field, message }] } : {}),
    });
}

function notFound(message = "Ziyaret kaydı bulunamadı."): AppError {
    return new AppError(message, {
        statusCode: HTTP_STATUS.NOT_FOUND,
        code: "VISIT_NOT_FOUND",
    });
}

function conflict(message: string, code: string): AppError {
    return new AppError(message, { statusCode: HTTP_STATUS.CONFLICT, code });
}

/** Kayıt bu arada başka biri tarafından değiştirildiyse verilen mesaj */
function stateChanged(visit: VisitWithRelations): AppError {
    const messages = {
        EXPECTED: "Kayıt güncellenemedi, listeyi yenileyip tekrar deneyin.",
        CHECKED_IN: "Bu ziyaretçinin girişi zaten yapılmış.",
        CHECKED_OUT: "Bu ziyaretçinin çıkışı zaten yapılmış.",
        CANCELLED: "Bu ön kayıt iptal edilmiş.",
    } as const;
    return conflict(messages[visit.status], "VISIT_STATE_CHANGED");
}

function text(value: string | null | undefined): string | null {
    const trimmed = value?.trim();
    return trimmed ? trimmed : null;
}

/** Boşları atar, aynı adı iki kez yazılmışsa tek bırakır */
function cleanCompanions(values: string[] | null | undefined): string[] {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const value of values ?? []) {
        const name = titleCaseName(value);
        const key = name.toLocaleLowerCase("tr-TR");
        if (!name || seen.has(key)) continue;
        seen.add(key);
        result.push(name);
    }
    return result;
}

/**
 * Girişten sonraki ilk otomatik çıkış anı. "18:00" ayarında 17:30'da gelen
 * aynı gün 18:00'de, 19:00'da gelen ertesi gün 18:00'de çıkış yapmış sayılır.
 * Saat geçersizse null.
 */
function firstAutoCheckoutAfter(checkedInAt: Date, time: string): Date | null {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(checkedInAt);
    const sameDay = new Date(`${day}T${time}:00+03:00`);
    return checkedInAt < sameDay ? sameDay : new Date(sameDay.getTime() + DAY_MS);
}

/** Bugünün İstanbul'a göre başlangıcı ve bitişi */
function todayRange(): { start: Date; end: Date } {
    const start = istanbulDayStart(todayInIstanbul());
    return { start, end: new Date(start.getTime() + DAY_MS) };
}

function parseDateTime(value: string, field: string): Date {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) {
        throw unprocessable("Geçerli bir tarih ve saat girin.", "INVALID_DATE", field);
    }
    return date;
}

function teamOf(person: { teamMemberships: { team: { name: string } }[] }): string | null {
    return person.teamMemberships[0]?.team.name ?? null;
}

export class VisitorService {
    constructor(private readonly repository: VisitorRepository) { }

    /* ---------- Seçenekler ---------- */

    async options(): Promise<VisitOptions> {
        const [locations, purposes] = await this.repository.listActiveOptions();
        return { locations, purposes };
    }

    async hosts(): Promise<VisitHost[]> {
        const users = await this.repository.listHosts();
        return users.map((user) => ({
            id: user.id,
            firstName: user.firstName,
            lastName: user.lastName,
            team: teamOf(user),
        }));
    }

    /* ---------- Resepsiyon ---------- */

    /**
     * Seçilen günün listesi (verilmezse bugün): o gün beklenenler ve o gün
     * çıkış yapanlar. Binada olanlar (CHECKED_IN) seçilen günden bağımsız,
     * her zaman güncel durumdur.
     */
    async today(locationId?: number, date?: string): Promise<{
        visits: VisitItem[];
        occupiedRooms: { roomId: number; visitId: number; visitorName: string; since: string | null }[];
    }> {
        const day = date ?? todayInIstanbul();
        if (!isValidDateString(day)) {
            throw unprocessable("Geçerli bir gün seçin.", "INVALID_DATE", "date");
        }
        const dayStart = istanbulDayStart(day);
        const dayEnd = new Date(dayStart.getTime() + DAY_MS);

        const [visits, occupied] = await Promise.all([
            this.repository.listToday(dayStart, dayEnd, locationId),
            this.repository.listOccupiedRooms(),
        ]);

        // Çıkışı unutulmuş kayıtlar her zaman bugüne göre işaretlenir
        const { start } = todayRange();
        return {
            visits: visits.map((visit) => this.serialize(visit, start)),
            occupiedRooms: occupied
                .filter((item): item is typeof item & { roomId: number } => item.roomId !== null)
                .map((item) => ({
                    roomId: item.roomId,
                    visitId: item.id,
                    visitorName: item.visitorName,
                    since: item.checkedInAt?.toISOString() ?? null,
                })),
        };
    }

    async history(filter: { from?: string; to?: string; q?: string }): Promise<VisitItem[]> {
        const today = todayInIstanbul();
        const fromDay = filter.from ?? today;
        const toDay = filter.to ?? today;

        if (!isValidDateString(fromDay) || !isValidDateString(toDay)) {
            throw unprocessable("Geçerli bir tarih aralığı seçin.", "INVALID_RANGE");
        }

        const from = istanbulDayStart(fromDay);
        const to = new Date(istanbulDayStart(toDay).getTime() + DAY_MS);

        if (to <= from) {
            throw unprocessable("Bitiş tarihi başlangıçtan önce olamaz.", "INVALID_RANGE");
        }
        if (to.getTime() - from.getTime() > MAX_HISTORY_DAYS * DAY_MS) {
            throw unprocessable("En fazla bir yıllık aralık seçilebilir.", "INVALID_RANGE");
        }

        const { start } = todayRange();
        const list = await this.repository.listHistory({ from, to, q: filter.q });
        return list.map((visit) => this.serialize(visit, start));
    }

    /**
 * Seçilen günün toplantı yeri dolulukları (ziyaret formunda dolu salonları
 * göstermek için). Ziyaretçi adı yalnızca resepsiyona gider.
 */
    async roomBookings(date: string, locationId: number | undefined, withNames: boolean): Promise<RoomBooking[]> {
        if (!isValidDateString(date)) {
            throw unprocessable("Geçerli bir gün seçin.", "INVALID_DATE", "date");
        }
        const from = istanbulDayStart(date);
        const to = new Date(from.getTime() + DAY_MS);
        const rows = await this.repository.listRoomBookings({ from, to, locationId });

        const result: RoomBooking[] = [];
        for (const row of rows) {
            const span = bookingSpan(row);
            if (row.roomId === null || !span || span.end <= from || span.start >= to) continue;
            result.push({
                roomId: row.roomId,
                visitId: row.id,
                start: span.start.toISOString(),
                end: span.end.toISOString(),
                assumedEnd: span.assumedEnd,
                visitorName: withNames ? row.visitorName : null,
            });
        }
        return result;
    }

    async create(actorId: number, input: CreateVisitInput): Promise<VisitItem> {
        const hostId = Number(input.hostId);
        await this.assertHost(hostId);
        const refs = await this.assertRefs({
            purposeId: Number(input.purposeId),
            locationId: Number(input.locationId),
            roomId: input.roomId == null ? null : Number(input.roomId),
        });

        const now = new Date();
        let expectedAt: Date | null = null;

        if (!input.checkInNow) {
            expectedAt = parseDateTime(input.expectedAt ?? "", "expectedAt");
            this.assertNotPastDay(expectedAt);
        } else if (input.expectedAt) {
            // Şimdi girişte formda seçilen toplantı başlangıcı (giriş saati yine şu an)
            expectedAt = parseDateTime(input.expectedAt, "expectedAt");
        }

        const expectedEndAt = this.resolveEnd(expectedAt ?? now, input.expectedEndAt);
        const companions = cleanCompanions(input.companions);

        const start = expectedAt ?? now;
        const data = {
            visitorName: titleCaseName(input.visitorName),
            company: text(input.company),
            phone: text(input.phone),
            companions,
            guestCount: 1 + companions.length,
            hostId,
            ...refs,
            status: input.checkInNow ? "CHECKED_IN" : "EXPECTED",
            expectedAt,
            expectedEndAt,
            checkedInAt: input.checkInNow ? now : null,
            badgeNo: text(input.badgeNo),
            note: text(input.note),
            noticeShown: input.noticeShown ?? false,
            createdById: actorId,
            checkedInById: input.checkInNow ? actorId : null,
        } as const;

        // Toplantı yeri seçildiyse o saat aralığında boş olmalı
        const roomId = refs.roomId;
        const created =
            roomId === null
                ? await this.repository.create(data)
                : await this.repository.withRoomLock(roomId, async (tx) => {
                    await this.assertRoomFree(tx, roomId, start, expectedEndAt);
                    return this.repository.create(data, tx);
                });

        await auditLogService.create({
            userId: actorId,
            action: "CREATE",
            module: "VISITOR",
            entityId: created.id,
            details: input.checkInNow
                ? `Giriş: ${created.visitorName}`
                : `Ön kayıt: ${created.visitorName}, ${formatIstanbulDateTime(expectedAt!)}`,
        });

        if (input.checkInNow) this.notifyArrival(created, actorId);
        return this.serialize(created, todayRange().start);
    }

    async update(actorId: number, id: number, input: UpdateVisitInput): Promise<VisitItem> {
        const existing = await this.repository.findById(id);
        if (!existing) throw notFound();

        if (existing.status === "CHECKED_OUT" || existing.status === "CANCELLED") {
            throw unprocessable(
                "Kapanmış ziyaret kaydı düzenlenemez.",
                "VISIT_CLOSED",
            );
        }

        const data: Prisma.VisitUncheckedUpdateInput = {};

        if (input.visitorName !== undefined) data.visitorName = titleCaseName(input.visitorName);
        if (input.company !== undefined) data.company = text(input.company);
        if (input.phone !== undefined) data.phone = text(input.phone);
        if (input.companions !== undefined) {
            const companions = cleanCompanions(input.companions);
            data.companions = companions;
            data.guestCount = 1 + companions.length;
        }
        if (input.badgeNo !== undefined) data.badgeNo = text(input.badgeNo);
        if (input.note !== undefined) data.note = text(input.note);
        if (input.noticeShown !== undefined) data.noticeShown = input.noticeShown;

        if (input.hostId !== undefined && Number(input.hostId) !== existing.hostId) {
            await this.assertHost(Number(input.hostId));
            data.hostId = Number(input.hostId);
            // Yeni kişiye gelişi bildirmek için rozet yeniden yanar
            data.hostSeenAt = null;
        }

        if (
            input.purposeId !== undefined ||
            input.locationId !== undefined ||
            input.roomId !== undefined
        ) {
            const refs = await this.assertRefs(
                {
                    purposeId: Number(input.purposeId ?? existing.purposeId),
                    locationId: Number(input.locationId ?? existing.locationId),
                    roomId:
                        input.roomId !== undefined
                            ? input.roomId === null
                                ? null
                                : Number(input.roomId)
                            : // Lokasyon değiştiyse eski oda düşer
                            input.locationId !== undefined &&
                                Number(input.locationId) !== existing.locationId
                                ? null
                                : existing.roomId,
                },
                // Pasife alınmış eski seçimler kayıtta kalabilir
                {
                    purposeId: existing.purposeId,
                    locationId: existing.locationId,
                    roomId: existing.roomId,
                },
            );
            Object.assign(data, refs);
        }

        if (input.expectedAt !== undefined) {
            if (existing.status !== "EXPECTED") {
                throw unprocessable(
                    "Giriş yapmış ziyaretin beklenen zamanı değiştirilemez.",
                    "VISIT_NOT_EXPECTED",
                    "expectedAt",
                );
            }
            if (input.expectedAt === null) {
                throw unprocessable(
                    "Ön kayıt için beklenen geliş zamanını girin.",
                    "EXPECTED_AT_REQUIRED",
                    "expectedAt",
                );
            }
            const expectedAt = parseDateTime(input.expectedAt, "expectedAt");
            this.assertNotPastDay(expectedAt);
            data.expectedAt = expectedAt;
        }

        // Başlangıç: içerideyse giriş saati, değilse (yeni ya da eski) beklenen zaman
        const newExpectedAt = data.expectedAt instanceof Date ? data.expectedAt : null;
        const start =
            existing.status === "CHECKED_IN"
                ? existing.checkedInAt
                : (newExpectedAt ?? existing.expectedAt);

        let expectedEndAt = existing.expectedEndAt;
        if (input.expectedEndAt !== undefined) {
            expectedEndAt = start
                ? this.resolveEnd(start, input.expectedEndAt)
                : input.expectedEndAt === null
                    ? null
                    : parseDateTime(input.expectedEndAt, "expectedEndAt");
            data.expectedEndAt = expectedEndAt;
        }

        // Salon, başlangıç ya da bitiş değiştiyse yeni aralıkta salon boş olmalı
        const roomId = data.roomId !== undefined ? (data.roomId as number | null) : existing.roomId;
        const timeOrRoomChanged =
            roomId !== existing.roomId || newExpectedAt !== null || input.expectedEndAt !== undefined;

        const updated =
            roomId !== null && start && timeOrRoomChanged
                ? await this.repository.withRoomLock(roomId, async (tx) => {
                    await this.assertRoomFree(tx, roomId, start, expectedEndAt, id);
                    return this.repository.update(id, data, tx);
                })
                : await this.repository.update(id, data);

        await auditLogService.create({
            userId: actorId,
            action: "UPDATE",
            module: "VISITOR",
            entityId: id,
            details: `Düzenlendi: ${updated.visitorName}`,
        });

        // İçerideki ziyaretçinin ziyaret ettiği kişi değiştiyse yeni kişiye bildirim
        if (updated.status === "CHECKED_IN" && data.hostId !== undefined) {
            this.notifyArrival(updated, actorId);
        }
        return this.serialize(updated, todayRange().start);
    }

    async checkIn(actorId: number, id: number, input: CheckInVisitInput): Promise<VisitItem> {
        const existing = await this.repository.findById(id);
        if (!existing) throw notFound();
        if (existing.status !== "EXPECTED") throw stateChanged(existing);
        // Eski ön kayıtlarda telefon olmayabilir: girişten önce kayda eklenmeli
        if (!existing.phone?.trim()) {
            throw unprocessable(
                "Telefon numarası olmadan giriş yapılamaz. Kaydı düzenleyip ziyaretçinin telefonunu ekleyin.",
                "PHONE_REQUIRED",
            );
        }

        let roomId = existing.roomId;
        if (input.roomId !== undefined) {
            const refs = await this.assertRefs(
                {
                    purposeId: existing.purposeId,
                    locationId: existing.locationId,
                    roomId: input.roomId === null ? null : Number(input.roomId),
                },
                {
                    purposeId: existing.purposeId,
                    locationId: existing.locationId,
                    roomId: existing.roomId,
                },
            );
            roomId = refs.roomId;
        }

        const ok = await this.repository.transition(id, "EXPECTED", {
            status: "CHECKED_IN",
            checkedInAt: new Date(),
            checkedInById: actorId,
            roomId,
            ...(input.badgeNo !== undefined ? { badgeNo: text(input.badgeNo) } : {}),
            ...(input.noticeShown !== undefined ? { noticeShown: input.noticeShown } : {}),
        });

        if (!ok) {
            const fresh = await this.repository.findById(id);
            throw fresh ? stateChanged(fresh) : notFound();
        }

        await auditLogService.create({
            userId: actorId,
            action: "UPDATE",
            module: "VISITOR",
            entityId: id,
            details: `Giriş: ${existing.visitorName}`,
        });

        const fresh = (await this.repository.findById(id))!;
        this.notifyArrival(fresh, actorId);
        return this.serialize(fresh, todayRange().start);
    }

    async checkOut(actorId: number, id: number): Promise<VisitItem> {
        const existing = await this.repository.findById(id);
        if (!existing) throw notFound();
        if (existing.status !== "CHECKED_IN") throw stateChanged(existing);

        const ok = await this.repository.transition(id, "CHECKED_IN", {
            status: "CHECKED_OUT",
            checkedOutAt: new Date(),
            checkedOutById: actorId,
        });

        if (!ok) {
            const fresh = await this.repository.findById(id);
            throw fresh ? stateChanged(fresh) : notFound();
        }

        await auditLogService.create({
            userId: actorId,
            action: "UPDATE",
            module: "VISITOR",
            entityId: id,
            details: `Çıkış: ${existing.visitorName}`,
        });

        return this.serialize((await this.repository.findById(id))!, todayRange().start);
    }

    /**
     * Ön kaydı iptal eder. Resepsiyon her kaydı, çalışan yalnızca kendi
     * ön kaydını iptal edebilir (onlyHostId verilir).
     */
    async cancel(actorId: number, id: number, onlyHostId?: number): Promise<VisitItem> {
        const existing = await this.repository.findById(id);

        // Başkasının kaydı da "bulunamadı" döner
        if (!existing || (onlyHostId !== undefined && existing.hostId !== onlyHostId)) {
            throw notFound();
        }

        if (existing.status !== "EXPECTED") {
            throw unprocessable(
                existing.status === "CANCELLED"
                    ? "Bu ön kayıt zaten iptal edilmiş."
                    : "Yalnızca henüz gelmemiş ziyaretçinin ön kaydı iptal edilebilir.",
                "VISIT_NOT_EXPECTED",
            );
        }

        const ok = await this.repository.transition(id, "EXPECTED", {
            status: "CANCELLED",
            cancelledAt: new Date(),
        });

        if (!ok) {
            const fresh = await this.repository.findById(id);
            throw fresh ? stateChanged(fresh) : notFound();
        }

        await auditLogService.create({
            userId: actorId,
            action: "CANCEL",
            module: "VISITOR",
            entityId: id,
            details: `Ön kayıt iptal: ${existing.visitorName}`,
        });

        return this.serialize((await this.repository.findById(id))!, todayRange().start);
    }

    /**
     * Otomatik çıkış: lokasyonunda saat ayarlı olan ve o saati geçmiş açık
     * ziyaretleri kapatır. Çıkış saati olarak ayarlanan saat yazılır ve kayıt
     * "otomatik çıkış" diye işaretlenir. Kapatılan kayıt sayısını döner.
     */
    async autoCheckout(now = new Date()): Promise<number> {
        const open = await this.repository.listOpenWithAutoCheckout();
        let closed = 0;

        for (const visit of open) {
            const time = visit.location.autoCheckoutTime;
            if (!visit.checkedInAt || !time) continue;

            const checkoutAt = firstAutoCheckoutAfter(visit.checkedInAt, time);
            if (!checkoutAt || checkoutAt > now) continue;

            // Bu arada elle çıkış verildiyse kayıt değişmez
            const ok = await this.repository.transition(visit.id, "CHECKED_IN", {
                status: "CHECKED_OUT",
                checkedOutAt: checkoutAt,
                checkedOutById: null,
                checkedOutAutomatically: true,
            });
            if (!ok) continue;

            closed += 1;
            await auditLogService.create({
                userId: null,
                action: "UPDATE",
                module: "VISITOR",
                entityId: visit.id,
                details: `Otomatik çıkış: ${visit.visitorName}, ${formatIstanbulDateTime(checkoutAt)}`,
            });
        }

        return closed;
    }

    countExpectedToday(): Promise<number> {
        const { start, end } = todayRange();
        return this.repository.countExpectedToday(start, end);
    }

    /* ---------- Çalışan ---------- */

    /**
     * "Ziyaretçilerim" bu kişiye açık mı: izni varsa ya da adına (ziyaret edilen
     * kişi olarak) en az bir ziyaret kaydı varsa. Kayıt bir kez olunca sayfa açık kalır.
     */
    async canViewMine(hostId: number, hasPermission: boolean): Promise<boolean> {
        if (hasPermission) return true;
        return this.repository.hasAnyForHost(hostId);
    }

    async createMine(hostId: number, input: CreateMyVisitInput): Promise<VisitItem> {
        return this.create(hostId, { ...input, hostId, checkInNow: false, badgeNo: null, noticeShown: false });
    }

    async listMine(hostId: number): Promise<{ visits: VisitItem[]; unseenCount: number }> {
        const { start } = todayRange();
        const [list, unseenCount] = await Promise.all([
            this.repository.listForHost(hostId),
            this.repository.countUnseenArrivals(hostId),
        ]);
        return { visits: list.map((visit) => this.serialize(visit, start)), unseenCount };
    }

    countUnseen(hostId: number): Promise<number> {
        return this.repository.countUnseenArrivals(hostId);
    }

    markSeen(hostId: number): Promise<void> {
        return this.repository.markArrivalsSeen(hostId);
    }

    /* ---------- Ayarlar ---------- */

    async settings(): Promise<VisitSettings> {
        const [locations, purposes] = await this.repository.listAllSettings();
        return { locations, purposes };
    }

    async createLocation(actorId: number, input: SaveLocationInput) {
        const name = input.name.trim();
        const sortOrder = input.sortOrder ?? (await this.repository.nextSortOrder("location"));
        const created = await this.withUniqueName(
            () =>
                this.repository.createLocation({
                    name,
                    sortOrder,
                    // Verilmezse veritabanındaki varsayılan (18:00) kalır
                    ...(input.autoCheckoutTime !== undefined ? { autoCheckoutTime: input.autoCheckoutTime } : {}),
                }),
            "Bu adla bir lokasyon zaten var.",
        );
        await this.auditSetting(actorId, created.id, `Lokasyon eklendi: ${name}`);
        return created;
    }

    async updateLocation(actorId: number, id: number, input: Partial<SaveLocationInput>) {
        if (!(await this.repository.findLocation(id))) throw notFound("Lokasyon bulunamadı.");
        const updated = await this.withUniqueName(
            () =>
                this.repository.updateLocation(id, {
                    ...(input.name !== undefined ? { name: input.name.trim() } : {}),
                    ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
                    ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
                    ...(input.autoCheckoutTime !== undefined
                        ? { autoCheckoutTime: input.autoCheckoutTime }
                        : {}),
                }),
            "Bu adla bir lokasyon zaten var.",
        );
        await this.auditSetting(
            actorId,
            id,
            input.autoCheckoutTime !== undefined
                ? `Otomatik çıkış: ${updated.name}, ${input.autoCheckoutTime ?? "kapalı"}`
                : `Lokasyon güncellendi: ${updated.name}`,
        );
        return updated;
    }

    async createRoom(actorId: number, input: SaveRoomInput) {
        const locationId = Number(input.locationId);
        if (!(await this.repository.findLocation(locationId))) {
            throw unprocessable("Lokasyon bulunamadı.", "LOCATION_NOT_FOUND", "locationId");
        }
        const name = input.name.trim();
        const sortOrder =
            input.sortOrder ?? (await this.repository.nextSortOrder("room", locationId));
        const created = await this.withUniqueName(
            () =>
                this.repository.createRoom({
                    locationId,
                    name,
                    capacity: input.capacity == null ? null : Number(input.capacity),
                    sortOrder,
                }),
            "Bu lokasyonda aynı adla bir toplantı yeri zaten var.",
        );
        await this.auditSetting(actorId, created.id, `Toplantı yeri eklendi: ${name}`);
        return created;
    }

    async updateRoom(actorId: number, id: number, input: Partial<Omit<SaveRoomInput, "locationId">>) {
        if (!(await this.repository.findRoom(id))) throw notFound("Toplantı yeri bulunamadı.");
        const updated = await this.withUniqueName(
            () =>
                this.repository.updateRoom(id, {
                    ...(input.name !== undefined ? { name: input.name.trim() } : {}),
                    ...(input.capacity !== undefined
                        ? { capacity: input.capacity === null ? null : Number(input.capacity) }
                        : {}),
                    ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
                    ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
                }),
            "Bu lokasyonda aynı adla bir toplantı yeri zaten var.",
        );
        await this.auditSetting(actorId, id, `Toplantı yeri güncellendi: ${updated.name}`);
        return updated;
    }

    async createPurpose(actorId: number, input: SavePurposeInput) {
        const name = input.name.trim();
        const sortOrder = input.sortOrder ?? (await this.repository.nextSortOrder("purpose"));
        const created = await this.withUniqueName(
            () => this.repository.createPurpose({ name, sortOrder }),
            "Bu adla bir ziyaret amacı zaten var.",
        );
        await this.auditSetting(actorId, created.id, `Ziyaret amacı eklendi: ${name}`);
        return created;
    }

    async updatePurpose(actorId: number, id: number, input: Partial<SavePurposeInput>) {
        if (!(await this.repository.findPurpose(id))) throw notFound("Ziyaret amacı bulunamadı.");
        const updated = await this.withUniqueName(
            () =>
                this.repository.updatePurpose(id, {
                    ...(input.name !== undefined ? { name: input.name.trim() } : {}),
                    ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
                    ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
                }),
            "Bu adla bir ziyaret amacı zaten var.",
        );
        await this.auditSetting(actorId, id, `Ziyaret amacı güncellendi: ${updated.name}`);
        return updated;
    }

    /* ---------- Yardımcılar ---------- */

    private async withUniqueName<T>(action: () => Promise<T>, message: string): Promise<T> {
        try {
            return await action();
        } catch (error) {
            if (isUniqueConstraintError(error)) {
                throw new AppError(message, {
                    statusCode: HTTP_STATUS.CONFLICT,
                    code: "NAME_IN_USE",
                    errors: [{ field: "name", message }],
                });
            }
            throw error;
        }
    }

    private auditSetting(actorId: number, entityId: number, details: string) {
        return auditLogService.create({
            userId: actorId,
            action: "UPDATE",
            module: "VISITOR",
            entityId: `ayar-${entityId}`,
            details,
        });
    }

    /**
     * Ziyaretçi giriş yapınca ziyaret edilen kişiye telefon / bilgisayar
     * bildirimi. Arka planda gider; hata girişi durdurmaz. Girişi kişinin
     * kendisi yaptıysa gitmez.
     */
    private notifyArrival(visit: VisitWithRelations, actorId: number): void {
        if (visit.hostId === actorId) return;

        const others = visit.guestCount > 1 ? ` ve ${visit.guestCount - 1} kişi` : "";
        const company = visit.company ? ` (${visit.company})` : "";
        const room = visit.room ? ` Toplantı yeri: ${visit.room.name}.` : "";
        void sendPushToUser(visit.hostId, {
            title: "Ziyaretçiniz geldi",
            body: `${visit.visitorName}${company}${others}.${room}`,
            url: "/ziyaretcilerim",
            tag: `visit-${visit.id}`,
        }).catch((error) => {
            console.error("[bildirim] Ziyaretçi bildirimi gönderilemedi:", error);
        });
    }

    private async assertHost(hostId: number): Promise<void> {
        if (!Number.isInteger(hostId) || !(await this.repository.findActiveUser(hostId))) {
            throw unprocessable("Ziyaret edilen kişi bulunamadı.", "HOST_NOT_FOUND", "hostId");
        }
    }

    /**
     * Amaç, lokasyon ve oda geçerli mi, oda bu lokasyonda mı.
     * keep: kayıtta zaten olan seçimler pasife alınmış olsa da kabul edilir.
     */
    private async assertRefs(
        refs: { purposeId: number; locationId: number; roomId: number | null },
        keep: { purposeId?: number; locationId?: number; roomId?: number | null } = {},
    ): Promise<{ purposeId: number; locationId: number; roomId: number | null }> {
        const [purpose, location, room] = await Promise.all([
            this.repository.findPurpose(refs.purposeId),
            this.repository.findLocation(refs.locationId),
            refs.roomId === null ? Promise.resolve(null) : this.repository.findRoom(refs.roomId),
        ]);

        if (!purpose || (!purpose.isActive && purpose.id !== keep.purposeId)) {
            throw unprocessable("Ziyaret amacını seçin.", "PURPOSE_NOT_FOUND", "purposeId");
        }
        if (!location || (!location.isActive && location.id !== keep.locationId)) {
            throw unprocessable("Lokasyonu seçin.", "LOCATION_NOT_FOUND", "locationId");
        }
        if (refs.roomId !== null) {
            if (
                !room ||
                room.locationId !== location.id ||
                (!room.isActive && room.id !== keep.roomId)
            ) {
                throw unprocessable(
                    "Toplantı yeri bu lokasyonda bulunamadı.",
                    "ROOM_NOT_FOUND",
                    "roomId",
                );
            }
        }

        return refs;
    }

    /** Bitiş saati: başlangıçtan sonra ve en fazla 12 saat; verilmezse boş */
    private resolveEnd(start: Date, value: string | null | undefined): Date | null {
        if (value == null) return null;
        const end = parseDateTime(value, "expectedEndAt");
        if (end <= start) {
            throw unprocessable("Bitiş saati başlangıçtan sonra olmalı.", "INVALID_END", "expectedEndAt");
        }
        if (end.getTime() - start.getTime() > MAX_DURATION_MS) {
            throw unprocessable("Toplantı en fazla 12 saat sürebilir.", "INVALID_END", "expectedEndAt");
        }
        return end;
    }

    /**
     * Toplantı yeri bu aralıkta başka bir ziyarete ayrılmış mı. Bitiş
     * verilmezse varsayılan süre kadar tutulduğu kabul edilir.
     */
    private async assertRoomFree(
        db: Parameters<VisitorRepository["listRoomBookings"]>[1],
        roomId: number,
        start: Date,
        end: Date | null,
        excludeId?: number,
    ): Promise<void> {
        const until = end ?? new Date(start.getTime() + DEFAULT_DURATION_MS);
        const rows = await this.repository.listRoomBookings(
            { from: start, to: until, roomId, excludeId },
            db,
        );
        for (const row of rows) {
            const span = bookingSpan(row);
            if (!span || span.start >= until || span.end <= start) continue;
            const message =
                `Bu toplantı yeri ${istanbulTime.format(span.start)}–${istanbulTime.format(span.end)} arasında dolu. ` +
                "Başka bir saat ya da toplantı yeri seçin.";
            throw new AppError(message, {
                statusCode: HTTP_STATUS.CONFLICT,
                code: "ROOM_BUSY",
                errors: [{ field: "roomId", message }],
            });
        }
    }

    /** Ön kayıt bugünden önceki bir güne yapılamaz */
    private assertNotPastDay(expectedAt: Date): void {
        if (expectedAt < todayRange().start) {
            throw unprocessable(
                "Geçmiş bir gün için ön kayıt yapılamaz.",
                "EXPECTED_IN_PAST",
                "expectedAt",
            );
        }
    }

    private serialize(visit: VisitWithRelations, todayStart: Date): VisitItem {
        return {
            id: visit.id,
            visitorName: visit.visitorName,
            company: visit.company,
            phone: visit.phone,
            guestCount: visit.guestCount,
            companions: visit.companions,
            status: visit.status,
            host: {
                id: visit.host.id,
                firstName: visit.host.firstName,
                lastName: visit.host.lastName,
                team: teamOf(visit.host),
            },
            purpose: visit.purpose,
            location: visit.location,
            room: visit.room,
            expectedAt: visit.expectedAt?.toISOString() ?? null,
            expectedEndAt: visit.expectedEndAt?.toISOString() ?? null,
            checkedInAt: visit.checkedInAt?.toISOString() ?? null,
            checkedOutAt: visit.checkedOutAt?.toISOString() ?? null,
            checkedOutAutomatically: visit.checkedOutAutomatically,
            cancelledAt: visit.cancelledAt?.toISOString() ?? null,
            badgeNo: visit.badgeNo,
            note: visit.note,
            noticeShown: visit.noticeShown,
            createdBy: visit.createdBy,
            isStale:
                visit.status === "CHECKED_IN" &&
                !!visit.checkedInAt &&
                visit.checkedInAt < todayStart,
            isUnseen: visit.status === "CHECKED_IN" && !visit.hostSeenAt,
            createdAt: visit.createdAt.toISOString(),
        };
    }
}