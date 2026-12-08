import { prisma } from "../config/env.js";
import type { Prisma, VisitStatus } from "../generated/prisma/client.js";

const personSelect = { id: true, firstName: true, lastName: true } as const;

const visitInclude = {
    host: {
        select: {
            ...personSelect,
            teamMemberships: {
                select: { team: { select: { name: true } } },
                orderBy: { createdAt: "asc" },
                take: 1,
            },
        },
    },
    purpose: { select: { id: true, name: true } },
    location: { select: { id: true, name: true } },
    room: { select: { id: true, name: true } },
    createdBy: { select: personSelect },
} satisfies Prisma.VisitInclude;

export type VisitWithRelations = Prisma.VisitGetPayload<{
    include: typeof visitInclude;
}>;

type Db = typeof prisma | Prisma.TransactionClient;

/** Oda kilidinin ad alanı: pg_advisory_xact_lock(ad alanı, oda no) */
const ROOM_LOCK_NAMESPACE = "visit-room";

/** Bir ziyaretin en uzun süresi; doluluk sorgusu bu kadar geriye bakar */
export const MAX_VISIT_SPAN_MS = 24 * 60 * 60 * 1000;

/** Doluluk hesabı için ziyaretin zaman alanları */
const bookingSelect = {
    id: true,
    roomId: true,
    status: true,
    visitorName: true,
    expectedAt: true,
    expectedEndAt: true,
    checkedInAt: true,
    checkedOutAt: true,
} satisfies Prisma.VisitSelect;

export type VisitBookingRow = Prisma.VisitGetPayload<{ select: typeof bookingSelect }>;

/** Geçmiş aramasında en fazla bu kadar kayıt döner */
const HISTORY_LIMIT = 500;
/** Ziyaretçilerim: geçmişte geriye bakılan gün sayısı */
const MINE_HISTORY_DAYS = 90;

export type VisitCreateData = {
    visitorName: string;
    company: string | null;
    phone: string | null;
    guestCount: number;
    companions: string[];
    hostId: number;
    purposeId: number;
    locationId: number;
    roomId: number | null;
    status: VisitStatus;
    expectedAt: Date | null;
    expectedEndAt: Date | null;
    checkedInAt: Date | null;
    badgeNo: string | null;
    note: string | null;
    noticeShown: boolean;
    createdById: number;
    checkedInById: number | null;
};

export class VisitorRepository {
    create(data: VisitCreateData, db: Db = prisma): Promise<VisitWithRelations> {
        return db.visit.create({ data, include: visitInclude });
    }

    /**
     * Aynı oda için kayıtları sıraya sokar: kilit işlem bitene kadar tutulur,
     * böylece aynı anda yapılan iki kayıt aynı saate düşemez.
     */
    withRoomLock<T>(roomId: number, action: (db: Prisma.TransactionClient) => Promise<T>): Promise<T> {
        return prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${ROOM_LOCK_NAMESPACE}), ${roomId}::int)::text AS locked`;
            return action(tx);
        });
    }

    /**
     * Verilen aralığa değebilecek oda kayıtları (iptaller hariç). Kesin
     * çakışma serviste hesaplanır; burada başlangıcı aralıktan en fazla
     * MAX_VISIT_SPAN_MS önce olanlar alınır.
     */
    listRoomBookings(
        filter: { from: Date; to: Date; roomId?: number; locationId?: number; excludeId?: number },
        db: Db = prisma,
    ): Promise<VisitBookingRow[]> {
        const window = { gte: new Date(filter.from.getTime() - MAX_VISIT_SPAN_MS), lt: filter.to };
        return db.visit.findMany({
            where: {
                status: { in: ["EXPECTED", "CHECKED_IN", "CHECKED_OUT"] },
                roomId: filter.roomId ?? { not: null },
                ...(filter.locationId ? { locationId: filter.locationId } : {}),
                ...(filter.excludeId ? { id: { not: filter.excludeId } } : {}),
                OR: [{ checkedInAt: window }, { checkedInAt: null, expectedAt: window }],
            },
            select: bookingSelect,
            orderBy: [{ checkedInAt: "asc" }, { expectedAt: "asc" }],
        });
    }
    findById(id: number): Promise<VisitWithRelations | null> {
        return prisma.visit.findUnique({ where: { id }, include: visitInclude });
    }

    update(
        id: number,
        data: Prisma.VisitUncheckedUpdateInput,
        db: Db = prisma,
    ): Promise<VisitWithRelations> {
        return db.visit.update({ where: { id }, data, include: visitInclude });
    }

    /**
     * Durum değişikliği yalnızca kayıt hâlâ beklenen durumdaysa yapılır.
     * Aynı anda iki kişi basarsa ikincisi false alır.
     */
    async transition(
        id: number,
        from: VisitStatus,
        data: Prisma.VisitUncheckedUpdateManyInput,
    ): Promise<boolean> {
        const result = await prisma.visit.updateMany({
            where: { id, status: from },
            data,
        });
        return result.count === 1;
    }

    /** Otomatik çıkış için: içeride görünen ve lokasyonunda otomatik çıkış açık olan ziyaretler */
    listOpenWithAutoCheckout() {
        return prisma.visit.findMany({
            where: {
                status: "CHECKED_IN",
                checkedInAt: { not: null },
                location: { autoCheckoutTime: { not: null } },
            },
            select: {
                id: true,
                visitorName: true,
                checkedInAt: true,
                location: { select: { autoCheckoutTime: true } },
            },
        });
    }

    /**
     * Resepsiyon ekranının seçilen günü:
     * - o gün beklenen, henüz gelmemiş ön kayıtlar (geçmiş günde: gelmeyenler)
     * - binada olanlar (günden bağımsız; çıkışı işaretlenmemiş eskiler dahil)
     * - o gün çıkış yapanlar
     */
    listToday(
        dayStart: Date,
        dayEnd: Date,
        locationId?: number,
    ): Promise<VisitWithRelations[]> {
        return prisma.visit.findMany({
            where: {
                ...(locationId ? { locationId } : {}),
                OR: [
                    { status: "EXPECTED", expectedAt: { gte: dayStart, lt: dayEnd } },
                    { status: "CHECKED_IN" },
                    { status: "CHECKED_OUT", checkedOutAt: { gte: dayStart, lt: dayEnd } },
                ],
            },
            include: visitInclude,
            orderBy: [{ checkedInAt: "desc" }, { expectedAt: "asc" }],
        });
    }

    /** Tarih aralığı ve aramayla geçmiş: giriş ya da beklenen zamana göre */
    listHistory(filter: {
        from: Date;
        to: Date;
        q?: string;
    }): Promise<VisitWithRelations[]> {
        const q = filter.q?.trim();
        const inRange = { gte: filter.from, lt: filter.to };

        return prisma.visit.findMany({
            where: {
                OR: [
                    { checkedInAt: inRange },
                    { checkedInAt: null, expectedAt: inRange },
                ],
                ...(q
                    ? {
                        AND: [
                            {
                                OR: [
                                    { visitorName: { contains: q, mode: "insensitive" } },
                                    { company: { contains: q, mode: "insensitive" } },
                                    { host: { firstName: { contains: q, mode: "insensitive" } } },
                                    { host: { lastName: { contains: q, mode: "insensitive" } } },
                                ],
                            },
                        ],
                    }
                    : {}),
            },
            include: visitInclude,
            orderBy: [{ checkedInAt: "desc" }, { expectedAt: "desc" }],
            take: HISTORY_LIMIT,
        });
    }

    /** Ziyaretçilerim: açık kayıtlar ve son 90 günün geçmişi */
    listForHost(hostId: number): Promise<VisitWithRelations[]> {
        const since = new Date(Date.now() - MINE_HISTORY_DAYS * 24 * 60 * 60 * 1000);
        return prisma.visit.findMany({
            where: {
                hostId,
                OR: [
                    { status: { in: ["EXPECTED", "CHECKED_IN"] } },
                    { createdAt: { gte: since } },
                ],
            },
            include: visitInclude,
            orderBy: { createdAt: "desc" },
            take: 300,
        });
    }

    /** Menü rozeti (resepsiyon): bugün beklenen ve henüz gelmemiş ön kayıtlar */
    countExpectedToday(dayStart: Date, dayEnd: Date): Promise<number> {
        return prisma.visit.count({
            where: { status: "EXPECTED", expectedAt: { gte: dayStart, lt: dayEnd } },
        });
    }

    /** Ziyaretçilerim erişimi: kişinin ziyaret edilen olarak herhangi bir kaydı var mı */
    async hasAnyForHost(hostId: number): Promise<boolean> {
        const found = await prisma.visit.findFirst({
            where: { hostId },
            select: { id: true },
        });
        return found !== null;
    }

    /** Menü rozeti (çalışan): gelmiş ama henüz görülmemiş ziyaretçiler */
    countUnseenArrivals(hostId: number): Promise<number> {
        return prisma.visit.count({
            where: { hostId, status: "CHECKED_IN", hostSeenAt: null },
        });
    }

    async markArrivalsSeen(hostId: number): Promise<void> {
        await prisma.visit.updateMany({
            where: { hostId, status: "CHECKED_IN", hostSeenAt: null },
            data: { hostSeenAt: new Date() },
        });
    }

    /** Odada şu an binada olan ziyaretler (oda doluluk uyarısı için) */
    listOccupiedRooms(): Promise<{ roomId: number | null; checkedInAt: Date | null; visitorName: string; id: number }[]> {
        return prisma.visit.findMany({
            where: { status: "CHECKED_IN", roomId: { not: null } },
            select: { id: true, roomId: true, checkedInAt: true, visitorName: true },
        });
    }

    /* ---------- Seçenekler ve ayarlar ---------- */

    listActiveOptions() {
        return Promise.all([
            prisma.visitLocation.findMany({
                where: { isActive: true },
                orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
                select: {
                    id: true,
                    name: true,
                    rooms: {
                        where: { isActive: true },
                        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
                        select: { id: true, name: true, capacity: true },
                    },
                },
            }),
            prisma.visitPurpose.findMany({
                where: { isActive: true },
                orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
                select: { id: true, name: true },
            }),
        ]);
    }

    listAllSettings() {
        const itemSelect = { id: true, name: true, isActive: true, sortOrder: true } as const;
        return Promise.all([
            prisma.visitLocation.findMany({
                orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
                select: {
                    ...itemSelect,
                    autoCheckoutTime: true,
                    rooms: {
                        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
                        select: { ...itemSelect, capacity: true },
                    },
                },
            }),
            prisma.visitPurpose.findMany({
                orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
                select: itemSelect,
            }),
        ]);
    }

    findLocation(id: number) {
        return prisma.visitLocation.findUnique({ where: { id } });
    }

    findRoom(id: number) {
        return prisma.meetingRoom.findUnique({ where: { id } });
    }

    findPurpose(id: number) {
        return prisma.visitPurpose.findUnique({ where: { id } });
    }

    createLocation(data: { name: string; sortOrder: number; autoCheckoutTime?: string | null }) {
        return prisma.visitLocation.create({ data });
    }

    updateLocation(id: number, data: Prisma.VisitLocationUpdateInput) {
        return prisma.visitLocation.update({ where: { id }, data });
    }

    createRoom(data: { locationId: number; name: string; capacity: number | null; sortOrder: number }) {
        return prisma.meetingRoom.create({ data });
    }

    updateRoom(id: number, data: Prisma.MeetingRoomUpdateInput) {
        return prisma.meetingRoom.update({ where: { id }, data });
    }

    createPurpose(data: { name: string; sortOrder: number }) {
        return prisma.visitPurpose.create({ data });
    }

    updatePurpose(id: number, data: Prisma.VisitPurposeUpdateInput) {
        return prisma.visitPurpose.update({ where: { id }, data });
    }

    /** Sıralamada sona eklemek için en büyük sıra numarası */
    async nextSortOrder(kind: "location" | "purpose" | "room", locationId?: number): Promise<number> {
        const result =
            kind === "location"
                ? await prisma.visitLocation.aggregate({ _max: { sortOrder: true } })
                : kind === "purpose"
                    ? await prisma.visitPurpose.aggregate({ _max: { sortOrder: true } })
                    : await prisma.meetingRoom.aggregate({
                        where: { locationId },
                        _max: { sortOrder: true },
                    });
        return (result._max.sortOrder ?? -1) + 1;
    }

    /** Ziyaret edilecek kişi listesi: aktif kullanıcılar ve ilk ekipleri */
    listHosts() {
        return prisma.user.findMany({
            where: { isActive: true },
            orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
            select: {
                ...personSelect,
                teamMemberships: {
                    select: { team: { select: { name: true } } },
                    orderBy: { createdAt: "asc" },
                    take: 1,
                },
            },
        });
    }

    findActiveUser(id: number) {
        return prisma.user.findFirst({ where: { id, isActive: true }, select: { id: true } });
    }
}