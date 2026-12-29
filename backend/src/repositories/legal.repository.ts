import type { Prisma } from "../generated/prisma/client.js";

import { prisma } from "../config/env.js";
import type { LegalActor } from "../types/legal.js";
import { debtDetailInclude } from "./legal-debt.repository.js";

/*
 * Hukuk Takip veritabanı işlemleri. Kaldırılan kayıtlar (deletedAt dolu) gelmez.
 *
 * Görme kuralı burada uygulanır: davaya ve alt kayıtlarına erişen her sorgu
 * caseScope(actor) koşulunu taşır. "Herkesinki" izni olmayan kişi yalnızca
 * avukat olarak seçildiği davaları görür.
 *
 * Özel dosyalar (isPrivate) ayrıdır: olağan sorgular onları hiç getirmez, Hukuki
 * Dosyalar izinleri de açmaz. Yalnızca Özel Dosyalar uçları (actor.isPrivate) getirir; orada da
 * "tümü" izni olmayan kişi yalnızca muhatabı ya da avukatı olduğu dosyayı görür.
 */

export function caseScope(actor: LegalActor): Prisma.LegalCaseWhereInput {
    const base = { deletedAt: null, isPrivate: actor.isPrivate ?? false };
    if (actor.viewAll) return base;
    const asLawyer = { lawyer: { userId: actor.id } };
    return base.isPrivate
        ? { ...base, OR: [{ personId: actor.id }, asLawyer] }
        : { ...base, ...asLawyer };
}

const live = { where: { deletedAt: null } } as const;

const lawyerUserSelect = {
    id: true,
    firstName: true,
    lastName: true,
    email: true,
    phone: true,
    isActive: true,
    profile: { select: { jobTitle: { select: { nameTr: true } } } },
} satisfies Prisma.UserSelect;

const caseInclude = {
    company: { select: { id: true, name: true } },
    person: { select: { id: true, firstName: true, lastName: true } },
    lawyer: { select: { id: true, userId: true, name: true, user: { select: { firstName: true, lastName: true } } } },
    notes: { ...live, orderBy: [{ date: "desc" }, { id: "desc" }], take: 1 },
    hearings: { ...live, orderBy: [{ date: "asc" }, { time: "asc" }, { id: "asc" }] },
    deadlines: { ...live, orderBy: [{ dueDate: "asc" }, { id: "asc" }] },
} satisfies Prisma.LegalCaseInclude;

const caseDetailInclude = {
    ...caseInclude,
    notes: { ...live, orderBy: [{ date: "desc" }, { id: "desc" }] },
    expenses: { ...live, orderBy: [{ date: "desc" }, { id: "desc" }] },
    documents: { ...live, orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
    debt: { include: debtDetailInclude },
} satisfies Prisma.LegalCaseInclude;

const lawyerInclude = {
    user: { select: lawyerUserSelect },
    companies: { select: { companyId: true } },
    _count: { select: { cases: { where: { deletedAt: null, isPrivate: false } } } },
} satisfies Prisma.LegalLawyerInclude;

export type LegalCaseRow = Prisma.LegalCaseGetPayload<{ include: typeof caseInclude }>;
export type LegalCaseDetailRow = Prisma.LegalCaseGetPayload<{ include: typeof caseDetailInclude }>;
export type LegalLawyerRow = Prisma.LegalLawyerGetPayload<{ include: typeof lawyerInclude }>;
export type LegalLawyerUser = NonNullable<LegalLawyerRow["user"]>;

export class LegalRepository {
    /* ------------------------------- Firmalar ------------------------------- */

    /** all değilse yalnızca görebildiği dosyaların firmaları */
    listCompanies(actor: LegalActor, all: boolean) {
        const scope = caseScope(actor);
        return prisma.groupCompany.findMany({
            where: all
                ? { isActive: true }
                : { legalCases: { some: scope } },
            select: {
                id: true,
                name: true,
                parentId: true,
                _count: { select: { legalCases: { where: scope } } },
            },
            orderBy: { name: "asc" },
        });
    }

    findCompany(id: number) {
        return prisma.groupCompany.findUnique({
            where: { id },
            select: { id: true, name: true, parentId: true, isActive: true, _count: { select: { children: true } } },
        });
    }

    createCompany(data: { name: string; parentId: number | null }) {
        return prisma.groupCompany.create({ data });
    }

    updateCompany(id: number, data: { name?: string; parentId?: number | null }) {
        return prisma.groupCompany.update({ where: { id }, data });
    }

    countActiveCompanies(ids: number[]) {
        return prisma.groupCompany.count({ where: { id: { in: ids }, isActive: true } });
    }

    /* ------------------------------- Avukatlar ------------------------------ */

    /**
     * Unvanında "Avukat" geçen aktif kişilerden kaydı olmayanlara kayıt açar.
     * Aynı anda iki istek gelse de userId tekil olduğu için çift kayıt oluşmaz.
     */
    async syncLawyersFromTitles(): Promise<void> {
        const missing = await prisma.user.findMany({
            where: {
                isActive: true,
                legalLawyer: { is: null },
                profile: { is: { jobTitle: { is: { nameTr: { contains: "avukat", mode: "insensitive" } } } } },
            },
            select: { id: true },
        });
        if (missing.length === 0) return;
        await prisma.legalLawyer.createMany({
            data: missing.map((user) => ({ userId: user.id })),
            skipDuplicates: true,
        });
    }

    listLawyers(actor: LegalActor) {
        return prisma.legalLawyer.findMany({
            where: actor.viewAll ? {} : { userId: actor.id },
            include: lawyerInclude,
            orderBy: { id: "asc" },
        });
    }

    findLawyer(id: number) {
        return prisma.legalLawyer.findUnique({ where: { id }, include: lawyerInclude });
    }

    findLawyerByUser(userId: number) {
        return prisma.legalLawyer.findUnique({ where: { userId }, select: { id: true } });
    }

    /** Elle eklenebilecek kişiler: aktif ve listede olmayanlar */
    listCandidates() {
        return prisma.user.findMany({
            where: {
                isActive: true,
                OR: [{ legalLawyer: { is: null } }, { legalLawyer: { is: { isActive: false } } }],
            },
            select: lawyerUserSelect,
            orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
        });
    }

    listActiveUsers() {
        return prisma.user.findMany({
            where: { isActive: true },
            select: { id: true, firstName: true, lastName: true },
            orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
        });
    }

    findActiveUser(id: number) {
        return prisma.user.findFirst({ where: { id, isActive: true }, select: { id: true } });
    }

    createLawyer(data: Prisma.LegalLawyerUncheckedCreateInput, companyIds: number[]) {
        return prisma.legalLawyer.create({
            data: { ...data, companies: { create: companyIds.map((companyId) => ({ companyId })) } },
            include: lawyerInclude,
        });
    }

    /** companyIds verilirse avukatın firmaları tamamen onunla değişir */
    updateLawyer(id: number, data: Prisma.LegalLawyerUncheckedUpdateInput, companyIds?: number[]) {
        return prisma.legalLawyer.update({
            where: { id },
            data: {
                ...data,
                ...(companyIds && {
                    companies: { deleteMany: {}, create: companyIds.map((companyId) => ({ companyId })) },
                }),
            },
            include: lawyerInclude,
        });
    }

    /* -------------------------------- Davalar ------------------------------- */

    listCases(actor: LegalActor, ids?: number[]) {
        return prisma.legalCase.findMany({
            where: { ...caseScope(actor), ...(ids && { id: { in: ids } }) },
            include: caseInclude,
            orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        });
    }

    findCase(actor: LegalActor, id: number) {
        return prisma.legalCase.findFirst({
            where: { ...caseScope(actor), id },
            include: caseDetailInclude,
        });
    }

    async createCase(data: Prisma.LegalCaseUncheckedCreateInput): Promise<number> {
        return (await prisma.legalCase.create({ data, select: { id: true } })).id;
    }

    /** Hepsi birlikte eklenir. Liste yeniden eskiye sıralı: Excel'in ilk satırı en son eklenir */
    async createCases(rows: Prisma.LegalCaseUncheckedCreateInput[]): Promise<number> {
        await prisma.$transaction(
            async (tx) => {
                for (const data of rows) await tx.legalCase.create({ data, select: { id: true } });
            },
            { timeout: 60_000 },
        );
        return rows.length;
    }

    /** Aynı dosyanın ikinci kez eklenmemesi için birim ve dosya numaraları */
    listCaseNumbers() {
        return prisma.legalCase.findMany({
            where: { deletedAt: null, isPrivate: false, fileNo: { not: null } },
            select: { id: true, court: true, fileNo: true, counterparty: true, debtId: true },
        });
    }

    async updateCase(id: number, data: Prisma.LegalCaseUncheckedUpdateInput): Promise<void> {
        await prisma.legalCase.update({ where: { id }, data });
    }

    /* --------------------------- Dava alt kayıtları -------------------------- */

    findNote(actor: LegalActor, id: number) {
        return prisma.legalCaseNote.findFirst({ where: { id, deletedAt: null, legalCase: caseScope(actor) } });
    }
    createNote(data: Prisma.LegalCaseNoteUncheckedCreateInput) {
        return prisma.legalCaseNote.create({ data });
    }
    updateNote(id: number, data: Prisma.LegalCaseNoteUncheckedUpdateInput) {
        return prisma.legalCaseNote.update({ where: { id }, data });
    }

    findHearing(actor: LegalActor, id: number) {
        return prisma.legalHearing.findFirst({ where: { id, deletedAt: null, legalCase: caseScope(actor) } });
    }
    createHearing(data: Prisma.LegalHearingUncheckedCreateInput) {
        return prisma.legalHearing.create({ data });
    }
    updateHearing(id: number, data: Prisma.LegalHearingUncheckedUpdateInput) {
        return prisma.legalHearing.update({ where: { id }, data });
    }

    findDeadline(actor: LegalActor, id: number) {
        return prisma.legalDeadline.findFirst({ where: { id, deletedAt: null, legalCase: caseScope(actor) } });
    }
    createDeadline(data: Prisma.LegalDeadlineUncheckedCreateInput) {
        return prisma.legalDeadline.create({ data });
    }
    updateDeadline(id: number, data: Prisma.LegalDeadlineUncheckedUpdateInput) {
        return prisma.legalDeadline.update({ where: { id }, data });
    }

    findExpense(actor: LegalActor, id: number) {
        return prisma.legalExpense.findFirst({ where: { id, deletedAt: null, legalCase: caseScope(actor) } });
    }
    createExpense(data: Prisma.LegalExpenseUncheckedCreateInput) {
        return prisma.legalExpense.create({ data });
    }
    updateExpense(id: number, data: Prisma.LegalExpenseUncheckedUpdateInput) {
        return prisma.legalExpense.update({ where: { id }, data });
    }

    findDocument(actor: LegalActor, id: number) {
        return prisma.legalDocument.findFirst({
            where: { id, deletedAt: null, legalCase: caseScope(actor) },
        });
    }
    createDocument(data: Prisma.LegalDocumentUncheckedCreateInput) {
        return prisma.legalDocument.create({ data });
    }
    updateDocument(id: number, data: Prisma.LegalDocumentUncheckedUpdateInput) {
        return prisma.legalDocument.update({ where: { id }, data });
    }
}
