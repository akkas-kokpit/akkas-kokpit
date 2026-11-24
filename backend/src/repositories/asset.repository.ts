import type {
    AssetStatus,
    Prisma,
} from "../generated/prisma/client.js";

import { prisma } from "../config/env.js";

const personSelect = {
    id: true,
    firstName: true,
    lastName: true,
} satisfies Prisma.UserSelect;

const assetRefSelect = {
    id: true,
    brand: true,
    modelName: true,
} satisfies Prisma.AssetSelect;

/**
 * Liste için: kategori, şu an kimde olduğu ve son zimmet / iade hareketi.
 * Son hareket, zimmetteki cihazda geçerli zimmeti (tutanak, değişim);
 * depodaki cihazda son kullananı verir.
 */
const listInclude = {
    category: { select: { id: true, name: true } },
    operator: { select: { id: true, name: true } },
    user: { select: personSelect },
    events: {
        where: { type: { in: ["ASSIGNED", "RETURNED", "DISPOSED"] } },
        orderBy: [{ date: "desc" }, { id: "desc" }],
        take: 1,
        include: {
            user: { select: personSelect },
            relatedAsset: { select: assetRefSelect },
        },
    },
} satisfies Prisma.AssetInclude;

const eventInclude = {
    user: { select: personSelect },
    actor: { select: personSelect },
    relatedAsset: { select: assetRefSelect },
} satisfies Prisma.AssetEventInclude;


/** Kişi kartı için: hareket ve ilgili cihazın özeti */
const personEventInclude = {
    asset: {
        select: {
            id: true,
            brand: true,
            modelName: true,
            serialNumber: true,
            status: true,
            userId: true,
            assignedAt: true,
            category: { select: { id: true, name: true } },
        },
    },
    relatedAsset: { select: assetRefSelect },
} satisfies Prisma.AssetEventInclude;

export type PersonAssetEventRow = Prisma.AssetEventGetPayload<{ include: typeof personEventInclude }>;

export type AssetListRow = Prisma.AssetGetPayload<{ include: typeof listInclude }>;
export type AssetEventRow = Prisma.AssetEventGetPayload<{ include: typeof eventInclude }>;
export type AssetDetailRow = AssetListRow & { history: AssetEventRow[] };

/** Bir harekete eklenecek kayıt (assetId repository'de doldurulur) */
export type AssetEventData = Omit<Prisma.AssetEventUncheckedCreateInput, "assetId">;

/**
 * Değişim: arızalı iade edilen cihazın son iade hareketine
 * "yerine şu cihaz verildi" bağlantısını yazar.
 */
async function linkReplacement(
    tx: Prisma.TransactionClient,
    replacedAssetId: number,
    newAssetId: number,
): Promise<void> {
    const lastReturn = await tx.assetEvent.findFirst({
        where: { assetId: replacedAssetId, type: "RETURNED" },
        orderBy: [{ date: "desc" }, { id: "desc" }],
        select: { id: true },
    });
    if (lastReturn) {
        await tx.assetEvent.update({
            where: { id: lastReturn.id },
            data: { relatedAssetId: newAssetId },
        });
    }
}

export class AssetRepository {
    /* ----------------------------- Kategoriler ----------------------------- */

    async findCategories() {
        return prisma.assetCategory.findMany({
            where: { isActive: true },
            orderBy: { name: "asc" },
            select: { id: true, name: true },
        });
    }

    async findCategoryById(id: number) {
        return prisma.assetCategory.findUnique({ where: { id } });
    }

    /** Büyük/küçük harf farkı gözetmeden aynı adlı kategori */
    async findCategoryByName(name: string) {
        return prisma.assetCategory.findFirst({
            where: { name: { equals: name, mode: "insensitive" } },
        });
    }

    async createCategory(name: string) {
        return prisma.assetCategory.create({
            data: { name },
            select: { id: true, name: true },
        });
    }

    async reactivateCategory(id: number) {
        return prisma.assetCategory.update({
            where: { id },
            data: { isActive: true },
            select: { id: true, name: true },
        });
    }

    /* ------------------------------ Operatörler ----------------------------- */

    async findPhoneOperators() {
        return prisma.phoneOperator.findMany({
            where: { isActive: true },
            orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
            select: { id: true, name: true },
        });
    }

    async findPhoneOperatorById(id: number) {
        return prisma.phoneOperator.findUnique({ where: { id } });
    }

    /* ------------------------------- Cihazlar ------------------------------ */

    async findAll(): Promise<AssetListRow[]> {
        return prisma.asset.findMany({
            include: listInclude,
            orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        });
    }

    async findById(id: number): Promise<AssetDetailRow | null> {
        const asset = await prisma.asset.findUnique({
            where: { id },
            include: listInclude,
        });
        if (!asset) return null;

        const history = await prisma.assetEvent.findMany({
            where: { assetId: id },
            orderBy: [{ date: "desc" }, { id: "desc" }],
            include: eventInclude,
        });

        return { ...asset, history };
    }


    /** Kişi kartı: personelin tüm zimmet ve iade hareketleri (eskiden yeniye) */
    async findPersonEvents(userId: number): Promise<PersonAssetEventRow[]> {
        return prisma.assetEvent.findMany({
            where: { userId, type: { in: ["ASSIGNED", "RETURNED"] } },
            orderBy: [{ assetId: "asc" }, { date: "asc" }, { id: "asc" }],
            include: personEventInclude,
        });
    }

    /** Durum ve tarih kontrolleri için yalın kayıt */
    async findPlain(id: number) {
        return prisma.asset.findUnique({ where: { id } });
    }

    /** Aynı seri numarası başka bir cihazda var mı? (büyük/küçük harf fark etmez) */
    async findBySerialNumber(serialNumber: string, exceptId?: number) {
        return prisma.asset.findFirst({
            where: {
                serialNumber: { equals: serialNumber, mode: "insensitive" },
                ...(exceptId ? { id: { not: exceptId } } : {}),
            },
            select: { id: true, brand: true, modelName: true },
        });
    }

    /** Cihazın en son hareketinin tarihi (yeni hareket bundan önce olamaz) */
    async findLastEventDate(assetId: number): Promise<Date | null> {
        const last = await prisma.assetEvent.findFirst({
            where: { assetId },
            orderBy: [{ date: "desc" }, { id: "desc" }],
            select: { date: true },
        });
        return last?.date ?? null;
    }

    /** Geçerli zimmet hareketi: cihaz zimmetteyken en son "zimmetlendi" kaydı */
    async findCurrentAssignmentEvent(assetId: number) {
        return prisma.assetEvent.findFirst({
            where: { assetId, type: "ASSIGNED" },
            orderBy: [{ date: "desc" }, { id: "desc" }],
        });
    }

    /** Geçerli zimmetten önceki son hareketin tarihi ("eklendi" kaydı hariç) */
    async findDateBeforeEvent(assetId: number, eventId: number): Promise<Date | null> {
        const event = await prisma.assetEvent.findFirst({
            where: { assetId, id: { lt: eventId }, type: { not: "CREATED" } },
            orderBy: [{ date: "desc" }, { id: "desc" }],
            select: { date: true },
        });
        return event?.date ?? null;
    }

    async findUser(id: number) {
        return prisma.user.findUnique({
            where: { id },
            select: { ...personSelect, isActive: true },
        });
    }

    /**
     * Yeni cihaz ve ilk hareketleri tek işlemde.
     * replacesAssetId: bu cihaz arızalı bir cihazın yerine veriliyorsa o cihaz.
     */
    async create(
        data: Prisma.AssetUncheckedCreateInput,
        events: AssetEventData[],
        replacesAssetId: number | null,
    ): Promise<number> {
        return prisma.$transaction(async (tx) => {
            const asset = await tx.asset.create({ data, select: { id: true } });

            for (const event of events) {
                await tx.assetEvent.create({
                    data: { ...event, assetId: asset.id },
                });
            }

            if (replacesAssetId) await linkReplacement(tx, replacesAssetId, asset.id);

            return asset.id;
        });
    }

    /** Cihaz bilgilerini günceller; zimmet tarihi değiştiyse zimmet hareketini de. */
    async update(
        id: number,
        data: Prisma.AssetUncheckedUpdateInput,
        assignmentEvent?: { id: number; date: Date },
    ): Promise<void> {
        await prisma.$transaction(async (tx) => {
            await tx.asset.update({ where: { id }, data });
            if (assignmentEvent) {
                await tx.assetEvent.update({
                    where: { id: assignmentEvent.id },
                    data: { date: assignmentEvent.date },
                });
                // Cihaz zimmetle birlikte eklendiyse "eklendi" kaydı zimmetten sonraya düşmesin
                await tx.assetEvent.updateMany({
                    where: { assetId: id, type: "CREATED", date: { gt: assignmentEvent.date } },
                    data: { date: assignmentEvent.date },
                });
            }
        });
    }

    /**
     * Durum değişikliği ve hareket kaydı tek işlemde.
     * replacesAssetId: zimmette, cihaz arızalı bir cihazın yerine veriliyorsa o cihaz.
     * Cihaz bu arada başka biri tarafından değiştirildiyse (durumu "from"
     * listesinde değilse) hiçbir şey yazılmaz ve false döner.
     */
    async transition(
        id: number,
        from: AssetStatus[],
        data: Prisma.AssetUncheckedUpdateManyInput,
        event: AssetEventData,
        replacesAssetId: number | null = null,
    ): Promise<boolean> {
        return prisma.$transaction(async (tx) => {
            const { count } = await tx.asset.updateMany({
                where: { id, status: { in: from } },
                data,
            });
            if (count === 0) return false;

            await tx.assetEvent.create({ data: { ...event, assetId: id } });
            if (replacesAssetId) await linkReplacement(tx, replacesAssetId, id);
            return true;
        });
    }

    /* ------------------- Kişi kartıyla eşleme (telefon hattı) ------------------- */

    /**
     * Zimmetlenen hattı kişinin kartına yazar:
     * DESK → kişi kartındaki dahili, MOBILE → şirket cebi (User.phone).
     */
    async setPersonLine(kind: "DESK" | "MOBILE", userId: number, value: string): Promise<void> {
        if (kind === "DESK") {
            await prisma.personnelProfile.upsert({
                where: { userId },
                create: { userId, extension: value },
                update: { extension: value },
            });
            return;
        }
        await prisma.user.update({ where: { id: userId }, data: { phone: value } });
    }

    /**
     * İadede kişinin kartından hattı siler; yalnızca kartta hâlâ bu numara
     * yazıyorsa (arada elle başka numara girildiyse ona dokunmaz).
     */
    async clearPersonLine(kind: "DESK" | "MOBILE", userId: number, values: string[]): Promise<void> {
        if (kind === "DESK") {
            await prisma.personnelProfile.updateMany({
                where: { userId, extension: { in: values } },
                data: { extension: null },
            });
            return;
        }
        await prisma.user.updateMany({
            where: { id: userId, phone: { in: values } },
            data: { phone: null },
        });
    }

    /* ------------------------------ Tutanaklar ----------------------------- */

    async findEvent(assetId: number, eventId: number) {
        return prisma.assetEvent.findFirst({
            where: { id: eventId, assetId },
        });
    }

    async setEventReport(
        eventId: number,
        reportFileName: string,
        reportFilePath: string,
    ): Promise<void> {
        await prisma.assetEvent.update({
            where: { id: eventId },
            data: { reportFileName, reportFilePath },
        });
    }
}