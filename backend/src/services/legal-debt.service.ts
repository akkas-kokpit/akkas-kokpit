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
    TransferLegalDebtInput,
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
import { copyLegalFile, legalFilePath, legalMimeFor, removeLegalFile } from "../utils/legal-storage.js";
import { cleanFileName, isInlineViewable } from "../utils/report-storage.js";
import { companyKey } from "./customer-registry.js";
import type { LegalService } from "./legal.service.js";

/* ------------------------------ Yardımcılar ------------------------------ */

/** undefined = dokunma, boş metin = null */
function text(value: string | null | undefined): string | null | undefined {
    if (value === undefined) return undefined;
    return value?.trim() || null;
}

function dbDate(value: string | null | undefined): Date | null | undefined {
    return value ? toDbDate(value) : (value as null | undefined);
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

/** Kuruş hatası birikmesin diye kuruş üzerinden toplanır */
function total(payments: { amount: { toString(): string } }[]): number {
    return Math.round(payments.reduce((sum, item) => sum + Number(item.amount) * 100, 0)) / 100;
}

function toItem(row: LegalDebtRow | LegalDebtDetailRow | LegalDebtExportRow): LegalDebtItem {
    const note = row.notes[0];
    /** "2026-12" */
    const month = todayString().slice(0, 7);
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
        noticeDate: toDateStringOrNull(row.noticeDate),
        noticeSentAt: toDateStringOrNull(row.noticeSentAt),
        noticeDeliveredAt: toDateStringOrNull(row.noticeDeliveredAt),
        noticeAmount: numberOrNull(row.noticeAmount),
        accelerationAmount: numberOrNull(row.accelerationAmount),
        balance: numberOrNull(row.balance),
        balanceDate: dayOf(row.balanceAt),
        contact: row.contact,
        collected: total(row.payments),
        collectedThisMonth: total(row.payments.filter((item) => toDateString(item.date).startsWith(month))),
        lastNote: note ? { date: toDateString(note.date), text: note.text } : null,
        caseId: row.cases[0]?.id ?? null,
    };
}

/** Hukuki dosyada da gösterilir (aktarılan alacak) */
export function toDebtDetail(row: LegalDebtDetailRow): LegalDebtDetail {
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
        return toDebtDetail(await this.row(actor, id));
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

    async create(actor: LegalActor, values: CreateLegalDebtInput): Promise<LegalDebtDetail> {
        const input = await this.withCustomer(values);
        await this.assertRelations(input);
        // İhtar aşamasıyla açılan kayıtta ihtar tarihi, aşamanın tarihidir
        const noticeDate = input.stage === "NOTICE" ? input.date : (input.noticeDate ?? null);
        this.assertNoticeDates(noticeDate, input.noticeSentAt ?? null, input.noticeDeliveredAt ?? null);
        const id = await this.repository.create({
            ...this.data({ ...input, noticeDate }),
            stage: input.stage,
            balanceAt: input.balance == null ? null : new Date(),
            createdById: actor.id,
            steps: { create: { stage: input.stage, ...this.stepData(input), createdById: actor.id } },
        });
        return this.get(actor, id);
    }

    async update(actor: LegalActor, id: number, values: UpdateLegalDebtInput): Promise<LegalDebtDetail> {
        const current = await this.row(actor, id);
        const input = await this.withCustomer(values, current);
        await this.assertRelations(input, current);
        const noticeDate = input.noticeDate === undefined ? toDateStringOrNull(current.noticeDate) : input.noticeDate;
        const sentAt = input.noticeSentAt === undefined ? toDateStringOrNull(current.noticeSentAt) : input.noticeSentAt;
        this.assertNoticeDates(noticeDate, sentAt, input.noticeDeliveredAt ?? null);
        if (noticeDate !== toDateStringOrNull(current.noticeDate)) {
            await this.repository.setNoticeStepDate(id, noticeDate === null ? null : toDbDate(noticeDate), actor.id);
        }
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
        if (current.caseId !== null) {
            throw invalid(
                "Bu alacak Hukuki Dosyalar'a aktarıldı ve orada kullanılıyor. Kaldırmak için önce aktarma aşamasını geri alın.",
                "LEGAL_DEBT_TRANSFERRED",
            );
        }
        await this.repository.update(id, this.removed(actor));
        return current;
    }

    /**
     * Borçlu yalnızca müşteri listesinden seçilir, adı kayıttan alınır. Borçlusu değişmeyen
     * kayıt (Excel'den gelen, listede olmayan firma dahil) olduğu gibi düzenlenebilir.
     */
    private async withCustomer<T extends UpdateLegalDebtInput>(
        input: T,
        current?: { customerId: number | null; debtorName: string },
    ): Promise<T> {
        const customerId = input.customerId === undefined ? (current?.customerId ?? null) : input.customerId;
        if (current && customerId === current.customerId) {
            if (customerId !== null || input.debtorName.trim() === current.debtorName) {
                return { ...input, customerId, debtorName: current.debtorName };
            }
        }
        const customer = customerId === null ? null : await this.repository.findCustomer(customerId);
        if (!customer) throw invalid("Borçlu müşteriyi müşteri listesinden seçin.", "LEGAL_DEBT_CUSTOMER");
        return { ...input, customerId, debtorName: customer.name };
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
            noticeDate: dbDate(input.noticeDate),
            noticeSentAt: dbDate(input.noticeSentAt),
            // Tarih yalnızca tebliğ edilen ihtarda kalır
            noticeDeliveredAt:
                input.noticeDelivery === undefined
                    ? undefined
                    : dbDate(input.noticeDelivery === "DELIVERED" ? (input.noticeDeliveredAt ?? null) : null),
            noticeAmount: input.noticeAmount,
            accelerationAmount: input.accelerationAmount,
            balance: input.balance,
            contact: text(input.contact),
        };
    }

    /** Sıra: ihtar → gönderim → tebliğ; girilmeyen tarihe bakılmaz */
    private assertNoticeDates(noticeDate: string | null, sentAt: string | null, deliveredAt: string | null): void {
        if (noticeDate && sentAt && sentAt < noticeDate) {
            throw invalid("Gönderildiği tarih, ihtar tarihinden önce olamaz.", "LEGAL_DEBT_NOTICE_DATES");
        }
        if (noticeDate && deliveredAt && deliveredAt < noticeDate) {
            throw invalid("Tebliğ tarihi, ihtar tarihinden önce olamaz.", "LEGAL_DEBT_NOTICE_DATES");
        }
        if (sentAt && deliveredAt && deliveredAt < sentAt) {
            throw invalid("Tebliğ tarihi, ihtarın gönderildiği tarihten önce olamaz.", "LEGAL_DEBT_NOTICE_DATES");
        }
    }

    /** Değişmeyen avukat ve sorumluya bakılmaz: ayrılan kişinin dosyası yine düzenlenebilsin */
    private async assertRelations(
        input: UpdateLegalDebtInput,
        current?: { companyId: number; lawyerId: number | null; collectorId: number | null },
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
        if (input.stage === "NOTICE") {
            this.assertNoticeDates(
                input.date,
                toDateStringOrNull(current.noticeSentAt),
                toDateStringOrNull(current.noticeDeliveredAt),
            );
        }
        await this.repository.update(id, {
            stage: input.stage,
            ...(input.stage === "NOTICE" && { noticeDate: toDbDate(input.date) }),
            // Kapanan dosya yeniden açılırsa sonucu silinir
            result: input.stage === "CLOSED" ? input.result : null,
            updatedById: actor.id,
            steps: { create: { stage: input.stage, ...this.stepData(input), createdById: actor.id } },
        });
        return this.get(actor, id);
    }

    /**
     * İcradaki alacak Hukuki Dosyalar'a geçer. Notlar ve belgeler dosyaya kopyalanır;
     * ödemeler, aşamalar, tebliğ ve iletişim bağlı kayıttan gösterilir (LegalCase.debtId).
     * Alacak kaydı "Hukuki dosyaya aktarıldı" aşamasıyla burada da kalır.
     */
    async transfer(actor: LegalActor, id: number, input: TransferLegalDebtInput): Promise<LegalDebtDetail> {
        const debt = await this.row(actor, id);
        if (debt.cases.length > 0) throw invalid("Bu alacak zaten aktarılmış.", "LEGAL_DEBT_TRANSFERRED");
        if (debt.stage !== "ENFORCEMENT") {
            throw invalid("Yalnızca icra aşamasındaki alacak hukuki dosyaya aktarılır.", "LEGAL_DEBT_NOT_ENFORCEMENT");
        }

        const enforcement = debt.steps.filter((step) => step.stage === "ENFORCEMENT").at(-1);
        const court = text(input.court) ?? null;
        const fileNo = text(input.fileNo) ?? null;
        const existing = await this.legal.findSameCase({ court, fileNo, counterparty: debt.debtorName });
        if (existing?.debtId) {
            throw invalid("Bu birim ve dosya numarası başka bir alacağa bağlı.", "LEGAL_CASE_LINKED");
        }
        if (existing && !input.useExisting) {
            throw new AppError(
                "Bu dosya Hukuki Dosyalar'da zaten kayıtlı. Onaylarsanız yeni dosya açılmaz, alacağın bilgileri o dosyaya eklenir.",
                { statusCode: HTTP_STATUS.CONFLICT, code: "LEGAL_CASE_EXISTS" },
            );
        }

        const fields = {
            court,
            fileNo,
            counterparty: debt.debtorName,
            partyRole: "CLAIMANT" as const,
            lawyerId: debt.lawyerId,
            amount: debt.balance === null || Number(debt.balance) < 0 ? null : debt.balance,
            openedAt: input.type === "ENFORCEMENT" ? (enforcement?.date ?? null) : toDbDate(input.date),
        };

        const copied: string[] = [];
        try {
            const documents = [];
            for (const item of [...debt.documents].reverse()) {
                const storedName = await copyLegalFile(item.storedName).catch(() => {
                    throw invalid(
                        `"${item.fileName}" belgesi sunucuda bulunamadı. Belgeyi yeniden yükleyip tekrar deneyin.`,
                        "LEGAL_FILE_MISSING",
                    );
                });
                copied.push(storedName);
                const { type, fileName, mimeType, size, createdById, createdAt } = item;
                documents.push({ type, fileName, storedName, mimeType, size, createdById, createdAt });
            }
            await this.repository.transfer(
                id,
                existing?.id ?? {
                    companyId: debt.companyId,
                    type: input.type,
                    status: "PENDING",
                    ...fields,
                    createdById: actor.id,
                },
                // Var olan dosyada avukatın girdikleri değişmez, yalnızca boş alanlar dolar
                existing ? { ...(await this.legal.emptyFields(existing.id, fields)), updatedById: actor.id } : {},
                {
                    notes: [...debt.notes]
                        .reverse()
                        .map(({ date, text: body, createdById, createdAt }) => ({ date, text: body, createdById, createdAt })),
                    documents,
                },
                { date: toDbDate(input.date), fileNo, note: text(input.note) ?? null, createdById: actor.id },
            );
        } catch (error) {
            await Promise.all(copied.map(removeLegalFile));
            throw error;
        }
        return this.get(actor, id);
    }

    async updateStep(actor: LegalActor, id: number, input: LegalDebtStepInput): Promise<LegalDebtDetail> {
        const step = await this.repository.findStep(id);
        if (!step) throw notFound("Aşama kaydı bulunamadı.");
        if (step.stage === "NOTICE") {
            const { noticeSentAt, noticeDeliveredAt } = await this.row(actor, step.debtId);
            this.assertNoticeDates(
                input.date,
                toDateStringOrNull(noticeSentAt),
                toDateStringOrNull(noticeDeliveredAt),
            );
            await this.repository.update(step.debtId, { noticeDate: toDbDate(input.date) });
        }
        await this.repository.updateStep(id, { ...this.stepData(input), updatedById: actor.id });
        return this.touched(actor, step.debtId);
    }

    /** Yanlış geçiş geri alınır: yalnızca son aşama, dosya bir öncekine döner */
    async deleteStep(actor: LegalActor, id: number): Promise<LegalDebtDetail> {
        const step = await this.repository.findStep(id);
        if (!step) throw notFound("Aşama kaydı bulunamadı.");
        const { steps } = await this.row(actor, step.debtId);
        const previous = steps.at(-2);
        if (steps.at(-1)?.id !== id || !previous) {
            throw invalid("Yalnızca son aşama geri alınabilir.", "LEGAL_DEBT_STEP_LOCKED");
        }
        await this.repository.updateStep(id, this.removed(actor));
        if (step.stage === "TRANSFERRED") await this.repository.unlinkCases(step.debtId);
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
                    // Excel'deki tarih ihtar tarihidir; gönderildiği tarih orada yoktur
                    noticeDate: row.stage === "NOTICE" || closed ? date : null,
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
