import { prisma } from "../config/env.js";
import type {
    Prisma,
    ShipmentDirection,
    ShipmentStatus,
} from "../generated/prisma/client.js";

const personSelect = { id: true, firstName: true, lastName: true } as const;

const firstTeam = {
    teamMemberships: {
        select: { team: { select: { name: true } } },
        orderBy: { createdAt: "asc" },
        take: 1,
    },
} as const;

const shipmentInclude = {
    carrier: { select: { id: true, name: true, trackingUrl: true } },
    packageType: { select: { id: true, name: true, isOfficial: true } },
    location: { select: { id: true, name: true } },
    employee: { select: { ...personSelect, ...firstTeam } },
    createdBy: { select: personSelect },
    closedBy: { select: personSelect },
} satisfies Prisma.ShipmentInclude;

export type ShipmentWithRelations = Prisma.ShipmentGetPayload<{
    include: typeof shipmentInclude;
}>;

/** Geçmiş aramasında en fazla bu kadar kayıt döner */
const HISTORY_LIMIT = 500;
/** Kargolarım: geçmişte geriye bakılan gün sayısı */
const MINE_HISTORY_DAYS = 90;

const OPEN_STATUSES: ShipmentStatus[] = ["WAITING", "SHIPPED"];

export type ShipmentCreateData = {
    direction: ShipmentDirection;
    status: ShipmentStatus;
    carrierId: number | null;
    trackingNo: string | null;
    packageTypeId: number;
    pieces: number;
    locationId: number | null;
    employeeId: number | null;
    senderName: string | null;
    recipientName: string | null;
    recipientCompany: string | null;
    recipientAddress: string | null;
    recipientPhone: string | null;
    note: string | null;
    createdById: number;
};

export class ShipmentRepository {
    create(data: ShipmentCreateData): Promise<ShipmentWithRelations> {
        return prisma.shipment.create({ data, include: shipmentInclude });
    }

    findById(id: number): Promise<ShipmentWithRelations | null> {
        return prisma.shipment.findUnique({ where: { id }, include: shipmentInclude });
    }

    update(
        id: number,
        data: Prisma.ShipmentUncheckedUpdateInput,
    ): Promise<ShipmentWithRelations> {
        return prisma.shipment.update({ where: { id }, data, include: shipmentInclude });
    }

    /**
     * Durum değişikliği yalnızca kayıt hâlâ beklenen durumdaysa yapılır.
     * Aynı anda iki kişi basarsa ikincisi false alır.
     */
    async transition(
        id: number,
        from: ShipmentStatus,
        data: Prisma.ShipmentUncheckedUpdateManyInput,
    ): Promise<boolean> {
        const result = await prisma.shipment.updateMany({
            where: { id, status: from },
            data,
        });
        return result.count === 1;
    }

    /**
     * Yanlış girilen kaydı siler; yalnızca kayıt hâlâ beklenen (açık) durumdaysa.
     * Bu arada biri kapattıysa false döner.
     */
    async deleteIfStatus(id: number, status: ShipmentStatus): Promise<boolean> {
        const result = await prisma.shipment.deleteMany({ where: { id, status } });
        return result.count === 1;
    }

    /**
   * Resepsiyon ekranı: açık kargolar (resepsiyonda bekleyen gelenler ve
   * yoldaki gidenler, tarihten bağımsız) ve seçilen günde kapananlar.
   */
    listOpen(dayStart: Date, dayEnd: Date, locationId?: number): Promise<ShipmentWithRelations[]> {
        return prisma.shipment.findMany({
            where: {
                ...(locationId ? { locationId } : {}),
                OR: [
                    { status: { in: OPEN_STATUSES } },
                    { closedAt: { gte: dayStart, lt: dayEnd } },
                ],
            },
            include: shipmentInclude,
            orderBy: { registeredAt: "desc" },
        });
    }

    /** Hafta şeridi: aralıkta kaydedilen (gelen ve giden) kargoların kayıt anları (gün gün sayılır) */
    async listRegisteredTimes(from: Date, to: Date, locationId?: number): Promise<Date[]> {
        const rows = await prisma.shipment.findMany({
            where: {
                ...(locationId ? { locationId } : {}),
                status: { not: "CANCELLED" },
                registeredAt: { gte: from, lt: to },
            },
            select: { registeredAt: true },
        });
        return rows.map((row) => row.registeredAt);
    }

    /** Tarih aralığı (kayıt tarihi), yön ve aramayla geçmiş */
    listHistory(filter: {
        from: Date;
        to: Date;
        q?: string;
        direction?: ShipmentDirection;
    }): Promise<ShipmentWithRelations[]> {
        const q = filter.q?.trim();
        const like = { contains: q, mode: "insensitive" } as const;

        return prisma.shipment.findMany({
            where: {
                registeredAt: { gte: filter.from, lt: filter.to },
                ...(filter.direction ? { direction: filter.direction } : {}),
                ...(q
                    ? {
                        OR: [
                            { senderName: like },
                            { recipientName: like },
                            { recipientCompany: like },
                            { trackingNo: like },
                            { deliveredTo: like },
                            { closeNote: like },
                            { employee: { firstName: like } },
                            { employee: { lastName: like } },
                        ],
                    }
                    : {}),
            },
            include: shipmentInclude,
            orderBy: { registeredAt: "desc" },
            take: HISTORY_LIMIT,
        });
    }

    /** Kargolarım: açık kayıtlar ve son 90 günün geçmişi */
    listForEmployee(employeeId: number): Promise<ShipmentWithRelations[]> {
        const since = new Date(Date.now() - MINE_HISTORY_DAYS * 24 * 60 * 60 * 1000);
        return prisma.shipment.findMany({
            where: {
                employeeId,
                OR: [{ status: { in: OPEN_STATUSES } }, { registeredAt: { gte: since } }],
            },
            include: shipmentInclude,
            orderBy: { registeredAt: "desc" },
            take: 300,
        });
    }

    /** Kargolarım erişimi: kişinin adına herhangi bir kargo kaydı var mı */
    async hasAnyForEmployee(employeeId: number): Promise<boolean> {
        const found = await prisma.shipment.findFirst({
            where: { employeeId },
            select: { id: true },


        });
        return found !== null;
    }

    /** Menü rozeti (resepsiyon): resepsiyonda alıcısını bekleyen gelen kargolar */
    countWaiting(): Promise<number> {
        return prisma.shipment.count({ where: { direction: "INCOMING", status: "WAITING" } });
    }

    /** Menü rozeti (çalışan): gelmiş ama henüz görülmemiş kargolar */
    countUnseen(employeeId: number): Promise<number> {
        return prisma.shipment.count({
            where: { employeeId, direction: "INCOMING", status: "WAITING", employeeSeenAt: null },
        });
    }

    async markSeen(employeeId: number): Promise<void> {
        await prisma.shipment.updateMany({
            where: { employeeId, direction: "INCOMING", status: "WAITING", employeeSeenAt: null },
            data: { employeeSeenAt: new Date() },
        });
    }

    /* ---------- Seçenekler ve ayarlar ---------- */

    listActiveOptions() {
        const order = [{ sortOrder: "asc" as const }, { name: "asc" as const }];
        return Promise.all([
            prisma.shipmentCarrier.findMany({
                where: { isActive: true },
                orderBy: order,
                select: { id: true, name: true, trackingUrl: true },
            }),
            prisma.shipmentPackageType.findMany({
                where: { isActive: true },
                orderBy: order,
                select: { id: true, name: true, isOfficial: true },
            }),
            prisma.visitLocation.findMany({
                where: { isActive: true },
                orderBy: order,
                select: { id: true, name: true },
            }),
        ]);
    }

    listAllSettings() {
        const order = [{ sortOrder: "asc" as const }, { name: "asc" as const }];
        const itemSelect = { id: true, name: true, isActive: true, sortOrder: true } as const;
        return Promise.all([
            prisma.shipmentCarrier.findMany({
                orderBy: order,
                select: { ...itemSelect, trackingUrl: true },
            }),
            prisma.shipmentPackageType.findMany({
                orderBy: order,
                select: { ...itemSelect, isOfficial: true },
            }),
        ]);
    }

    /** Tek satırlık ayarlar; satır yoksa varsayılanla oluşturulur */
    getSettings() {
        return prisma.shipmentSettings.upsert({
            where: { id: 1 },
            create: { id: 1 },
            update: {},
        });
    }

    updateSettings(data: { reminderDays: number }) {
        return prisma.shipmentSettings.upsert({
            where: { id: 1 },
            create: { id: 1, ...data },
            update: data,
        });
    }

    findCarrier(id: number) {
        return prisma.shipmentCarrier.findUnique({ where: { id } });
    }

    findPackageType(id: number) {
        return prisma.shipmentPackageType.findUnique({ where: { id } });
    }

    findLocation(id: number) {
        return prisma.visitLocation.findUnique({ where: { id } });
    }

    createCarrier(data: { name: string; trackingUrl: string | null; sortOrder: number }) {
        return prisma.shipmentCarrier.create({ data });
    }

    updateCarrier(id: number, data: Prisma.ShipmentCarrierUpdateInput) {
        return prisma.shipmentCarrier.update({ where: { id }, data });
    }

    createPackageType(data: { name: string; isOfficial: boolean; sortOrder: number }) {
        return prisma.shipmentPackageType.create({ data });
    }

    updatePackageType(id: number, data: Prisma.ShipmentPackageTypeUpdateInput) {
        return prisma.shipmentPackageType.update({ where: { id }, data });
    }

    /** Sıralamada sona eklemek için en büyük sıra numarası */
    async nextSortOrder(kind: "carrier" | "packageType"): Promise<number> {
        const result =
            kind === "carrier"
                ? await prisma.shipmentCarrier.aggregate({ _max: { sortOrder: true } })
                : await prisma.shipmentPackageType.aggregate({ _max: { sortOrder: true } });
        return (result._max.sortOrder ?? -1) + 1;
    }

    /** Alıcı / gönderen çalışan listesi: aktif kullanıcılar ve ilk ekipleri */
    listEmployees() {
        return prisma.user.findMany({
            where: { isActive: true },
            orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
            select: { ...personSelect, ...firstTeam },
        });
    }

    findActiveUser(id: number) {
        return prisma.user.findFirst({ where: { id, isActive: true }, select: { id: true } });
    }
}