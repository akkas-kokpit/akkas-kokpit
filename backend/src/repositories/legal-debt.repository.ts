import type { Prisma } from "../generated/prisma/client.js";

import { prisma } from "../config/env.js";
import { companyKey } from "../services/customer-registry.js";
import type { LegalActor } from "../types/legal.js";
import { normalizeSearch } from "../utils/customer-search.js";

/*
 * Alacak Takibi veritabanı işlemleri. Kaldırılan kayıtlar (deletedAt dolu) gelmez.
 * İzni rota arar; izni olan bütün alacakları görür (controller viewAll: true gönderir).
 */

export function debtScope(actor: LegalActor): Prisma.LegalDebtWhereInput {
    return actor.viewAll ? { deletedAt: null } : { deletedAt: null, lawyer: { userId: actor.id } };
}

const live = { where: { deletedAt: null } } as const;
const person = { select: { id: true, firstName: true, lastName: true } } as const;

const debtInclude = {
    company: { select: { id: true, name: true } },
    lawyer: { select: { id: true, name: true, user: { select: { firstName: true, lastName: true } } } },
    collector: person,
    steps: { ...live, orderBy: { id: "asc" } },
    payments: { ...live, orderBy: [{ date: "desc" }, { id: "desc" }] },
    notes: { ...live, orderBy: [{ date: "desc" }, { id: "desc" }], take: 1 },
    cases: { ...live, select: { id: true }, take: 1 },
} satisfies Prisma.LegalDebtInclude;

export const debtDetailInclude = {
    ...debtInclude,
    notes: { ...live, orderBy: [{ date: "desc" }, { id: "desc" }] },
    documents: { ...live, orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
} satisfies Prisma.LegalDebtInclude;

/** Excel çıktısında bütün notlar gerekir */
const debtExportInclude = { ...debtInclude, notes: debtDetailInclude.notes } satisfies Prisma.LegalDebtInclude;

export type LegalDebtRow = Prisma.LegalDebtGetPayload<{ include: typeof debtInclude }>;
export type LegalDebtDetailRow = Prisma.LegalDebtGetPayload<{ include: typeof debtDetailInclude }>;
export type LegalDebtExportRow = Prisma.LegalDebtGetPayload<{ include: typeof debtExportInclude }>;

const customerSelect = {
    id: true,
    name: true,
    units: true,
    /** Yalnızca sıralama için: daha önce görüşülen firma öne gelir */
    contacts: { select: { id: true }, take: 1 },
} satisfies Prisma.CustomerSelect;
export type LegalDebtCustomerRow = Prisma.CustomerGetPayload<{ select: typeof customerSelect }>;

export class LegalDebtRepository {
    list(actor: LegalActor) {
        return prisma.legalDebt.findMany({
            where: debtScope(actor),
            include: debtInclude,
            orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        });
    }

    listForExport(actor: LegalActor, ids: number[]) {
        return prisma.legalDebt.findMany({
            where: { ...debtScope(actor), id: { in: ids } },
            include: debtExportInclude,
        });
    }

    find(actor: LegalActor, id: number) {
        return prisma.legalDebt.findFirst({ where: { ...debtScope(actor), id }, include: debtDetailInclude });
    }

    async create(data: Prisma.LegalDebtUncheckedCreateInput): Promise<number> {
        return (await prisma.legalDebt.create({ data, select: { id: true } })).id;
    }

    /** Excel'den: ya hepsi yazılır ya hiçbiri */
    async createMany(items: Prisma.LegalDebtUncheckedCreateInput[]): Promise<number> {
        await prisma.$transaction(
            async (tx) => {
                for (const data of items) await tx.legalDebt.create({ data, select: { id: true } });
            },
            { timeout: 60_000 },
        );
        return items.length;
    }

    async update(id: number, data: Prisma.LegalDebtUncheckedUpdateInput): Promise<void> {
        await prisma.legalDebt.update({ where: { id }, data });
    }

    /**
     * Hukuki dosyaya aktarma: dosya, notları, belgeleri ve aşama birlikte yazılır ya da
     * hiçbiri yazılmaz. target sayıysa veriler o dosyaya eklenir, değilse yeni dosya açılır.
     */
    async transfer(
        debtId: number,
        target: number | Prisma.LegalCaseUncheckedCreateInput,
        caseData: Prisma.LegalCaseUncheckedUpdateInput,
        rows: {
            notes: Omit<Prisma.LegalCaseNoteUncheckedCreateInput, "caseId">[];
            documents: Omit<Prisma.LegalDocumentUncheckedCreateInput, "caseId">[];
        },
        step: { date: Date; fileNo: string | null; note: string | null; createdById: number },
    ): Promise<number> {
        return prisma.$transaction(async (tx) => {
            const caseId =
                typeof target === "number"
                    ? target
                    : (await tx.legalCase.create({ data: target, select: { id: true } })).id;
            await tx.legalCase.update({ where: { id: caseId }, data: { ...caseData, debtId } });
            await tx.legalCaseNote.createMany({ data: rows.notes.map((row) => ({ ...row, caseId })) });
            await tx.legalDocument.createMany({ data: rows.documents.map((row) => ({ ...row, caseId })) });
            await tx.legalDebt.update({
                where: { id: debtId },
                data: {
                    stage: "TRANSFERRED",
                    updatedById: step.createdById,
                    steps: { create: { stage: "TRANSFERRED", ...step } },
                },
            });
            return caseId;
        });
    }

    /** Aktarma geri alınınca bağ kopar, hukuki dosya kalır */
    async unlinkCases(debtId: number): Promise<void> {
        await prisma.legalCase.updateMany({ where: { debtId, deletedAt: null }, data: { debtId: null } });
    }

    /** İhtar aşamasının tarihi, formdaki "gönderildiği tarih" ile aynı kalır */
    async setNoticeStepDate(debtId: number, date: Date | null, updatedById: number): Promise<void> {
        await prisma.legalDebtStep.updateMany({
            where: { debtId, stage: "NOTICE", deletedAt: null },
            data: { date, updatedById },
        });
    }

    /* ------------------------------- Seçenekler ------------------------------ */

    listCompanies() {
        return prisma.groupCompany.findMany({
            where: { isActive: true },
            select: { id: true, name: true },
            orderBy: { name: "asc" },
        });
    }

    listActiveUsers() {
        return prisma.user.findMany({
            where: { isActive: true },
            ...person,
            orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
        });
    }

    countActiveUser(id: number) {
        return prisma.user.count({ where: { id, isActive: true } });
    }

    countCustomer(id: number) {
        return prisma.customer.count({ where: { id } });
    }

    findCustomer(id: number) {
        return prisma.customer.findFirst({ where: { id, isActive: true }, select: { name: true } });
    }

    /** Müşteri listesi: ziyaret raporundaki firma önerisiyle aynı kayıtlar (customer.routes.ts → searchRegistry) */
    searchCustomers(query: string) {
        const words = normalizeSearch(query).split(" ").filter(Boolean).slice(0, 6);
        return prisma.customer.findMany({
            where: {
                isActive: true,
                mergedIntoId: null,
                AND: words.map((word) => ({ searchText: { contains: word } })),
            },
            select: customerSelect,
            orderBy: { name: "asc" },
            take: 100,
        });
    }

    /** Ünvanı (LTD. ŞTİ. gibi ekler dışında) aynı olan müşteriler */
    async customersNamed(name: string) {
        const key = companyKey(name);
        if (key.length < 3) return [];
        const rows = await prisma.customer.findMany({
            where: {
                isActive: true,
                mergedIntoId: null,
                AND: key.split(" ").map((word) => ({ searchText: { contains: word } })),
            },
            select: customerSelect,
            take: 200,
        });
        return rows.filter((row) => companyKey(row.name) === key);
    }

    /** Excel ön izlemesi: kayıtlı dosyaların borçluları */
    listDebtors() {
        return prisma.legalDebt.findMany({
            where: { deletedAt: null },
            select: { companyId: true, debtorName: true },
        });
    }

    /* ------------------------------ Alt kayıtlar ------------------------------ */

    findStep(id: number) {
        return prisma.legalDebtStep.findFirst({ where: { id, deletedAt: null, debt: { deletedAt: null } } });
    }
    updateStep(id: number, data: Prisma.LegalDebtStepUncheckedUpdateInput) {
        return prisma.legalDebtStep.update({ where: { id }, data });
    }

    findPayment(id: number) {
        return prisma.legalDebtPayment.findFirst({ where: { id, deletedAt: null, debt: { deletedAt: null } } });
    }
    updatePayment(id: number, data: Prisma.LegalDebtPaymentUncheckedUpdateInput) {
        return prisma.legalDebtPayment.update({ where: { id }, data });
    }

    findNote(id: number) {
        return prisma.legalDebtNote.findFirst({ where: { id, deletedAt: null, debt: { deletedAt: null } } });
    }
    updateNote(id: number, data: Prisma.LegalDebtNoteUncheckedUpdateInput) {
        return prisma.legalDebtNote.update({ where: { id }, data });
    }

    findDocument(actor: LegalActor, id: number) {
        return prisma.legalDebtDocument.findFirst({ where: { id, deletedAt: null, debt: debtScope(actor) } });
    }
    updateDocument(id: number, data: Prisma.LegalDebtDocumentUncheckedUpdateInput) {
        return prisma.legalDebtDocument.update({ where: { id }, data });
    }
}
