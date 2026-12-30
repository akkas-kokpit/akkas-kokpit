import { access } from "node:fs/promises";

import { AppError } from "../errors/app-error.js";
import type {
    LegalCaseDetailRow,
    LegalCaseRow,
    LegalLawyerRow,
    LegalLawyerUser,
    LegalRepository,
} from "../repositories/legal.repository.js";
import type {
    CreateLegalCaseInput,
    CreateLegalCompanyInput,
    CreateLegalLawyerInput,
    LegalCaseImportRow,
    LegalDeadlineInput,
    LegalDocumentTypeValue,
    LegalExpenseInput,
    LegalHearingInput,
    LegalNoteInput,
    UpdateLegalCaseInput,
    UpdateLegalCompanyInput,
    UpdateLegalLawyerInput,
} from "../schemas/legal.schema.js";
import type {
    LegalActor,
    LegalCandidateItem,
    LegalCaseDetail,
    LegalCaseItem,
    LegalCasePreview,
    LegalCaseStatus,
    LegalCompanyItem,
    LegalFile,
    LegalLawyerItem,
    LegalPrivateOptions,
} from "../types/legal.js";
import { normalizeSearch } from "../utils/customer-search.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { toDateString, toDateStringOrNull, toDbDate, todayString } from "../utils/isg-tracking-dates.js";
import { parseLegalCaseWorkbook } from "../utils/legal-case-import.js";
import { buildLegalCasesWorkbook } from "../utils/legal-excel.js";
import { legalFilePath, legalMimeFor, removeLegalFile } from "../utils/legal-storage.js";
import { isUniqueConstraintError } from "../utils/prisma-errors.js";
import { cleanFileName, isInlineViewable } from "../utils/report-storage.js";
import { companyKey } from "./customer-registry.js";
import { toDebtDetail } from "./legal-debt.service.js";
import { LegalReportActivityService } from "./legal-report-activity.service.js";

/* ------------------------------ Yardımcılar ------------------------------ */

/** undefined = dokunma, boş metin = null */
function text(value: string | null | undefined): string | null | undefined {
    if (value === undefined) return undefined;
    const trimmed = value?.trim() ?? "";
    return trimmed === "" ? null : trimmed;
}

function dbDate(value: string | null | undefined): Date | null | undefined {
    if (value === undefined) return undefined;
    return value === null ? null : toDbDate(value);
}

function notFound(message: string): AppError {
    return new AppError(message, { statusCode: HTTP_STATUS.NOT_FOUND, code: "LEGAL_NOT_FOUND" });
}

function invalid(message: string, code: string): AppError {
    return new AppError(message, { statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, code });
}

/** Sonuç yalnızca bu durumlarda girilir */
const STATUSES_WITH_OUTCOME: readonly LegalCaseStatus[] = ["DECIDED", "FINALIZED", "CLOSED"];

function fullName(person: { firstName: string; lastName: string }): string {
    return `${person.firstName} ${person.lastName}`.trim();
}

function titleOf(user: LegalLawyerUser): string | null {
    return user.profile?.jobTitle?.nameTr ?? null;
}

/** Repository'deki ILIKE '%avukat%' ile aynı kural (İ/I farkı "avukat"ta yok) */
function isLawyerTitle(title: string | null): boolean {
    return title?.toLowerCase().includes("avukat") ?? false;
}

/* -------------------------------- Dönüşüm -------------------------------- */

function toLawyer(row: LegalLawyerRow): LegalLawyerItem {
    const title = row.user ? titleOf(row.user) : null;
    return {
        id: row.id,
        userId: row.userId,
        name: row.user ? fullName(row.user) : (row.name ?? ""),
        title,
        phone: row.user ? row.user.phone : row.phone,
        email: row.user ? row.user.email : row.email,
        barNo: row.barNo,
        powerOfAttorneyEnd: toDateStringOrNull(row.powerOfAttorneyEnd),
        automatic: !row.addedManually,
        isActive: row.isActive,
        selectable:
            row.isActive && (row.user ? row.user.isActive && (row.addedManually || isLawyerTitle(title)) : true),
        companyIds: row.companies.map((item) => item.companyId),
        caseCount: row._count.cases,
    };
}

function toCase(row: LegalCaseRow | LegalCaseDetailRow, today = todayString()): LegalCaseItem {
    const next = row.hearings.find((item) => toDateString(item.date) >= today && !item.result);
    const deadline = row.deadlines.find((item) => !item.isCompleted);
    const note = row.notes[0];
    return {
        id: row.id,
        company: row.company,
        clientName: row.clientName,
        customerId: row.customerId,
        isPrivate: row.isPrivate,
        person: row.person && { id: row.person.id, name: fullName(row.person) },
        lawyer: row.lawyer
            ? { id: row.lawyer.id, name: row.lawyer.user ? fullName(row.lawyer.user) : (row.lawyer.name ?? "") }
            : null,
        type: row.type,
        status: row.status,
        subject: row.subject,
        court: row.court,
        fileNo: row.fileNo,
        decisionNo: row.decisionNo,
        partyRole: row.partyRole,
        counterparty: row.counterparty,
        counterpartyLawyer: row.counterpartyLawyer,
        openedAt: toDateStringOrNull(row.openedAt),
        amount: row.amount === null ? null : Number(row.amount),
        paidAmount: row.paidAmount === null ? null : Number(row.paidAmount),
        paidAt: toDateStringOrNull(row.paidAt),
        followState: row.followState,
        isPassive: row.passiveAt !== null,
        risk: row.risk,
        outcome: row.outcome,
        description: row.description,
        lastNote: note ? { date: toDateString(note.date), text: note.text } : null,
        nextHearing: next ? { date: toDateString(next.date), time: next.time, room: next.room } : null,
        hearingsWithoutResult: row.hearings.filter((item) => toDateString(item.date) < today && !item.result).length,
        nextDeadline: deadline ? { title: deadline.title, dueDate: toDateString(deadline.dueDate) } : null,
        updatedAt: row.updatedAt.toISOString(),
    };
}

export function toCaseDetail(row: LegalCaseDetailRow): LegalCaseDetail {
    return {
        ...toCase(row),
        debt: row.debt && toDebtDetail(row.debt),
        notes: row.notes.map((item) => ({ id: item.id, date: toDateString(item.date), text: item.text })),
        hearings: row.hearings.map((item) => ({
            id: item.id,
            date: toDateString(item.date),
            time: item.time,
            room: item.room,
            result: item.result,
        })),
        deadlines: row.deadlines.map((item) => ({
            id: item.id,
            title: item.title,
            dueDate: toDateString(item.dueDate),
            isCompleted: item.isCompleted,
            note: item.note,
        })),
        expenses: row.expenses.map((item) => ({
            id: item.id,
            type: item.type,
            date: toDateString(item.date),
            amount: Number(item.amount),
            isPaid: item.isPaid,
            note: item.note,
        })),
        documents: row.documents.map((item) => ({
            id: item.id,
            type: item.type,
            fileName: item.fileName,
            mimeType: item.mimeType,
            size: item.size,
            uploadedAt: item.createdAt.toISOString(),
        })),
    };
}

/** Dosyayı birim ve dosya no birlikte tanımlar: aynı numara başka dairede de olabilir */
export function caseKey(item: { court: string | null; fileNo: string | null }): string | null {
    const fileNo = item.fileNo?.replace(/\s+/g, "").toLocaleLowerCase("tr") ?? "";
    return fileNo ? `${normalizeSearch(item.court ?? "")}|${fileNo}` : null;
}

/** Excel sekmesinin adından grup firması; emin olunamıyorsa boş, ekranda seçilir */
function guessOwners(sheets: string[], companies: { id: number; name: string }[]): LegalCasePreview["sheets"] {
    const words = (value: string) => normalizeSearch(value).split(" ").filter(Boolean);
    const guesses = sheets.map((name) => {
        const wanted = words(name);
        const exact = companies.filter((company) => normalizeSearch(company.name) === normalizeSearch(name));
        const similar = companies.filter((company) => wanted.every((word) => words(company.name).includes(word)));
        const found = exact.length ? exact : similar;
        return {
            name,
            companyId: found.length === 1 ? found[0]!.id : null,
            isClient: !companies.some((company) => words(company.name).some((word) => wanted.includes(word))),
        };
    });
    // İki sekme aynı firmaya benziyorsa hangisi olduğu kullanıcıya bırakılır
    const taken = (id: number | null) => guesses.filter((guess) => guess.companyId === id).length;
    return guesses.map((guess) => ({ ...guess, companyId: taken(guess.companyId) === 1 ? guess.companyId : null }));
}

/* --------------------------------- Servis -------------------------------- */

const PERSON_MESSAGE = "Dosya muhatabını firmalarımızdan ya da müşterilerden seçin.";

export class LegalService {
    constructor(
        private readonly repository: LegalRepository,
        private readonly reportActivity = new LegalReportActivityService(),
    ) {}

    /* ------------------------------- Firmalar ------------------------------- */

    async listCompanies(actor: LegalActor, all = actor.viewAll): Promise<LegalCompanyItem[]> {
        const rows = await this.repository.listCompanies(actor, all);
        return rows
            .map((row) => ({
                id: row.id,
                name: row.name,
                parentId: row.parentId,
                caseCount: row._count.legalCases,
            }))
            .sort((a, b) => a.name.localeCompare(b.name, "tr"));
    }

    async createCompany(input: CreateLegalCompanyInput): Promise<{ id: number; name: string }> {
        const parentId = input.parentId ?? null;
        if (parentId) await this.assertCanBeParent(parentId);
        try {
            const row = await this.repository.createCompany({ name: input.name.trim(), parentId });
            return { id: row.id, name: row.name };
        } catch (error) {
            throw this.duplicateCompany(error);
        }
    }

    async updateCompany(id: number, input: UpdateLegalCompanyInput): Promise<{ id: number; name: string }> {
        const current = await this.repository.findCompany(id);
        if (!current) throw notFound("Firma bulunamadı.");

        if (input.parentId) {
            if (input.parentId === id) throw invalid("Firma kendisinin alt firması olamaz.", "LEGAL_COMPANY_PARENT");
            if (current._count.children > 0) {
                throw invalid(
                    "Bu firmanın alt firmaları var; başka bir firmanın altına alınamaz.",
                    "LEGAL_COMPANY_PARENT",
                );
            }
            await this.assertCanBeParent(input.parentId);
        }

        try {
            const row = await this.repository.updateCompany(id, {
                name: input.name?.trim(),
                parentId: input.parentId,
            });
            return { id: row.id, name: row.name };
        } catch (error) {
            throw this.duplicateCompany(error);
        }
    }

    /** İki kademe: alt firma olan bir firma üst firma seçilemez */
    private async assertCanBeParent(id: number): Promise<void> {
        const parent = await this.repository.findCompany(id);
        if (!parent?.isActive) throw notFound("Üst firma bulunamadı.");
        if (parent.parentId) {
            throw invalid(`${parent.name} zaten bir alt firma; üst firma olarak seçilemez.`, "LEGAL_COMPANY_PARENT");
        }
    }

    private duplicateCompany(error: unknown): unknown {
        return isUniqueConstraintError(error)
            ? new AppError("Bu firma zaten kayıtlı.", {
                  statusCode: HTTP_STATUS.CONFLICT,
                  code: "COMPANY_ALREADY_EXISTS",
              })
            : error;
    }

    /* ------------------------------- Avukatlar ------------------------------ */

    async listLawyers(actor: LegalActor): Promise<LegalLawyerItem[]> {
        await this.repository.syncLawyersFromTitles();
        return (await this.repository.listLawyers(actor))
            .map(toLawyer)
            .sort((a, b) => a.name.localeCompare(b.name, "tr"));
    }

    /** Özel dosya formu: seçilebilecek avukatlar ve muhatap olabilecek grup firmaları */
    async privateOptions(actor: LegalActor): Promise<LegalPrivateOptions> {
        const [lawyers, companies] = await Promise.all([
            this.listLawyers({ ...actor, viewAll: true }),
            this.repository.listCompanies(actor, true),
        ]);
        return {
            companies: companies.map(({ id, name }) => ({ id, name })),
            lawyers: lawyers.map(({ id, name, selectable }) => ({ id, name, selectable })),
            ownLawyerId: lawyers.find((lawyer) => lawyer.userId === actor.id && lawyer.selectable)?.id ?? null,
            canChooseLawyer: actor.viewAll,
        };
    }

    async listCandidates(): Promise<LegalCandidateItem[]> {
        return (await this.repository.listCandidates()).map((user) => ({
            id: user.id,
            fullName: fullName(user),
            title: titleOf(user),
        }));
    }

    async createLawyer(actor: LegalActor, input: CreateLegalLawyerInput): Promise<LegalLawyerItem> {
        const companyIds = await this.checkedCompanyIds(input.companyIds ?? []);
        if (!(await this.repository.findActiveUser(input.userId))) throw notFound("Kişi bulunamadı ya da pasif.");
        const data = {
            barNo: text(input.barNo),
            powerOfAttorneyEnd: dbDate(input.powerOfAttorneyEnd),
            addedManually: true,
            updatedById: actor.id,
        };
        // Listeden çıkarılmış ya da unvanı değişmiş kişi: eski kaydı geri açılır, davaları kopmaz
        const existing = await this.repository.findLawyerByUser(input.userId);
        return toLawyer(
            existing
                ? await this.repository.updateLawyer(existing.id, { ...data, isActive: true }, companyIds)
                : await this.repository.createLawyer({ ...data, userId: input.userId }, companyIds),
        );
    }

    async updateLawyer(actor: LegalActor, id: number, input: UpdateLegalLawyerInput): Promise<LegalLawyerItem> {
        const current = await this.repository.findLawyer(id);
        if (!current) throw notFound("Avukat bulunamadı.");
        if (current.userId && (input.name !== undefined || input.phone !== undefined || input.email !== undefined)) {
            throw invalid("Ad, telefon ve e-posta kişi kartından değiştirilir.", "LEGAL_LAWYER_FROM_PERSON_CARD");
        }

        const companyIds = input.companyIds ? await this.checkedCompanyIds(input.companyIds) : undefined;
        return toLawyer(
            await this.repository.updateLawyer(
                id,
                {
                    name: input.name?.trim(),
                    phone: text(input.phone),
                    email: text(input.email),
                    barNo: text(input.barNo),
                    powerOfAttorneyEnd: dbDate(input.powerOfAttorneyEnd),
                    isActive: input.isActive,
                    updatedById: actor.id,
                },
                companyIds,
            ),
        );
    }

    private async checkedCompanyIds(ids: number[]): Promise<number[]> {
        const unique = [...new Set(ids)];
        if (unique.length && (await this.repository.countActiveCompanies(unique)) !== unique.length) {
            throw notFound("Seçilen firmalardan biri bulunamadı.");
        }
        return unique;
    }

    /* -------------------------------- Davalar ------------------------------- */

    async listCases(actor: LegalActor): Promise<LegalCaseItem[]> {
        const today = todayString();
        return (await this.repository.listCases(actor)).map((row) => toCase(row, today));
    }

    /** Kişinin göremediği dava da "bulunamadı" döner: varlığı belli edilmez */
    async getCase(actor: LegalActor, id: number): Promise<LegalCaseDetail> {
        const row = await this.repository.findCase(actor, id);
        if (!row) throw notFound("Dosya bulunamadı.");
        return toCaseDetail(row);
    }

    async createCase(actor: LegalActor, values: CreateLegalCaseInput): Promise<LegalCaseDetail> {
        const input = await this.withCustomer(values);
        const companyId = input.companyId ?? null;
        const personId = input.personId ?? null;
        this.assertOwner(actor, companyId, text(input.clientName) ?? null, personId);
        if (personId !== null) throw invalid(PERSON_MESSAGE, "LEGAL_CASE_PERSON");
        const lawyerId = actor.isPrivate
            ? await this.privateLawyerId(actor, input.lawyerId)
            : actor.viewAll
              ? (input.lawyerId ?? null)
              : await this.ownLawyerId(actor);
        await this.assertAssignable(companyId, lawyerId, actor.isPrivate);
        this.assertOutcome(input.status, input.outcome ?? null);

        const id = await this.repository.createCase({
            type: input.type,
            status: input.status,
            ...this.caseData({ ...input, lawyerId }),
            isPrivate: actor.isPrivate ?? false,
            createdById: actor.id,
        });
        const created = await this.getCase(actor, id);
        await this.reportActivity.record(actor, null, created);
        return created;
    }

    async updateCase(actor: LegalActor, id: number, values: UpdateLegalCaseInput): Promise<LegalCaseDetail> {
        const current = await this.repository.findCase(actor, id);
        if (!current) throw notFound("Dosya bulunamadı.");
        const input = await this.withCustomer(values, current);

        const companyId = input.companyId !== undefined ? input.companyId : current.companyId;
        const clientName = input.clientName !== undefined ? (text(input.clientName) ?? null) : current.clientName;
        const personId = input.personId !== undefined ? input.personId : current.personId;
        this.assertOwner(actor, companyId, clientName, personId);
        // Muhatabı çalışan olan eski dosya düzenlenebilir, yeni çalışan seçilemez
        if (personId !== null && personId !== current.personId) throw invalid(PERSON_MESSAGE, "LEGAL_CASE_PERSON");
        const lawyerId = input.lawyerId !== undefined ? input.lawyerId : current.lawyerId;
        if (actor.isPrivate) this.assertPrivateChange(actor, current, { lawyerId, personId });
        else if (!actor.viewAll && lawyerId !== current.lawyerId) {
            throw invalid("Dosyanın avukatını değiştiremezsiniz.", "LEGAL_CASE_LAWYER");
        }
        // Avukat ve firma aynı kaldıysa bakılmaz: ayrılan avukatın eski davası yine düzenlenebilsin
        if (companyId !== current.companyId || lawyerId !== current.lawyerId) {
            await this.assertAssignable(companyId, lawyerId, actor.isPrivate);
        }
        this.assertOutcome(
            input.status ?? current.status,
            input.outcome !== undefined ? input.outcome : current.outcome,
        );

        await this.repository.updateCase(id, {
            type: input.type,
            status: input.status,
            ...this.caseData(input),
            // Zaten pasif olanın pasife düştüğü tarih değişmez
            ...(input.isPassive === (current.passiveAt !== null) && { passiveAt: undefined }),
            updatedById: actor.id,
        });
        const updated = await this.getCase(actor, id);
        await this.reportActivity.record(actor, toCaseDetail(current), updated);
        return updated;
    }

    /** Kayıt silinmez, listeden kalkar (deletedAt) */
    async deleteCase(actor: LegalActor, id: number): Promise<LegalCaseDetail> {
        const current = await this.getCase(actor, id);
        await this.repository.updateCase(id, { deletedAt: new Date(), deletedById: actor.id });
        await this.reportActivity.record(actor, current, null);
        return current;
    }

    private caseData(input: UpdateLegalCaseInput) {
        return {
            companyId: input.companyId,
            customerId: input.customerId,
            clientName: text(input.clientName),
            personId: input.personId,
            subject: text(input.subject),
            followState: input.followState,
            paidAmount: input.paidAmount,
            paidAt: dbDate(input.paidAt),
            passiveAt: input.isPassive === undefined ? undefined : input.isPassive ? new Date() : null,
            lawyerId: input.lawyerId,
            court: text(input.court),
            fileNo: text(input.fileNo),
            decisionNo: text(input.decisionNo),
            partyRole: input.partyRole,
            counterparty: text(input.counterparty),
            counterpartyLawyer: text(input.counterpartyLawyer),
            openedAt: dbDate(input.openedAt),
            amount: input.amount,
            risk: input.risk,
            outcome: input.outcome,
            description: text(input.description),
        };
    }

    /**
     * Listeden seçilen müşterinin adı kayıttan alınır, sahibi değişen dosyada eski müşteri bağı kalkar.
     * Müşterisi aynı kalan dosya, müşteri sonradan pasife alınsa da düzenlenebilir.
     */
    private async withCustomer<T extends UpdateLegalCaseInput>(input: T, current?: LegalCaseDetailRow): Promise<T> {
        const { customerId = null, companyId, clientName, personId } = input;
        if (customerId === null) {
            const ownerSent = [input.customerId, companyId, clientName, personId].some((value) => value !== undefined);
            return ownerSent ? { ...input, customerId: null } : input;
        }
        if (customerId === current?.customerId) return { ...input, clientName: current.clientName };
        const [customer] = await this.repository.findCustomers([customerId]);
        if (!customer) throw invalid("Müşteri bulunamadı ya da pasif. Listeden yeniden seçin.", "LEGAL_CASE_CUSTOMER");
        return { ...input, clientName: customer.name };
    }

    /** Dosya ya grup firmasının ya da müşterinindir; özel dosyanın muhatabı da öyle (eski dosyada çalışan olabilir) */
    private assertOwner(
        actor: LegalActor,
        companyId: number | null,
        clientName: string | null,
        personId: number | null,
    ): void {
        if (actor.isPrivate) {
            if ([companyId, clientName, personId].filter((owner) => owner !== null).length !== 1) {
                throw invalid("Dosya muhatabını seçin.", "LEGAL_CASE_PERSON");
            }
            return;
        }
        if (personId !== null) throw invalid("Dosya muhatabı yalnızca özel dosyada seçilir.", "LEGAL_CASE_PERSON");
        if ((companyId === null) === (clientName === null)) {
            throw invalid("Dosyanın firmasını seçin ya da müşterinin adını yazın.", "LEGAL_CASE_OWNER");
        }
    }

    /**
     * Alacak Takibi de kullanır. Firma aktif mi, avukat seçilebilir mi ve bu firmaya bakıyor mu.
     * companyId boşsa dosya bir müşterinindir: seçilebilir her avukat olur. Özel dosyada da
     * avukatın baktığı firmalar aranmaz (anyCompany).
     */
    async assertAssignable(companyId: number | null, lawyerId: number | null, anyCompany = false): Promise<void> {
        if (companyId !== null && !(await this.repository.findCompany(companyId))?.isActive) {
            throw notFound("Firma bulunamadı.");
        }
        if (lawyerId === null) return;

        const row = await this.repository.findLawyer(lawyerId);
        if (!row) throw notFound("Avukat bulunamadı.");
        const lawyer = toLawyer(row);
        if (!lawyer.selectable) throw invalid(`${lawyer.name} artık avukat listesinde değil.`, "LEGAL_LAWYER_INACTIVE");

        const covers =
            anyCompany || companyId === null || lawyer.companyIds.length === 0 || lawyer.companyIds.includes(companyId);
        if (!covers) throw invalid(`${lawyer.name} bu firmaya bakmıyor.`, "LEGAL_LAWYER_COMPANY");
    }

    /**
     * Alacak Takibi'nden aktarırken: avukatların listesinde aynı dosya var mı. Birim
     * yazılmamışsa (iki tarafta da olabilir) dosya no ile birlikte borçlunun adına bakılır.
     */
    async findSameCase(item: { court: string | null; fileNo: string | null; counterparty: string }) {
        const key = caseKey(item);
        if (key === null) return null;
        const numberOf = (value: string) => value.slice(value.indexOf("|"));
        return (
            (await this.repository.listCaseNumbers()).find((row) => {
                const other = caseKey(row)!;
                if (other === key) return true;
                return (
                    numberOf(other) === numberOf(key) &&
                    (!row.court || !item.court) &&
                    companyKey(row.counterparty ?? "") === companyKey(item.counterparty)
                );
            }) ?? null
        );
    }

    /** values içinden dosyada boş olanlar */
    async emptyFields<T extends Partial<Record<keyof LegalCaseDetailRow, unknown>>>(id: number, values: T): Promise<Partial<T>> {
        const row = await this.repository.findCase({ id: 0, viewAll: true }, id);
        return Object.fromEntries(
            Object.entries(values).filter(([field]) => row?.[field as keyof LegalCaseDetailRow] === null),
        ) as Partial<T>;
    }

    /** Kendi dosyasını yöneten, yeni dosyanın avukatı olur */
    private async ownLawyerId(actor: LegalActor): Promise<number> {
        const { ownLawyerId } = await this.privateOptions(actor);
        if (ownLawyerId !== null) return ownLawyerId;
        throw invalid(
            "Kendi adınıza dosya ekleyebilmeniz için Avukatlar listesinde olmanız gerekir.",
            "LEGAL_CASE_LAWYER",
        );
    }

    /** Özel dosyayı davanın avukatı ekler. Herkesinkini yöneten, avukatı seçerek ekler. */
    private async privateLawyerId(actor: LegalActor, chosen: number | null | undefined): Promise<number> {
        const { ownLawyerId } = await this.privateOptions(actor);
        const lawyerId = actor.viewAll ? (chosen ?? null) : ownLawyerId;
        if (lawyerId !== null) return lawyerId;
        throw invalid(
            actor.viewAll
                ? "Dosyanın avukatını seçin."
                : "Özel dosyayı davanın avukatı ekler. Avukat listesinde kaydınız görünmüyor.",
            "LEGAL_PRIVATE_LAWYER",
        );
    }

    /** Dosyayı kimin göreceğini değiştirmek: avukatı yalnızca herkesinkini yöneten, muhatabı avukat da */
    private assertPrivateChange(
        actor: LegalActor,
        current: LegalCaseDetailRow,
        next: { lawyerId: number | null; personId: number | null },
    ): void {
        if (next.lawyerId === null) throw invalid("Dosyanın avukatını seçin.", "LEGAL_PRIVATE_LAWYER");
        if (actor.viewAll) return;
        if (next.lawyerId !== current.lawyerId) {
            throw invalid("Özel dosyanın avukatını değiştiremezsiniz.", "LEGAL_PRIVATE_LAWYER");
        }
        if (next.personId !== current.personId && current.lawyer?.userId !== actor.id) {
            throw invalid("Dosya muhatabını yalnızca avukatı değiştirebilir.", "LEGAL_CASE_PERSON");
        }
    }


    private assertOutcome(status: LegalCaseStatus, outcome: string | null): void {
        if (outcome && !STATUSES_WITH_OUTCOME.includes(status)) {
            throw invalid(
                "Sonuç yalnızca karar verilen, kesinleşen ya da kapanan dosyada girilir.",
                "LEGAL_OUTCOME_NOT_ALLOWED",
            );
        }
    }

    /* --------------------------- Dava alt kayıtları -------------------------- */
    /* Ekleme davayı döndürür; düzenleme ve kaldırma da öyle: ekran tek yanıtla yenilenir. */

    async addNote(actor: LegalActor, caseId: number, input: LegalNoteInput): Promise<LegalCaseDetail> {
        const before = await this.getCase(actor, caseId);
        await this.repository.createNote({
            caseId,
            date: toDbDate(input.date),
            text: input.text.trim(),
            createdById: actor.id,
        });
        return this.touched(actor, before);
    }

    async updateNote(actor: LegalActor, id: number, input: LegalNoteInput): Promise<LegalCaseDetail> {
        const row = await this.repository.findNote(actor, id);
        if (!row) throw notFound("Not bulunamadı.");
        const before = await this.getCase(actor, row.caseId);
        await this.repository.updateNote(id, {
            date: toDbDate(input.date),
            text: input.text.trim(),
            updatedById: actor.id,
        });
        return this.touched(actor, before);
    }

    async deleteNote(actor: LegalActor, id: number): Promise<LegalCaseDetail> {
        const row = await this.repository.findNote(actor, id);
        if (!row) throw notFound("Not bulunamadı.");
        const before = await this.getCase(actor, row.caseId);
        await this.repository.updateNote(id, this.removed(actor));
        return this.touched(actor, before);
    }

    async addHearing(actor: LegalActor, caseId: number, input: LegalHearingInput): Promise<LegalCaseDetail> {
        const before = await this.getCase(actor, caseId);
        await this.repository.createHearing({ caseId, ...this.hearingData(input), createdById: actor.id });
        return this.touched(actor, before);
    }

    async updateHearing(actor: LegalActor, id: number, input: LegalHearingInput): Promise<LegalCaseDetail> {
        const row = await this.repository.findHearing(actor, id);
        if (!row) throw notFound("Duruşma bulunamadı.");
        const before = await this.getCase(actor, row.caseId);
        await this.repository.updateHearing(id, { ...this.hearingData(input), updatedById: actor.id });
        return this.touched(actor, before);
    }

    async deleteHearing(actor: LegalActor, id: number): Promise<LegalCaseDetail> {
        const row = await this.repository.findHearing(actor, id);
        if (!row) throw notFound("Duruşma bulunamadı.");
        const before = await this.getCase(actor, row.caseId);
        await this.repository.updateHearing(id, this.removed(actor));
        return this.touched(actor, before);
    }

    private hearingData(input: LegalHearingInput) {
        return {
            date: toDbDate(input.date),
            time: input.time,
            room: text(input.room),
            result: text(input.result),
        };
    }

    async addDeadline(actor: LegalActor, caseId: number, input: LegalDeadlineInput): Promise<LegalCaseDetail> {
        const before = await this.getCase(actor, caseId);
        await this.repository.createDeadline({ caseId, ...this.deadlineData(input), createdById: actor.id });
        return this.touched(actor, before);
    }

    async updateDeadline(actor: LegalActor, id: number, input: LegalDeadlineInput): Promise<LegalCaseDetail> {
        const row = await this.repository.findDeadline(actor, id);
        if (!row) throw notFound("Son tarih bulunamadı.");
        const before = await this.getCase(actor, row.caseId);
        await this.repository.updateDeadline(id, { ...this.deadlineData(input), updatedById: actor.id });
        return this.touched(actor, before);
    }

    async deleteDeadline(actor: LegalActor, id: number): Promise<LegalCaseDetail> {
        const row = await this.repository.findDeadline(actor, id);
        if (!row) throw notFound("Son tarih bulunamadı.");
        const before = await this.getCase(actor, row.caseId);
        await this.repository.updateDeadline(id, this.removed(actor));
        return this.touched(actor, before);
    }

    private deadlineData(input: LegalDeadlineInput) {
        return {
            title: input.title.trim(),
            dueDate: toDbDate(input.dueDate),
            isCompleted: input.isCompleted,
            note: text(input.note),
        };
    }

    async addExpense(actor: LegalActor, caseId: number, input: LegalExpenseInput): Promise<LegalCaseDetail> {
        const before = await this.getCase(actor, caseId);
        await this.repository.createExpense({ caseId, ...this.expenseData(input), createdById: actor.id });
        return this.touched(actor, before);
    }

    async updateExpense(actor: LegalActor, id: number, input: LegalExpenseInput): Promise<LegalCaseDetail> {
        const row = await this.repository.findExpense(actor, id);
        if (!row) throw notFound("Masraf bulunamadı.");
        const before = await this.getCase(actor, row.caseId);
        await this.repository.updateExpense(id, { ...this.expenseData(input), updatedById: actor.id });
        return this.touched(actor, before);
    }

    async deleteExpense(actor: LegalActor, id: number): Promise<LegalCaseDetail> {
        const row = await this.repository.findExpense(actor, id);
        if (!row) throw notFound("Masraf bulunamadı.");
        const before = await this.getCase(actor, row.caseId);
        await this.repository.updateExpense(id, this.removed(actor));
        return this.touched(actor, before);
    }

    private expenseData(input: LegalExpenseInput) {
        return {
            type: input.type,
            date: toDbDate(input.date),
            amount: input.amount,
            isPaid: input.isPaid,
            note: text(input.note),
        };
    }

    private removed(actor: LegalActor) {
        return { deletedAt: new Date(), deletedById: actor.id };
    }

    /** Alt kayıt değişince dava listenin üstüne çıksın (liste son güncellenene göre sıralı); avukatın günlük raporuna yazılır */
    private async touched(actor: LegalActor, before: LegalCaseDetail): Promise<LegalCaseDetail> {
        await this.repository.updateCase(before.id, { updatedById: actor.id, updatedAt: new Date() });
        const after = await this.getCase(actor, before.id);
        await this.reportActivity.record(actor, before, after);
        return after;
    }

    /* -------------------------------- Belgeler ------------------------------- */

    /** Hata olursa yüklenen dosya diskten silinir */
    async addDocument(
        actor: LegalActor,
        caseId: number,
        type: LegalDocumentTypeValue,
        file: Express.Multer.File | undefined,
    ): Promise<LegalCaseDetail> {
        if (!file) throw invalid("Yüklenecek dosya seçilmedi.", "FILE_REQUIRED");
        let before: LegalCaseDetail;
        try {
            before = await this.getCase(actor, caseId);
            await this.repository.createDocument({
                caseId,
                type,
                fileName: cleanFileName(file.originalname),
                storedName: file.filename,
                mimeType: legalMimeFor(file.originalname) ?? "application/octet-stream",
                size: file.size,
                createdById: actor.id,
            });
        } catch (error) {
            await removeLegalFile(file.filename);
            throw error;
        }
        return this.touched(actor, before);
    }

    /** Belge listeden kalkar, dosyası saklanır */
    async deleteDocument(actor: LegalActor, id: number): Promise<LegalCaseDetail> {
        const row = await this.repository.findDocument(actor, id);
        if (!row) throw notFound("Belge bulunamadı.");
        const before = await this.getCase(actor, row.caseId);
        await this.repository.updateDocument(id, this.removed(actor));
        return this.touched(actor, before);
    }

    async getFile(actor: LegalActor, id: number): Promise<LegalFile> {
        const row = await this.repository.findDocument(actor, id);
        if (!row) throw notFound("Belge bulunamadı.");
        const filePath = legalFilePath(row.storedName);
        try {
            await access(filePath);
        } catch {
            throw notFound("Dosya sunucuda bulunamadı.");
        }
        return {
            path: filePath,
            fileName: row.fileName,
            mimeType: row.mimeType,
            inline: isInlineViewable(row.mimeType),
        };
    }

    /* ---------------------------------- Excel --------------------------------- */

    /** Ekrandaki süzülmüş liste, aynı sırayla. Göremediği davanın numarası yok sayılır. */
    async exportCases(actor: LegalActor, ids: number[]): Promise<Buffer> {
        const byId = new Map((await this.repository.listCases(actor, ids)).map((row) => [row.id, toCase(row)]));
        return buildLegalCasesWorkbook(ids.flatMap((id) => byId.get(id) ?? []));
    }

    /** Avukatların Excel'ini okur; hiçbir şey kaydetmez */
    async previewImport(actor: LegalActor, buffer: Buffer): Promise<LegalCasePreview> {
        const { rows, skippedSheets } = await parseLegalCaseWorkbook(buffer);
        const [companies, numbers] = await Promise.all([
            this.repository.listCompanies(actor, true),
            this.repository.listCaseNumbers(),
        ]);
        const seen = new Set(numbers.map(caseKey));
        const preview = rows.map((row) => {
            const key = caseKey(row);
            const exists = key !== null && seen.has(key);
            seen.add(key);
            return { ...row, exists };
        });
        return {
            rows: preview,
            sheets: guessOwners([...new Set(rows.map((row) => row.sheet))], companies),
            skippedSheets,
        };
    }

    /** Ya hepsi eklenir ya hiçbiri. Kokpit'te zaten olan dosya atlanır. */
    async importCases(actor: LegalActor, rows: LegalCaseImportRow[]): Promise<{ count: number; skipped: number }> {
        const pairs = new Map(rows.map((row) => [`${row.companyId}/${row.lawyerId}`, row]));
        for (const row of pairs.values()) await this.assertAssignable(row.companyId, row.lawyerId);
        const customerIds = [...new Set(rows.flatMap((row) => row.customerId ?? []))];
        const customers = new Map((await this.repository.findCustomers(customerIds)).map((item) => [item.id, item.name]));
        if (customers.size !== customerIds.length) {
            throw invalid("Seçilen müşterilerden biri bulunamadı ya da pasif.", "LEGAL_CASE_CUSTOMER");
        }

        const seen = new Set((await this.repository.listCaseNumbers()).map(caseKey));
        const fresh = rows.filter((row) => {
            const key = caseKey(row);
            if (key === null) return true;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });

        const today = toDbDate(todayString());
        const count = await this.repository.createCases(
            fresh.reverse().map(({ notes, type, status, ...row }) => ({
                type,
                status,
                ...this.caseData({
                    ...row,
                    clientName: row.customerId === null ? row.clientName : customers.get(row.customerId),
                }),
                createdById: actor.id,
                notes: { create: notes.map((note) => ({ date: today, text: note.trim(), createdById: actor.id })) },
            })),
        );
        return { count, skipped: rows.length - count };
    }
}
