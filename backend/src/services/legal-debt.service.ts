import { access } from "node:fs/promises";

import { AppError } from "../errors/app-error.js";
import type {
    LegalDebtCustomerRow,
    LegalDebtDetailRow,
    LegalDebtExportRow,
    LegalDebtRepository,
    LegalDebtRow,
} from "../repositories/legal-debt.repository.js";
import type {
    CreateLegalDebtInput,
    LegalDebtImportRow,
    LegalDebtNoteInput,
    LegalDebtPaymentInput,
    LegalDebtStepInput,
    MoveLegalDebtInput,
    UpdateLegalDebtInput,
} from "../schemas/legal-debt.schema.js";
import type { LegalDocumentTypeValue } from "../schemas/legal.schema.js";
import type { LegalActor, LegalFile } from "../types/legal.js";
import type {
    LegalDebtCustomer,
    LegalDebtDetail,
    LegalDebtItem,
    LegalDebtOptions,
    LegalDebtPreview,
} from "../types/legal-debt.js";
import { normalizeSearch } from "../utils/customer-search.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { toDateString, toDateStringOrNull, toDbDate, todayString } from "../utils/isg-tracking-dates.js";
import { buildLegalDebtWorkbook, parseLegalDebtWorkbook } from "../utils/legal-debt-excel.js";
import { legalFilePath, legalMimeFor, removeLegalFile } from "../utils/legal-storage.js";
import { cleanFileName, isInlineViewable } from "../utils/report-storage.js";
import { companyKey } from "./customer-registry.js";
import type { LegalService } from "./legal.service.js";

/* ------------------------------ Yardımcılar ------------------------------ */

/** undefined = dokunma, boş metin = null */
function text(value: string | null | undefined): string | null | undefined {
    if (value === undefined) return undefined;
    return value?.trim() || null;
}

function notFound(message: string): AppError {
    return new AppError(message, { statusCode: HTTP_STATUS.NOT_FOUND, code: "LEGAL_NOT_FOUND" });
}

function invalid(message: string, code: string): AppError {
    return new AppError(message, { statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, code });
}

function fullName(person: { firstName: string; lastName: string }): string {
    return `${person.firstName} ${person.lastName}`.trim();
}

/** Bir anın İstanbul'daki günü */
function dayOf(value: Date | null): string | null {
    return value && new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(value);
}

const numberOrNull = (value: { toString(): string } | null) => (value === null ? null : Number(value));

function toItem(row: LegalDebtRow | LegalDebtDetailRow | LegalDebtExportRow): LegalDebtItem {
    const note = row.notes[0];
    return {
        id: row.id,
        company: row.company,
        customerId: row.customerId,
        debtorName: row.debtorName,
        lawyer: row.lawyer && {
            id: row.lawyer.id,
            name: row.lawyer.user ? fullName(row.lawyer.user) : (row.lawyer.name ?? ""),
        },
        collector: row.collector && { id: row.collector.id, name: fullName(row.collector) },
        stage: row.stage,
        stageDate: toDateStringOrNull(row.steps.at(-1)?.date ?? null),
        result: row.result,
        customerStatus: row.customerStatus,
        noticeDelivery: row.noticeDelivery,
        noticeAmount: numberOrNull(row.noticeAmount),
        accelerationAmount: numberOrNull(row.accelerationAmount),
        balance: numberOrNull(row.balance),
        balanceDate: dayOf(row.balanceAt),
        contact: row.contact,
        collected: Math.round(row.payments.reduce((sum, item) => sum + Number(item.amount) * 100, 0)) / 100,
        lastNote: note ? { date: toDateString(note.date), text: note.text } : null,
    };
}

function toDetail(row: LegalDebtDetailRow): LegalDebtDetail {
    return {
        ...toItem(row),
        steps: row.steps.map((item) => ({
            id: item.id,
            stage: item.stage,
            date: toDateStringOrNull(item.date),
            fileNo: item.fileNo,
            note: item.note,
        })),
        payments: row.payments.map((item) => ({
            id: item.id,
            date: toDateString(item.date),
            amount: Number(item.amount),
            method: item.method,
            note: item.note,
        })),
        notes: row.notes.map((item) => ({ id: item.id, date: toDateString(item.date), text: item.text })),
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

function toCustomer(row: LegalDebtCustomerRow): LegalDebtCustomer {
    return { id: row.id, name: row.name, units: row.units };
}

/** Excel'deki "OSGB" gibi kısa ad → grup firması; tek aday yoksa null */
function guessCompany(unit: string, companies: { id: number; name: string }[]): number | null {
    const key = normalizeSearch(unit);
    if (!key) return null;
    const needles = key === "osgb" ? ["osgb", "ortak saglik"] : [key];
    const found = companies.filter((company) => {
        const name = normalizeSearch(company.name);
        return needles.some((needle) => name.includes(needle));
    });
    return found.length === 1 ? found[0]!.id : null;
}

/* --------------------------------- Servis -------------------------------- */

export class LegalDebtService {
    constructor(
        private readonly repository: LegalDebtRepository,
        private readonly legal: LegalService,
    ) {}

    async list(actor: LegalActor): Promise<LegalDebtItem[]> {
        return (await this.repository.list(actor)).map(toItem);
    }

    /** Kişinin göremediği dosya da "bulunamadı" döner */
    async get(actor: LegalActor, id: number): Promise<LegalDebtDetail> {
        return toDetail(await this.row(actor, id));
    }

    private async row(actor: LegalActor, id: number): Promise<LegalDebtDetailRow> {
        const row = await this.repository.find(actor, id);
        if (!row) throw notFound("Alacak dosyası bulunamadı.");
        return row;
    }

    async options(actor: LegalActor): Promise<LegalDebtOptions> {
        const [companies, lawyers, users] = await Promise.all([
            this.repository.listCompanies(),
            this.legal.listLawyers({ ...actor, viewAll: true }),
            this.repository.listActiveUsers(),
        ]);
        return {
            companies,
            lawyers: lawyers.map(({ id, name, selectable, companyIds }) => ({ id, name, selectable, companyIds })),
            collectors: users.map((user) => ({ id: user.id, name: fullName(user) })),
        };
    }

    async searchCustomers(query: string): Promise<LegalDebtCustomer[]> {
        const q = normalizeSearch(query);
        if (q.length < 2) return [];
        // Sıra ziyaret raporundaki gibi: adı yazılanla başlayanlar, sonra daha önce görüşülenler
        const rank = (row: LegalDebtCustomerRow) =>
            (normalizeSearch(row.name).startsWith(q) ? 0 : 2) + (row.contacts.length > 0 ? 0 : 1);
        return (await this.repository.searchCustomers(query))
            .sort((a, b) => rank(a) - rank(b))
            .slice(0, 20)
            .map(toCustomer);
    }

    async create(actor: LegalActor, input: CreateLegalDebtInput): Promise<LegalDebtDetail> {
        await this.assertRelations(input);
        const id = await this.repository.create({
            ...this.data(input),
            stage: input.stage,
            balanceAt: input.balance == null ? null : new Date(),
            createdById: actor.id,
            steps: { create: { stage: input.stage, ...this.stepData(input), createdById: actor.id } },
        });
        return this.get(actor, id);
    }

    async update(actor: LegalActor, id: number, input: UpdateLegalDebtInput): Promise<LegalDebtDetail> {
        const current = await this.row(actor, id);
        await this.assertRelations(input, current);
        const balanceChanged = input.balance !== undefined && input.balance !== numberOrNull(current.balance);
        await this.repository.update(id, {
            ...this.data(input),
            ...(balanceChanged && { balanceAt: input.balance === null ? null : new Date() }),
            updatedById: actor.id,
        });
        return this.get(actor, id);
    }

    /** Kayıt silinmez, listeden kalkar (deletedAt) */
    async remove(actor: LegalActor, id: number): Promise<LegalDebtDetail> {
        const current = await this.get(actor, id);
        await this.repository.update(id, this.removed(actor));
        return current;
    }

    private data(input: UpdateLegalDebtInput) {
        return {
            companyId: input.companyId,
            customerId: input.customerId,
            debtorName: input.debtorName.trim(),
            lawyerId: input.lawyerId,
            collectorId: input.collectorId,
            customerStatus: input.customerStatus,
            noticeDelivery: input.noticeDelivery,
            noticeAmount: input.noticeAmount,
            accelerationAmount: input.accelerationAmount,
            balance: input.balance,
            contact: text(input.contact),
        };
    }

    /** Değişmeyen avukat ve sorumluya bakılmaz: ayrılan kişinin dosyası yine düzenlenebilsin */
    private async assertRelations(
        input: UpdateLegalDebtInput,
        current?: { companyId: number; lawyerId: number | null; collectorId: number | null; customerId: number | null },
    ): Promise<void> {
        const lawyerId = input.lawyerId === undefined ? (current?.lawyerId ?? null) : input.lawyerId;
        if (input.companyId !== current?.companyId || lawyerId !== current.lawyerId) {
            await this.legal.assertAssignable(input.companyId, lawyerId);
        }
        if (
            input.collectorId &&
            input.collectorId !== current?.collectorId &&
            !(await this.repository.countActiveUser(input.collectorId))
        ) {
            throw notFound("Tahsilat sorumlusu bulunamadı ya da pasif.");
        }
        if (
            input.customerId &&
            input.customerId !== current?.customerId &&
            !(await this.repository.countCustomer(input.customerId))
        ) {
            throw notFound("Müşteri bulunamadı.");
        }
    }

    private removed(actor: LegalActor) {
        return { deletedAt: new Date(), deletedById: actor.id };
    }

    /** Alt kayıt değişince dosya listenin üstüne çıksın */
    private async touched(actor: LegalActor, id: number): Promise<LegalDebtDetail> {
        await this.repository.update(id, { updatedById: actor.id, updatedAt: new Date() });
        return this.get(actor, id);
    }

    /* --------------------------------- Aşamalar ------------------------------- */

    private stepData(input: LegalDebtStepInput) {
        return { date: toDbDate(input.date), fileNo: text(input.fileNo), note: text(input.note) };
    }

    /** Aşama değiştirir; eskisi geçmişte kalır */
    async move(actor: LegalActor, id: number, input: MoveLegalDebtInput): Promise<LegalDebtDetail> {
        const current = await this.row(actor, id);
        if (current.stage === input.stage) throw invalid("Dosya zaten bu aşamada.", "LEGAL_DEBT_SAME_STAGE");
        await this.repository.update(id, {
            stage: input.stage,
            // Kapanan dosya yeniden açılırsa sonucu silinir
            result: input.stage === "CLOSED" ? input.result : null,
            updatedById: actor.id,
            steps: { create: { stage: input.stage, ...this.stepData(input), createdById: actor.id } },
        });
        return this.get(actor, id);
    }

    async updateStep(actor: LegalActor, id: number, input: LegalDebtStepInput): Promise<LegalDebtDetail> {
        const step = await this.repository.findStep(id);
        if (!step) throw notFound("Aşama kaydı bulunamadı.");
        await this.repository.updateStep(id, { ...this.stepData(input), updatedById: actor.id });
        return this.touched(actor, step.debtId);
    }

    /** Yanlış geçiş geri alınır: yalnızca son aşama, dosya bir öncekine döner */
    async deleteStep(actor: LegalActor, id: number): Promise<LegalDebtDetail> {
        const step = await this.repository.findStep(id);
        if (!step) throw notFound("Aşama kaydı bulunamadı.");
        const steps = (await this.row(actor, step.debtId)).steps;
        const previous = steps.at(-2);
        if (steps.at(-1)?.id !== id || !previous) {
            throw invalid("Yalnızca son aşama geri alınabilir.", "LEGAL_DEBT_STEP_LOCKED");
        }
        await this.repository.updateStep(id, this.removed(actor));
        await this.repository.update(step.debtId, { stage: previous.stage, result: null, updatedById: actor.id });
        return this.get(actor, step.debtId);
    }

    /* --------------------------------- Ödemeler ------------------------------- */

    private paymentData(input: LegalDebtPaymentInput) {
        return { date: toDbDate(input.date), amount: input.amount, method: input.method, note: text(input.note) };
    }

    async addPayment(actor: LegalActor, debtId: number, input: LegalDebtPaymentInput): Promise<LegalDebtDetail> {
        const current = await this.row(actor, debtId);
        await this.repository.update(debtId, {
            ...(input.reduceBalance &&
                current.balance !== null && { balance: { decrement: input.amount }, balanceAt: new Date() }),
            updatedById: actor.id,
            payments: { create: { ...this.paymentData(input), createdById: actor.id } },
        });
        return this.get(actor, debtId);
    }

    /** Bakiyeye dokunmaz: elle girilen bakiye ayrıca düzeltilir */
    async updatePayment(actor: LegalActor, id: number, input: LegalDebtPaymentInput): Promise<LegalDebtDetail> {
        const row = await this.repository.findPayment(id);
        if (!row) throw notFound("Ödeme bulunamadı.");
        await this.repository.updatePayment(id, { ...this.paymentData(input), updatedById: actor.id });
        return this.touched(actor, row.debtId);
    }

    async deletePayment(actor: LegalActor, id: number): Promise<LegalDebtDetail> {
        const row = await this.repository.findPayment(id);
        if (!row) throw notFound("Ödeme bulunamadı.");
        await this.repository.updatePayment(id, this.removed(actor));
        return this.touched(actor, row.debtId);
    }

    /* ---------------------------------- Notlar --------------------------------- */

    async addNote(actor: LegalActor, debtId: number, input: LegalDebtNoteInput): Promise<LegalDebtDetail> {
        await this.row(actor, debtId);
        await this.repository.update(debtId, {
            updatedById: actor.id,
            notes: { create: { date: toDbDate(input.date), text: input.text.trim(), createdById: actor.id } },
        });
        return this.get(actor, debtId);
    }

    async updateNote(actor: LegalActor, id: number, input: LegalDebtNoteInput): Promise<LegalDebtDetail> {
        const row = await this.repository.findNote(id);
        if (!row) throw notFound("Not bulunamadı.");
        await this.repository.updateNote(id, {
            date: toDbDate(input.date),
            text: input.text.trim(),
            updatedById: actor.id,
        });
        return this.touched(actor, row.debtId);
    }

    async deleteNote(actor: LegalActor, id: number): Promise<LegalDebtDetail> {
        const row = await this.repository.findNote(id);
        if (!row) throw notFound("Not bulunamadı.");
        await this.repository.updateNote(id, this.removed(actor));
        return this.touched(actor, row.debtId);
    }

    /* --------------------------------- Belgeler ------------------------------- */

    /** Hata olursa yüklenen dosya diskten silinir */
    async addDocument(
        actor: LegalActor,
        debtId: number,
        type: LegalDocumentTypeValue,
        file: Express.Multer.File | undefined,
    ): Promise<LegalDebtDetail> {
        if (!file) throw invalid("Yüklenecek dosya seçilmedi.", "FILE_REQUIRED");
        try {
            await this.row(actor, debtId);
            await this.repository.update(debtId, {
                updatedById: actor.id,
                documents: {
                    create: {
                        type,
                        fileName: cleanFileName(file.originalname),
                        storedName: file.filename,
                        mimeType: legalMimeFor(file.originalname) ?? "application/octet-stream",
                        size: file.size,
                        createdById: actor.id,
                    },
                },
            });
        } catch (error) {
            await removeLegalFile(file.filename);
            throw error;
        }
        return this.get(actor, debtId);
    }

    /** Belge listeden kalkar, dosyası saklanır */
    async deleteDocument(actor: LegalActor, id: number): Promise<LegalDebtDetail> {
        const row = await this.repository.findDocument(actor, id);
        if (!row) throw notFound("Belge bulunamadı.");
        await this.repository.updateDocument(id, this.removed(actor));
        return this.touched(actor, row.debtId);
    }

    async getFile(actor: LegalActor, id: number): Promise<LegalFile> {
        const row = await this.repository.findDocument(actor, id);
        if (!row) throw notFound("Belge bulunamadı.");
        const path = legalFilePath(row.storedName);
        try {
            await access(path);
        } catch {
            throw notFound("Dosya sunucuda bulunamadı.");
        }
        return { path, fileName: row.fileName, mimeType: row.mimeType, inline: isInlineViewable(row.mimeType) };
    }

    /* ----------------------------------- Excel --------------------------------- */

    /** Ekrandaki süzülmüş liste. Göremediği dosyanın numarası yok sayılır. */
    async exportDebts(actor: LegalActor, ids: number[]): Promise<Buffer> {
        const rows = new Map((await this.repository.listForExport(actor, ids)).map((row) => [row.id, row]));
        return buildLegalDebtWorkbook(
            ids.flatMap((id) => {
                const row = rows.get(id);
                if (!row) return [];
                const notes = row.notes.map((note) => ({ date: toDateString(note.date), text: note.text }));
                return [{ item: toItem(row), notes }];
            }),
        );
    }

    /** Excel'i okur, hiçbir şey kaydetmez */
    async previewImport(buffer: Buffer): Promise<LegalDebtPreview> {
        const { rows, skippedSheets } = await parseLegalDebtWorkbook(buffer);
        const [companies, existing] = await Promise.all([
            this.repository.listCompanies(),
            this.repository.listDebtors(),
        ]);

        const companiesByDebtor = new Map<string, Set<number>>();
        for (const debt of existing) {
            const key = companyKey(debt.debtorName);
            companiesByDebtor.set(key, (companiesByDebtor.get(key) ?? new Set()).add(debt.companyId));
        }

        const preview: LegalDebtPreview["rows"] = [];
        for (const row of rows) {
            const customers = await this.repository.customersNamed(row.debtorName);
            const customer = customers.length === 1 ? customers[0]! : null;
            const warnings = [...row.warnings];
            if (!customer) {
                warnings.push(
                    customers.length > 1
                        ? "Müşteri listesinde aynı adla birden fazla kayıt var; yazıldığı gibi eklenir"
                        : "Müşteri listesinde bulunamadı; yazıldığı gibi eklenir",
                );
            }
            preview.push({
                ...row,
                warnings,
                customerId: customer?.id ?? null,
                existingCompanyIds: [...(companiesByDebtor.get(companyKey(row.debtorName)) ?? [])],
            });
        }

        const units = [...new Set(rows.map((row) => row.unit))];
        return {
            rows: preview,
            units: units.map((unit) => ({ unit, companyId: guessCompany(unit, companies) })),
            skippedSheets,
        };
    }

    /** Ön izlemede onaylanan satırlar; ya hepsi eklenir ya hiçbiri */
    async importDebts(actor: LegalActor, rows: LegalDebtImportRow[]): Promise<number> {
        const companies = new Set((await this.repository.listCompanies()).map((company) => company.id));
        if (rows.some((row) => !companies.has(row.companyId))) throw notFound("Seçilen firmalardan biri bulunamadı.");
        for (const id of new Set(rows.flatMap((row) => row.customerId ?? []))) {
            if (!(await this.repository.countCustomer(id))) throw notFound("Eşleşen müşterilerden biri bulunamadı.");
        }

        const now = new Date();
        const today = todayString();
        const createdById = actor.id;
        return this.repository.createMany(
            rows.map((row) => {
                const date = row.date ? toDbDate(row.date) : null;
                const closed = row.stage === "CLOSED";
                const note = text(row.note);
                const previous = text(row.previousNotes);
                // Eski notlar son nottan sonraki tarihe düşmesin: listede "son not" yeni olan kalsın
                const previousDate = row.date && row.date < row.noteDate ? row.date : row.noteDate;
                const closedDate = row.date && row.date > row.noteDate ? row.date : row.noteDate;
                return {
                    companyId: row.companyId,
                    customerId: row.customerId,
                    debtorName: row.debtorName.trim(),
                    stage: row.stage,
                    // Bakiyesi sıfırlanan tahsil edilmiştir; kalanı olanın sonucunu kullanıcı girer
                    result: closed && row.balance !== null && row.balance <= 0 ? ("COLLECTED" as const) : null,
                    customerStatus: row.customerStatus,
                    noticeAmount: row.noticeAmount,
                    balance: row.balance,
                    balanceAt: row.balance === null ? null : toDbDate(row.noteDate > today ? today : row.noteDate),
                    contact: text(row.contact),
                    createdById,
                    createdAt: now,
                    steps: {
                        create: closed
                            ? [
                                  { stage: "NOTICE" as const, date, createdById },
                                  { stage: "CLOSED" as const, date: toDbDate(closedDate), createdById },
                              ]
                            : [{ stage: row.stage, date, createdById }],
                    },
                    notes: {
                        create: [
                            ...(previous ? [{ date: toDbDate(previousDate), text: previous, createdById }] : []),
                            ...(note ? [{ date: toDbDate(row.noteDate), text: note, createdById }] : []),
                        ],
                    },
                };
            }),
        );
    }
}
