import { prisma } from "../config/env.js";
import type { Prisma, SwitchboardCallOutcome } from "../generated/prisma/client.js";

const personSelect = { id: true, firstName: true, lastName: true } as const;

const firstTeam = {
    teamMemberships: {
        select: { team: { select: { name: true } } },
        orderBy: { createdAt: "asc" },
        take: 1,
    },
} as const;

const callInclude = {
    employee: { select: { ...personSelect, ...firstTeam } },
    createdBy: { select: personSelect },
    callbackBy: { select: personSelect },
} satisfies Prisma.SwitchboardCallInclude;

export type SwitchboardCallWithRelations = Prisma.SwitchboardCallGetPayload<{
    include: typeof callInclude;
}>;

/** Geçmiş aramasında en fazla bu kadar kayıt döner */
const HISTORY_LIMIT = 1000;
/** Aramalarım: geçmişte geriye bakılan gün sayısı */
const MINE_HISTORY_DAYS = 90;

/** Geri dönüş bekleyen aramalar */
const pendingCallback = { outcome: "CALLBACK", callbackAt: null } as const;

export type SwitchboardCallCreateData = {
    calledAt: Date;
    companyName: string | null;
    customerId: number | null;
    callerName: string | null;
    callerPhone: string | null;
    outcome: SwitchboardCallOutcome;
    employeeId: number | null;
    note: string | null;
    createdById: number;
};

/**
 * Büyük / küçük harf ayrımı olmadan arama. PostgreSQL "I/ı" ve "İ/i" çiftlerini
 * eşleştirmediği için metin Türkçe büyük ve küçük haliyle de aranır (gıda = GIDA).
 */
function likeVariants(q: string) {
    const variants = new Set([q, q.toLocaleLowerCase("tr-TR"), q.toLocaleUpperCase("tr-TR")]);
    return [...variants].map((value) => ({ contains: value, mode: "insensitive" as const }));
}

export class SwitchboardCallRepository {
    create(data: SwitchboardCallCreateData): Promise<SwitchboardCallWithRelations> {
        return prisma.switchboardCall.create({ data, include: callInclude });
    }

    findById(id: number): Promise<SwitchboardCallWithRelations | null> {
        return prisma.switchboardCall.findUnique({ where: { id }, include: callInclude });
    }

    update(
        id: number,
        data: Prisma.SwitchboardCallUncheckedUpdateInput,
    ): Promise<SwitchboardCallWithRelations> {
        return prisma.switchboardCall.update({ where: { id }, data, include: callInclude });
    }

    async delete(id: number): Promise<void> {
        await prisma.switchboardCall.delete({ where: { id } });
    }

    /**
     * Geri dönüş işareti yalnızca hâlâ bekliyorsa konur.
     * Aynı anda iki kişi basarsa ikincisi false alır.
     */
    async markCallbackDone(
        id: number,
        actorId: number,
        callbackNote: string | null,
    ): Promise<boolean> {
        const result = await prisma.switchboardCall.updateMany({
            where: { id, ...pendingCallback },
            data: { callbackAt: new Date(), callbackById: actorId, callbackNote },
        });
        return result.count === 1;
    }

    /** Resepsiyon ekranı: seçilen günün aramaları ve (günden bağımsız) geri dönüş bekleyenler */
    listDay(dayStart: Date, dayEnd: Date): Promise<SwitchboardCallWithRelations[]> {
        return prisma.switchboardCall.findMany({
            where: {
                OR: [{ calledAt: { gte: dayStart, lt: dayEnd } }, pendingCallback],
            },
            include: callInclude,
            orderBy: { calledAt: "desc" },
        });
    }

    /** Hafta şeridi: aralıktaki aramaların anları (gün gün sayılır) */
    async listCallTimes(from: Date, to: Date): Promise<Date[]> {
        const rows = await prisma.switchboardCall.findMany({
            where: { calledAt: { gte: from, lt: to } },
            select: { calledAt: true },
        });
        return rows.map((row) => row.calledAt);
    }

    listHistory(filter: {
        from: Date;
        to: Date;
        q?: string;
        outcome?: SwitchboardCallOutcome;
        employeeId?: number;
    }): Promise<SwitchboardCallWithRelations[]> {
        const q = filter.q?.trim();
        const like = { contains: q, mode: "insensitive" } as const;

        return prisma.switchboardCall.findMany({
            where: {
                calledAt: { gte: filter.from, lt: filter.to },
                ...(filter.outcome ? { outcome: filter.outcome } : {}),
                ...(filter.employeeId ? { employeeId: filter.employeeId } : {}),
                ...(q
                    ? {
                        OR: [
                            { companyName: like },
                            { callerName: like },
                            { callerPhone: like },
                            { note: like },
                            { callbackNote: like },
                            { employee: { firstName: like } },
                            { employee: { lastName: like } },
                        ],
                    }
                    : {}),
            },
            include: callInclude,
            orderBy: { calledAt: "desc" },
            take: HISTORY_LIMIT,
        });
    }

    /** Daha önce arayanlar: ad, telefon ya da firmada geçen son kayıtlar */
    findRecentCallers(q: string, take = 60) {
        const likes = likeVariants(q);
        const digits = q.replace(/\D/g, "");
        return prisma.switchboardCall.findMany({
            where: {
                OR: [
                    ...likes.map((like) => ({ callerName: like })),
                    ...likes.map((like) => ({ companyName: like })),
                    { callerPhone: { contains: q } },
                    ...(digits.length >= 3 ? [{ callerPhone: { contains: digits } }] : []),
                ],
            },
            select: {
                callerName: true,
                callerPhone: true,
                companyName: true,
                customerId: true,
                calledAt: true,
            },
            orderBy: { calledAt: "desc" },
            take,
        });
    }

    /** Daha önce yazılan firma adları: aynı ad tek satır, en son arayan önce */
    async findRecentCompanies(q: string, take: number) {
        const rows = await prisma.switchboardCall.groupBy({
            by: ["companyName"],
            where: { OR: likeVariants(q).map((like) => ({ companyName: like })) },
            _count: { _all: true },
            _max: { calledAt: true },
            orderBy: { _max: { calledAt: "desc" } },
            take,
        });
        return rows
            .filter((row) => row.companyName && row._max.calledAt)
            .map((row) => ({
                name: row.companyName!,
                callCount: row._count._all,
                lastCalledAt: row._max.calledAt!,
            }));
    }

    /** Aramalarım: kişiye aktarılan aramalar (bekleyenler ve son 90 gün) */
    listForEmployee(employeeId: number): Promise<SwitchboardCallWithRelations[]> {
        const since = new Date(Date.now() - MINE_HISTORY_DAYS * 24 * 60 * 60 * 1000);
        return prisma.switchboardCall.findMany({
            where: {
                employeeId,
                OR: [pendingCallback, { calledAt: { gte: since } }],
            },
            include: callInclude,
            orderBy: { calledAt: "desc" },
            take: 500,
        });
    }

    async hasAnyForEmployee(employeeId: number): Promise<boolean> {
        const found = await prisma.switchboardCall.findFirst({
            where: { employeeId },
            select: { id: true },
        });
        return found !== null;
    }

    /** Menü rozeti (resepsiyon): geri dönüş bekleyen aramalar */
    countPending(): Promise<number> {
        return prisma.switchboardCall.count({ where: pendingCallback });
    }

    /** Menü rozeti (çalışan): kendisine düşen, geri dönülmemiş aramalar */
    countPendingForEmployee(employeeId: number): Promise<number> {
        return prisma.switchboardCall.count({ where: { employeeId, ...pendingCallback } });
    }

    async markSeen(employeeId: number): Promise<void> {
        await prisma.switchboardCall.updateMany({
            where: { employeeId, ...pendingCallback, employeeSeenAt: null },
            data: { employeeSeenAt: new Date() },
        });
    }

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

    /** Firma kaydı: birleştirilmiş kopyaysa asıl firma döner */
    async findCustomer(id: number): Promise<{ id: number; name: string } | null> {
        const customer = await prisma.customer.findUnique({
            where: { id },
            select: { id: true, name: true, mergedIntoId: true },
        });
        if (!customer) return null;
        if (customer.mergedIntoId) {
            return prisma.customer.findUnique({
                where: { id: customer.mergedIntoId },
                select: { id: true, name: true },
            });
        }
        return { id: customer.id, name: customer.name };
    }
}