import { prisma } from "../config/env.js";
import type { Prisma } from "../generated/prisma/client.js";

const personSelect = { id: true, firstName: true, lastName: true } as const;

const vehicleRequestInclude = {
    requester: { select: { ...personSelect, phone: true } },
    decidedBy: { select: personSelect },
    assignment: {
        select: {
            id: true,
            startedAt: true,
            endedAt: true,
            vehicle: { select: { id: true, plate: true, brandModel: true } },
        },
    },
} satisfies Prisma.VehicleRequestInclude;

export type VehicleRequestWithRelations = Prisma.VehicleRequestGetPayload<{
    include: typeof vehicleRequestInclude;
}>;

/** Sonuçlanan talepler listesinde geriye bakılan gün sayısı */
const HISTORY_DAYS = 60;
const HISTORY_LIMIT = 300;
const MINE_LIMIT = 100;

export class VehicleRequestRepository {
    create(data: {
        requesterId: number;
        startAt: Date;
        endAt: Date;
        destination: string;
        note: string | null;
    }): Promise<VehicleRequestWithRelations> {
        return prisma.vehicleRequest.create({
            data,
            include: vehicleRequestInclude,
        });
    }

    findById(id: number): Promise<VehicleRequestWithRelations | null> {
        return prisma.vehicleRequest.findUnique({
            where: { id },
            include: vehicleRequestInclude,
        });
    }

    /** Kişinin bu aralıkla kesişen bekleyen ya da atanmış talebi */
    findOverlappingOpen(
        requesterId: number,
        startAt: Date,
        endAt: Date,
    ): Promise<VehicleRequestWithRelations | null> {
        return prisma.vehicleRequest.findFirst({
            where: {
                requesterId,
                status: { in: ["PENDING", "ASSIGNED"] },
                startAt: { lt: endAt },
                endAt: { gt: startAt },
            },
            include: vehicleRequestInclude,
            orderBy: { startAt: "asc" },
        });
    }

    /** Çalışanın kendi talepleri: en yeniler önce */
    listMine(requesterId: number): Promise<VehicleRequestWithRelations[]> {
        return prisma.vehicleRequest.findMany({
            where: { requesterId },
            include: vehicleRequestInclude,
            orderBy: { createdAt: "desc" },
            take: MINE_LIMIT,
        });
    }

    /** Bekleyen talepler: en yakın tarihli önce (süresi geçenler de gelir) */
    listPending(): Promise<VehicleRequestWithRelations[]> {
        return prisma.vehicleRequest.findMany({
            where: { status: "PENDING" },
            include: vehicleRequestInclude,
            orderBy: [{ startAt: "asc" }, { createdAt: "asc" }],
        });
    }

    /** Son 60 günde sonuçlanan talepler: en son işlem görenler önce */
    listHistory(): Promise<VehicleRequestWithRelations[]> {
        const since = new Date(Date.now() - HISTORY_DAYS * 24 * 60 * 60 * 1000);
        return prisma.vehicleRequest.findMany({
            where: {
                status: { in: ["ASSIGNED", "REJECTED", "CANCELLED"] },
                updatedAt: { gte: since },
            },
            include: vehicleRequestInclude,
            orderBy: { updatedAt: "desc" },
            take: HISTORY_LIMIT,
        });
    }

    /** Menü rozeti: süresi geçmemiş bekleyen talepler */
    countPending(now: Date): Promise<number> {
        return prisma.vehicleRequest.count({
            where: { status: "PENDING", endAt: { gt: now } },
        });
    }

    /** Menü rozeti: çalışanın henüz görmediği sonuçlar */
    countUnseen(requesterId: number): Promise<number> {
        return prisma.vehicleRequest.count({
            where: {
                requesterId,
                status: { in: ["ASSIGNED", "REJECTED"] },
                requesterSeenAt: null,
            },
        });
    }

    async markSeen(requesterId: number): Promise<void> {
        await prisma.vehicleRequest.updateMany({
            where: {
                requesterId,
                status: { in: ["ASSIGNED", "REJECTED"] },
                requesterSeenAt: null,
            },
            data: { requesterSeenAt: new Date() },
        });
    }

    /** Sadece bekleyen talep iptal edilir. false: talep bu arada değişti */
    async cancel(id: number, requesterId: number): Promise<boolean> {
        const result = await prisma.vehicleRequest.updateMany({
            where: { id, requesterId, status: "PENDING" },
            data: { status: "CANCELLED", cancelledAt: new Date() },
        });
        return result.count === 1;
    }

    /** Sadece bekleyen talep reddedilir. false: talep bu arada değişti */
    async reject(id: number, actorId: number, reason: string): Promise<boolean> {
        const result = await prisma.vehicleRequest.updateMany({
            where: { id, status: "PENDING" },
            data: {
                status: "REJECTED",
                decidedById: actorId,
                decidedAt: new Date(),
                rejectReason: reason,
                requesterSeenAt: null,
            },
        });
        return result.count === 1;
    }
}