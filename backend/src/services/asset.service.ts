import { access } from "node:fs/promises";

import type { AssetStatus } from "../generated/prisma/client.js";

import type { Permission } from "../constants/permissions.js";
import { AppError } from "../errors/app-error.js";
import type {
    AssetDetailRow,
    AssetEventRow,
    AssetListRow,
    AssetRepository,
    PersonAssetEventRow,
} from "../repositories/asset.repository.js";
import type {
    AssetCategoryItem,
    AssetDetail,
    AssetEventItem,
    AssetListItem,
    AssetPersonRef,
    AssetRef,
    AssignAssetInput,
    CreateAssetCategoryInput,
    CreateAssetInput,
    DisposeAssetInput,
    PersonAssetPeriod,
    PhoneOperatorItem,
    ReturnAssetInput,
    ReturnFromServiceInput,
    SendToServiceInput,
    UpdateAssetInput,
} from "../types/asset.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import {
    documentFilePath,
    documentMimeFor,
    removeDocumentFile,
} from "../utils/personnel-document-storage.js";
import { isUniqueConstraintError } from "../utils/prisma-errors.js";
import { cleanFileName, isInlineViewable } from "../utils/report-storage.js";
import { formatPhoneDisplay } from "../utils/phone.js";

/** İşlemi yapan kişi (personnel.service'teki Actor ile aynı yapı) */
export type AssetActor = {
    id: number;
    permissions: Permission[];
};

/** Tutanak dosyasını açmak için gerekenler (controller dosyayı gönderir) */
export type AssetReportFile = {
    path: string;
    fileName: string;
    mimeType: string;
    inline: boolean;
};

/* ------------------------------ Yardımcılar ------------------------------ */

/** undefined = dokunma, boş metin = null */
function text(value: string | null | undefined): string | null | undefined {
    if (value === undefined) return undefined;
    const trimmed = value?.trim();
    return trimmed ? trimmed : null;
}

/** "YYYY-MM-DD" → Date (UTC gece yarısı) */
function toDate(value: string): Date {
    return new Date(`${value}T00:00:00.000Z`);
}

function fromDate(value: Date): string;
function fromDate(value: Date | null): string | null;
function fromDate(value: Date | null): string | null {
    return value ? value.toISOString().slice(0, 10) : null;
}

/** Türkiye saatine göre bugünün tarihi: "YYYY-MM-DD" */
function today(): string {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Europe/Istanbul",
    }).format(new Date());
}

/** "2026-11-19" → "19.11.2026" (hata mesajları için) */
function trDate(value: string): string {
    const [y, m, d] = value.split("-");
    return `${d}.${m}.${y}`;
}

function isValidDateString(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && fromDate(date) === value;
}

function fullName(p: { firstName: string; lastName: string }): string {
    return `${p.firstName} ${p.lastName}`.trim();
}

function personRef(
    p: { id: number; firstName: string; lastName: string } | null,
): AssetPersonRef | null {
    return p ? { id: p.id, fullName: fullName(p) } : null;
}

function assetRef(
    a: { id: number; brand: string; modelName: string } | null,
): AssetRef | null {
    return a ? { id: a.id, label: `${a.brand} ${a.modelName}`.trim() } : null;
}

function forbidden(): AppError {
    return new AppError("Bu işlem için yetkiniz yok.", {
        statusCode: 403,
        code: "ASSET_FORBIDDEN",
    });
}

function notFound(message: string, code: string): AppError {
    return new AppError(message, { statusCode: HTTP_STATUS.NOT_FOUND, code });
}

function invalid(message: string, code: string): AppError {
    return new AppError(message, {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code,
    });
}

function conflict(message: string, code: string): AppError {
    return new AppError(message, { statusCode: HTTP_STATUS.CONFLICT, code });
}

/* ----------------------------- Telefon hattı ----------------------------- */

type PhoneLine = {
    phoneNumber: string | null;
    operatorId: number | null;
    operatorOther: string | null;
};

type PhoneLineInput = {
    phoneNumber?: string | null;
    operatorId?: number | null;
    operatorOther?: string | null;
};

const EMPTY_PHONE_LINE: PhoneLine = { phoneNumber: null, operatorId: null, operatorOther: null };

/**
 * Kategoriye göre hat türü:
 * - DESK: "Masa telefonu" (ya da adında "dahili" geçen) → sadece dahili numara
 * - MOBILE: adında "telefon" geçen diğerleri → cep numarası ve operatör
 * - null: telefon değil, hat bilgisi tutulmaz
 */
type PhoneLineKind = "MOBILE" | "DESK" | null;

function phoneLineKind(name: string | null | undefined): PhoneLineKind {
    const n = (name ?? "").toLocaleLowerCase("tr");
    if (n.includes("dahili") || (n.includes("masa") && n.includes("telefon"))) return "DESK";
    if (n.includes("telefon")) return "MOBILE";
    return null;
}

/** "5321234567" → "0 532 123 45 67" (kişi kartındaki şirket cebi bu biçimde yazılır) */
function formatMobile(digits: string): string {
    return digits.length === 10 ? formatPhoneDisplay(digits) : digits;
}

/** Eski biçim: "5321234567" → "0532 123 45 67" (önceden yazılmış kayıtlar için) */
function formatMobileLegacy(digits: string): string {
    return digits.length === 10
        ? `0${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 8)} ${digits.slice(8)}`
        : digits;
}

/** Kişi kartında bu numaranın yazılmış olabileceği biçimler (iadede silmek için) */
function mobileVariants(digits: string): string[] {
    return [digits, `0${digits}`, `+90${digits}`, `90${digits}`, formatMobile(digits), formatMobileLegacy(digits)];
}

/** Dahili: 2–6 hane, sadece rakam */
function normalizeExtension(value: string): string {
    const digits = value.replace(/\s/g, "");
    if (!/^\d{2,6}$/.test(digits)) {
        throw invalid("Dahili numara 2–6 haneli olmalıdır.", "ASSET_EXTENSION_INVALID");
    }
    return digits;
}

/** "0 532 123 45 67", "+90 532..." → "5321234567"; geçersizse hata */
function normalizePhone(value: string): string {
    let digits = value.replace(/\D/g, "");
    if (digits.length === 12 && digits.startsWith("90")) digits = digits.slice(2);
    if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
    if (!/^5\d{9}$/.test(digits)) {
        throw invalid(
            "Geçerli bir cep telefonu numarası girin (5XX XXX XX XX).",
            "ASSET_PHONE_INVALID",
        );
    }
    return digits;
}

const STATUS_LABELS: Record<AssetStatus, string> = {
    ASSIGNED: "zimmette",
    IN_STOCK: "depoda",
    FAULTY: "arızalı",
    IN_SERVICE: "serviste",
    DISPOSED: "imha edilmiş",
};

/**
 * Teslim tarihi bilinmeden aktarılan zimmetlerin hareket notu. Hareketin tarihi
 * aktarım günüdür; ekranda teslim tarihi yerine "—" gösterilir.
 */
export const UNKNOWN_ASSIGN_DATE_NOTE = "Teslim tarihi bilinmiyor";

/** Cihaz istenen durumda değilse anlaşılır bir hata */
function wrongStatus(current: AssetStatus, action: string): AppError {
    return conflict(
        `Cihaz şu an ${STATUS_LABELS[current]}; ${action} yapılamaz.`,
        "ASSET_INVALID_STATUS",
    );
}

/** Ekran güncel değilken başka biri cihazı değiştirdiyse */
function changedMeanwhile(): AppError {
    return conflict(
        "Cihazın durumu bu arada değişti. Sayfayı yenileyip tekrar deneyin.",
        "ASSET_STATUS_CHANGED",
    );
}

/* -------------------------------- Servis -------------------------------- */

export class AssetService {
    constructor(private readonly assetRepository: AssetRepository) { }

    /* ----------------------------- Kategoriler ----------------------------- */

    async listCategories(actor: AssetActor): Promise<AssetCategoryItem[]> {
        this.requireView(actor);
        const rows = await this.assetRepository.findCategories();
        return rows.sort((a, b) => a.name.localeCompare(b.name, "tr"));
    }

    /**
     * Yeni kategori. Aynı ad (büyük/küçük harf fark etmeden) varsa hata verir;
     * pasife alınmış aynı adlı kategori varsa onu yeniden açar.
     */
    async createCategory(
        actor: AssetActor,
        payload: CreateAssetCategoryInput,
    ): Promise<AssetCategoryItem> {
        this.requireEdit(actor);

        const name = text(payload.name);
        if (!name) throw invalid("Kategori adı zorunludur.", "ASSET_CATEGORY_NAME_REQUIRED");

        const existing = await this.assetRepository.findCategoryByName(name);
        if (existing?.isActive) {
            throw conflict(`"${existing.name}" kategorisi zaten var.`, "ASSET_CATEGORY_EXISTS");
        }
        if (existing) return this.assetRepository.reactivateCategory(existing.id);

        try {
            return await this.assetRepository.createCategory(name);
        } catch (error) {
            if (isUniqueConstraintError(error)) {
                throw conflict(`"${name}" kategorisi zaten var.`, "ASSET_CATEGORY_EXISTS");
            }
            throw error;
        }
    }

    /* ----------------------------- Operatörler ----------------------------- */

    async listPhoneOperators(actor: AssetActor): Promise<PhoneOperatorItem[]> {
        this.requireView(actor);
        return this.assetRepository.findPhoneOperators();
    }

    /* ------------------------------- Okuma ------------------------------- */

    async list(actor: AssetActor): Promise<AssetListItem[]> {
        this.requireView(actor);
        const rows = await this.assetRepository.findAll();
        return rows.map((row) => this.serialize(row));
    }

    async get(actor: AssetActor, assetId: number): Promise<AssetDetail> {
        this.requireView(actor);
        return this.detail(assetId);
    }

    /**
     * Kişi kartı: personelin zimmet dönemleri. Üzerindekiler önce,
     * sonra iade ettikleri (yeniden eskiye).
     */
    async listForPerson(actor: AssetActor, userId: number): Promise<PersonAssetPeriod[]> {
        this.requireView(actor);
        return this.buildPeriods(userId);
    }

    /** Zimmetlerim: oturumdaki kişinin kendi zimmet dönemleri */
    async listMine(actor: AssetActor): Promise<PersonAssetPeriod[]> {
        this.requireMine(actor);
        return this.buildPeriods(actor.id);
    }

    /** Zimmet dönemlerini hareketlerden çıkarır (yetki kontrolü çağıranda) */
    private async buildPeriods(userId: number): Promise<PersonAssetPeriod[]> {
        const user = await this.assetRepository.findUser(userId);
        if (!user) throw notFound("Personel bulunamadı.", "USER_NOT_FOUND");

        const events = await this.assetRepository.findPersonEvents(userId);
        const periods: PersonAssetPeriod[] = [];
        let open: PersonAssetEventRow | null = null;

        const close = (assigned: PersonAssetEventRow, returned: PersonAssetEventRow | null) => {
            const isCurrent =
                !returned &&
                assigned.asset.status === "ASSIGNED" &&
                assigned.asset.userId === userId;
            // Teslim tarihi bilinmeyen kayıt: hâlâ kişideyse cihazdaki tarihe bakılır
            // (sonradan girilmiş olabilir), değilse hareket notuna
            const unknownDate = isCurrent
                ? assigned.asset.assignedAt === null
                : (assigned.note ?? "").includes(UNKNOWN_ASSIGN_DATE_NOTE);
            periods.push({
                asset: {
                    id: assigned.asset.id,
                    brand: assigned.asset.brand,
                    model: assigned.asset.modelName,
                    serialNumber: assigned.asset.serialNumber,
                    category: assigned.asset.category,
                    status: assigned.asset.status,
                },
                isCurrent,
                assignment: {
                    eventId: assigned.id,
                    date: unknownDate ? null : fromDate(assigned.date),
                    note: assigned.note,
                    reportFileName: assigned.reportFileName,
                    replacedAsset: assetRef(assigned.relatedAsset),
                },
                return: returned
                    ? {
                        eventId: returned.id,
                        date: fromDate(returned.date),
                        faulty: returned.statusAfter === "FAULTY",
                        note: returned.note,
                        reportFileName: returned.reportFileName,
                        replacementAsset: assetRef(returned.relatedAsset),
                    }
                    : null,
            });
        };

        // Hareketler cihaz cihaz ve tarih sırasında: her "zimmetlendi" bir dönem açar,
        // aynı cihazın sonraki "iade alındı" kaydı o dönemi kapatır.
        for (const event of events) {
            if (open && open.assetId !== event.assetId) {
                close(open, null);
                open = null;
            }
            if (event.type === "ASSIGNED") {
                if (open) close(open, null);
                open = event;
            } else if (open) {
                close(open, event);
                open = null;
            }
        }
        if (open) close(open, null);

        return periods.sort((a, b) => {
            if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
            return (b.assignment.date ?? "").localeCompare(a.assignment.date ?? "") ||
                b.assignment.eventId - a.assignment.eventId;
        });
    }

    /* ---------------------------- Oluştur / düzenle ---------------------------- */

    /**
     * Yeni cihaz. Personel seçildiyse doğrudan zimmetlenir, seçilmediyse depoya girer.
     */
    async create(actor: AssetActor, payload: CreateAssetInput): Promise<AssetDetail> {
        this.requireEdit(actor);

        const brand = text(payload.brand);
        const model = text(payload.model);
        if (!brand || !model) {
            throw invalid("Marka ve model alanları zorunludur.", "ASSET_REQUIRED_FIELDS");
        }

        const category = await this.findActiveCategoryOrThrow(payload.categoryId);
        const phoneLine = await this.resolvePhoneLine(phoneLineKind(category.name), payload);

        const serialNumber = text(payload.serialNumber) ?? null;
        if (serialNumber) await this.ensureSerialIsFree(serialNumber);

        const userId = payload.userId ?? null;
        const assignedAt = text(payload.assignedAt) ?? today();
        this.checkDate(assignedAt, "Zimmet tarihi");

        if (userId) await this.findActiveUserOrThrow(userId);

        const replacesAssetId = userId
            ? await this.findReplacedAssetOrThrow(payload.replacesAssetId)
            : null;

        const note = text(payload.note) ?? null;
        const date = toDate(assignedAt);

        const assetId = await this.assetRepository.create(
            {
                categoryId: payload.categoryId,
                brand,
                modelName: model,
                serialNumber,
                specifications: text(payload.specifications) ?? null,
                status: userId ? "ASSIGNED" : "IN_STOCK",
                userId,
                assignedAt: userId ? date : null,
                ...phoneLine,
            },
            [
                {
                    type: "CREATED",
                    date,
                    statusAfter: "IN_STOCK",
                    actorId: actor.id,
                    note: userId ? null : note,
                },
                ...(userId
                    ? [{
                        type: "ASSIGNED" as const,
                        date,
                        statusAfter: "ASSIGNED" as const,
                        userId,
                        relatedAssetId: replacesAssetId,
                        note,
                        actorId: actor.id,
                    }]
                    : []),
            ],
            replacesAssetId,
        );

        if (userId) await this.linkLineToPerson(payload.categoryId, phoneLine.phoneNumber, userId);

        return this.detail(assetId);
    }

    /** Cihaz bilgilerini düzeltir. Durum değişiklikleri için ayrı işlemler var. */
    async update(
        actor: AssetActor,
        assetId: number,
        payload: UpdateAssetInput,
    ): Promise<AssetDetail> {
        this.requireEdit(actor);
        const current = await this.findAssetOrThrow(assetId);

        if (payload.brand !== undefined && !text(payload.brand)) {
            throw invalid("Marka alanı boş bırakılamaz.", "ASSET_BRAND_REQUIRED");
        }
        if (payload.model !== undefined && !text(payload.model)) {
            throw invalid("Model alanı boş bırakılamaz.", "ASSET_MODEL_REQUIRED");
        }
        const categoryChanged =
            payload.categoryId !== undefined && payload.categoryId !== current.categoryId;
        if (categoryChanged) await this.findActiveCategoryOrThrow(payload.categoryId!);

        // Kategori ya da hat bilgisi değiştiyse hat yeniden kontrol edilir.
        // Gönderilmeyen alanlar cihazdaki mevcut değerle tamamlanır.
        let phoneLine: PhoneLine | undefined;
        if (
            categoryChanged ||
            payload.phoneNumber !== undefined ||
            payload.operatorId !== undefined ||
            payload.operatorOther !== undefined
        ) {
            const category = await this.assetRepository.findCategoryById(
                payload.categoryId ?? current.categoryId,
            );
            phoneLine = await this.resolvePhoneLine(phoneLineKind(category?.name), {
                phoneNumber:
                    payload.phoneNumber !== undefined ? payload.phoneNumber : current.phoneNumber,
                operatorId:
                    payload.operatorId !== undefined ? payload.operatorId : current.operatorId,
                operatorOther:
                    payload.operatorOther !== undefined ? payload.operatorOther : current.operatorOther,
            });
        }

        const serialNumber = text(payload.serialNumber);
        if (serialNumber) await this.ensureSerialIsFree(serialNumber, assetId);

        // Zimmet tarihi sadece zimmetteki cihazda düzeltilebilir
        let assignmentEvent: { id: number; date: Date } | undefined;
        if (payload.assignedAt !== undefined) {
            if (current.status !== "ASSIGNED") {
                throw wrongStatus(current.status, "zimmet tarihi değişikliği");
            }
            this.checkDate(payload.assignedAt, "Zimmet tarihi");
            const event = await this.assetRepository.findCurrentAssignmentEvent(assetId);
            if (event) {
                const before = await this.assetRepository.findDateBeforeEvent(assetId, event.id);
                const beforeStr = before ? fromDate(before) : null;
                if (beforeStr && payload.assignedAt < beforeStr) {
                    throw invalid(
                        `Zimmet tarihi, cihazın bir önceki hareketinden (${trDate(beforeStr)}) önce olamaz.`,
                        "ASSET_DATE_ORDER",
                    );
                }
                assignmentEvent = { id: event.id, date: toDate(payload.assignedAt) };
            }
        }

        await this.assetRepository.update(
            assetId,
            {
                categoryId: payload.categoryId,
                brand: text(payload.brand) ?? undefined,
                modelName: text(payload.model) ?? undefined,
                serialNumber,
                specifications: text(payload.specifications),
                assignedAt: assignmentEvent?.date,
                ...(phoneLine ?? {}),
            },
            assignmentEvent,
        );

        // Zimmetteki hattın numarası ya da kategorisi değiştiyse kişinin kartı da güncellenir
        if (phoneLine && current.status === "ASSIGNED" && current.userId) {
            await this.unlinkLineFromPerson(current.categoryId, current.phoneNumber, current.userId);
            await this.linkLineToPerson(
                payload.categoryId ?? current.categoryId,
                phoneLine.phoneNumber,
                current.userId,
            );
        }

        return this.detail(assetId);
    }

    /* ------------------------------ Hareketler ------------------------------ */

    /** Depodaki cihazı personele zimmetler. */
    async assign(
        actor: AssetActor,
        assetId: number,
        payload: AssignAssetInput,
    ): Promise<AssetDetail> {
        this.requireEdit(actor);
        const current = await this.findAssetOrThrow(assetId);
        if (current.status !== "IN_STOCK") throw wrongStatus(current.status, "zimmet");

        await this.findActiveUserOrThrow(payload.userId);
        await this.checkMovementDate(assetId, payload.date, "Zimmet tarihi");

        const replacesAssetId = await this.findReplacedAssetOrThrow(
            payload.replacesAssetId,
            assetId,
        );

        const date = toDate(payload.date);
        const ok = await this.assetRepository.transition(
            assetId,
            ["IN_STOCK"],
            { status: "ASSIGNED", userId: payload.userId, assignedAt: date },
            {
                type: "ASSIGNED",
                date,
                statusAfter: "ASSIGNED",
                userId: payload.userId,
                relatedAssetId: replacesAssetId,
                note: text(payload.note) ?? null,
                actorId: actor.id,
            },
            replacesAssetId,
        );
        if (!ok) throw changedMeanwhile();

        await this.linkLineToPerson(current.categoryId, current.phoneNumber, payload.userId);

        return this.detail(assetId);
    }

    /** Personelden iade alır: sağlamsa depoya, arızalıysa "Arızalı"ya. */
    async returnAsset(
        actor: AssetActor,
        assetId: number,
        payload: ReturnAssetInput,
    ): Promise<AssetDetail> {
        this.requireEdit(actor);
        const current = await this.findAssetOrThrow(assetId);
        if (current.status !== "ASSIGNED") throw wrongStatus(current.status, "iade");

        await this.checkMovementDate(assetId, payload.date, "İade tarihi");

        const note = text(payload.note) ?? null;
        const statusAfter: AssetStatus = payload.faulty ? "FAULTY" : "IN_STOCK";

        const ok = await this.assetRepository.transition(
            assetId,
            ["ASSIGNED"],
            {
                status: statusAfter,
                userId: null,
                assignedAt: null,
                faultNote: payload.faulty ? note : null,
            },
            {
                type: "RETURNED",
                date: toDate(payload.date),
                statusAfter,
                userId: current.userId,
                note,
                actorId: actor.id,
            },
        );
        if (!ok) throw changedMeanwhile();

        await this.unlinkLineFromPerson(current.categoryId, current.phoneNumber, current.userId);

        return this.detail(assetId);
    }

    /** Arızalı (ya da depodaki) cihazı servise gönderir. */
    async sendToService(
        actor: AssetActor,
        assetId: number,
        payload: SendToServiceInput,
    ): Promise<AssetDetail> {
        this.requireEdit(actor);
        const current = await this.findAssetOrThrow(assetId);
        if (current.status !== "FAULTY" && current.status !== "IN_STOCK") {
            throw wrongStatus(current.status, "servise gönderme");
        }

        const vendor = text(payload.vendor);
        if (!vendor) throw invalid("Servis firması zorunludur.", "ASSET_SERVICE_VENDOR_REQUIRED");

        await this.checkMovementDate(assetId, payload.date, "Gönderim tarihi");

        const expectedAt = text(payload.expectedAt) ?? null;
        if (expectedAt) {
            if (!isValidDateString(expectedAt)) {
                throw invalid("Tahmini dönüş tarihi geçersiz.", "ASSET_INVALID_DATE");
            }
            if (expectedAt < payload.date) {
                throw invalid(
                    "Tahmini dönüş tarihi, gönderim tarihinden önce olamaz.",
                    "ASSET_DATE_ORDER",
                );
            }
        }

        // Açıklama girilmediyse iadede yazılan arıza açıklaması korunur
        const note = text(payload.note) ?? null;
        const faultNote = note ?? current.faultNote;

        const date = toDate(payload.date);
        const ok = await this.assetRepository.transition(
            assetId,
            ["FAULTY", "IN_STOCK"],
            {
                status: "IN_SERVICE",
                faultNote,
                serviceVendor: vendor,
                serviceSentAt: date,
                serviceExpectedAt: expectedAt ? toDate(expectedAt) : null,
                serviceTicketNo: text(payload.ticketNo) ?? null,
            },
            {
                type: "SENT_TO_SERVICE",
                date,
                statusAfter: "IN_SERVICE",
                serviceVendor: vendor,
                note: faultNote,
                actorId: actor.id,
            },
        );
        if (!ok) throw changedMeanwhile();

        return this.detail(assetId);
    }

    /** Servisten dönen cihaz: tamir edildiyse depoya, edilmediyse "Arızalı"ya. */
    async returnFromService(
        actor: AssetActor,
        assetId: number,
        payload: ReturnFromServiceInput,
    ): Promise<AssetDetail> {
        this.requireEdit(actor);
        const current = await this.findAssetOrThrow(assetId);
        if (current.status !== "IN_SERVICE") {
            throw wrongStatus(current.status, "servisten alma");
        }

        await this.checkMovementDate(assetId, payload.date, "Dönüş tarihi");

        const note = text(payload.note) ?? null;
        const statusAfter: AssetStatus = payload.fixed ? "IN_STOCK" : "FAULTY";

        const ok = await this.assetRepository.transition(
            assetId,
            ["IN_SERVICE"],
            {
                status: statusAfter,
                faultNote: payload.fixed ? null : (note ?? current.faultNote),
                serviceVendor: null,
                serviceSentAt: null,
                serviceExpectedAt: null,
                serviceTicketNo: null,
            },
            {
                type: "RETURNED_FROM_SERVICE",
                date: toDate(payload.date),
                statusAfter,
                serviceVendor: current.serviceVendor,
                note,
                actorId: actor.id,
            },
        );
        if (!ok) throw changedMeanwhile();

        return this.detail(assetId);
    }

    /**
     * Depodaki ya da arızalı cihazı imha eder. Kayıt silinmez; cihaz
     * "İmha edildi" durumuna geçer ve bundan sonra hiçbir işlem yapılamaz.
     * Zimmetteki cihaz önce iade alınmalı, servisteki önce servisten alınmalı.
     */
    async dispose(
        actor: AssetActor,
        assetId: number,
        payload: DisposeAssetInput,
    ): Promise<AssetDetail> {
        this.requireEdit(actor);
        const current = await this.findAssetOrThrow(assetId);
        if (current.status !== "IN_STOCK" && current.status !== "FAULTY") {
            throw wrongStatus(current.status, "imha");
        }

        const reason = text(payload.reason);
        if (!reason) throw invalid("İmha sebebi zorunludur.", "ASSET_DISPOSAL_REASON_REQUIRED");

        await this.checkMovementDate(assetId, payload.date, "İmha tarihi");

        const ok = await this.assetRepository.transition(
            assetId,
            ["IN_STOCK", "FAULTY"],
            { status: "DISPOSED" },
            {
                type: "DISPOSED",
                date: toDate(payload.date),
                statusAfter: "DISPOSED",
                note: reason,
                actorId: actor.id,
            },
        );
        if (!ok) throw changedMeanwhile();

        return this.detail(assetId);
    }

    /* ------------------------------ Tutanaklar ------------------------------ */

    /**
     * Zimmet, iade ya da imha hareketine tutanak yükler (varsa değiştirir).
     * Dosya bu noktada diske yazılmış durumda; kayıt yapılamazsa silinir.
     */
    async uploadEventReport(
        actor: AssetActor,
        assetId: number,
        eventId: number,
        file: Express.Multer.File | undefined,
    ): Promise<AssetDetail> {
        let saved = false;
        try {
            this.requireEdit(actor);

            if (!file) throw invalid("Tutanak dosyası seçilmedi.", "ASSET_REPORT_REQUIRED");

            const event = await this.findReportEventOrThrow(assetId, eventId);

            const mimeType = documentMimeFor(file.filename);
            if (!mimeType) {
                throw invalid(
                    "Yalnızca PDF, Word ve görsel dosyaları yüklenebilir.",
                    "INVALID_FILE_TYPE",
                );
            }

            await this.assetRepository.setEventReport(
                eventId,
                cleanFileName(file.originalname),
                file.filename,
            );
            saved = true;

            // Yeni dosya kaydedildikten sonra eski tutanağı temizle
            if (event.reportFilePath && event.reportFilePath !== file.filename) {
                await removeDocumentFile(event.reportFilePath);
            }

            return this.detail(assetId);
        } catch (error) {
            if (!saved && file?.filename) await removeDocumentFile(file.filename);
            throw error;
        }
    }

    async getEventReportFile(
        actor: AssetActor,
        assetId: number,
        eventId: number,
    ): Promise<AssetReportFile> {
        this.requireView(actor);
        const event = await this.findReportEventOrThrow(assetId, eventId);
        return this.reportFileOf(event);
    }

    /**
     * Zimmetlerim: kişi yalnızca kendisine ait zimmet ve iade tutanaklarını açabilir.
     * Başkasının hareketi istenirse "yok" denir (var olduğu da belli edilmez).
     */
    async getMyEventReportFile(
        actor: AssetActor,
        assetId: number,
        eventId: number,
    ): Promise<AssetReportFile> {
        this.requireMine(actor);
        const event = await this.assetRepository.findEvent(assetId, eventId);
        if (
            !event ||
            event.userId !== actor.id ||
            (event.type !== "ASSIGNED" && event.type !== "RETURNED")
        ) {
            throw notFound("Hareket bulunamadı.", "ASSET_EVENT_NOT_FOUND");
        }
        return this.reportFileOf(event);
    }

    private async reportFileOf(event: {
        reportFilePath: string | null;
        reportFileName: string | null;
    }): Promise<AssetReportFile> {
        if (!event.reportFilePath || !event.reportFileName) {
            throw notFound("Bu harekete ait tutanak yok.", "ASSET_REPORT_NOT_FOUND");
        }

        const mimeType = documentMimeFor(event.reportFilePath);
        if (!mimeType) {
            throw invalid("Tutanak dosya türü desteklenmiyor.", "INVALID_FILE_TYPE");
        }

        const filePath = documentFilePath(event.reportFilePath);
        try {
            await access(filePath);
        } catch {
            throw notFound("Tutanak dosyası bulunamadı.", "ASSET_REPORT_FILE_NOT_FOUND");
        }

        return {
            path: filePath,
            fileName: event.reportFileName,
            mimeType,
            inline: isInlineViewable(mimeType),
        };
    }

    /* -------------------- Kişi kartıyla eşleme (telefon hattı) -------------------- */

    /**
     * Zimmetlenen cihaz bir hatsa numarayı kişinin kartına yazar:
     * masa telefonu → dahili, cep telefonu → şirket cebi.
     * Zimmet kaydedildikten sonra çalışır; kart güncellenemezse zimmet bozulmaz.
     */
    private async linkLineToPerson(
        categoryId: number,
        phoneNumber: string | null,
        userId: number | null,
    ): Promise<void> {
        if (!phoneNumber || !userId) return;
        try {
            const category = await this.assetRepository.findCategoryById(categoryId);
            const kind = phoneLineKind(category?.name);
            if (!kind) return;
            const value = kind === "MOBILE" ? formatMobile(phoneNumber) : phoneNumber;
            await this.assetRepository.setPersonLine(kind, userId, value);
        } catch (error) {
            console.error("Zimmetteki hat kişi kartına yazılamadı:", error);
        }
    }

    /** İadede numarayı kişinin kartından siler (kartta hâlâ aynı numara varsa). */
    private async unlinkLineFromPerson(
        categoryId: number,
        phoneNumber: string | null,
        userId: number | null,
    ): Promise<void> {
        if (!phoneNumber || !userId) return;
        try {
            const category = await this.assetRepository.findCategoryById(categoryId);
            const kind = phoneLineKind(category?.name);
            if (!kind) return;
            const values = kind === "MOBILE" ? mobileVariants(phoneNumber) : [phoneNumber];
            await this.assetRepository.clearPersonLine(kind, userId, values);
        } catch (error) {
            console.error("İade edilen hat kişi kartından silinemedi:", error);
        }
    }

    /* ------------------------------ Kontroller ------------------------------ */

    private requireView(actor: AssetActor): void {
        if (!actor.permissions.includes("assets:view")) throw forbidden();
    }

    /** Zimmetlerim: kişinin kendi zimmetlerini görme izni */
    private requireMine(actor: AssetActor): void {
        if (!actor.permissions.includes("my-assets:view")) throw forbidden();
    }

    private requireEdit(actor: AssetActor): void {
        if (
            !actor.permissions.includes("assets:view") ||
            !actor.permissions.includes("assets:edit")
        ) {
            throw forbidden();
        }
    }

    private async findAssetOrThrow(assetId: number) {
        const asset = await this.assetRepository.findPlain(assetId);
        if (!asset) throw notFound("Cihaz bulunamadı.", "ASSET_NOT_FOUND");
        return asset;
    }

    private async findActiveCategoryOrThrow(categoryId: number) {
        const category = await this.assetRepository.findCategoryById(categoryId);
        if (!category || !category.isActive) {
            throw invalid("Kategori bulunamadı.", "ASSET_CATEGORY_NOT_FOUND");
        }
        return category;
    }

    /**
     * Cep telefonunda numara ve operatör zorunlu: operatör ya listeden seçilir
     * ya da "Diğer" ile elle yazılır. Masa telefonunda sadece dahili numara
     * (phoneNumber alanında) tutulur. Diğer kategorilerde hat bilgisi silinir.
     */
    private async resolvePhoneLine(kind: PhoneLineKind, input: PhoneLineInput): Promise<PhoneLine> {
        if (!kind) return EMPTY_PHONE_LINE;

        if (kind === "DESK") {
            const rawExtension = text(input.phoneNumber);
            if (!rawExtension) throw invalid("Dahili numara zorunludur.", "ASSET_EXTENSION_REQUIRED");
            return { phoneNumber: normalizeExtension(rawExtension), operatorId: null, operatorOther: null };
        }

        const rawPhone = text(input.phoneNumber);
        if (!rawPhone) throw invalid("Telefon numarası zorunludur.", "ASSET_PHONE_REQUIRED");
        const phoneNumber = normalizePhone(rawPhone);

        const operatorId = input.operatorId ?? null;
        const operatorOther = text(input.operatorOther) ?? null;
        if (operatorId && operatorOther) {
            throw invalid(
                "Operatör listeden seçilir ya da 'Diğer' ile yazılır; ikisi birden olamaz.",
                "ASSET_OPERATOR_CONFLICT",
            );
        }
        if (!operatorId && !operatorOther) {
            throw invalid("Operatör seçilmelidir.", "ASSET_OPERATOR_REQUIRED");
        }
        if (operatorId) {
            const operator = await this.assetRepository.findPhoneOperatorById(operatorId);
            if (!operator || !operator.isActive) {
                throw invalid("Operatör bulunamadı.", "ASSET_OPERATOR_NOT_FOUND");
            }
        }

        return { phoneNumber, operatorId, operatorOther };
    }

    private async findActiveUserOrThrow(userId: number): Promise<void> {
        const user = await this.assetRepository.findUser(userId);
        if (!user) throw notFound("Personel bulunamadı.", "USER_NOT_FOUND");
        if (!user.isActive) {
            throw invalid(
                `${fullName(user)} pasif durumda; zimmet yapılamaz.`,
                "USER_INACTIVE",
            );
        }
    }

    /** Değişimde yerine verilen (arızalı iade edilmiş) cihaz */
    private async findReplacedAssetOrThrow(
        replacesAssetId: number | null | undefined,
        selfId?: number,
    ): Promise<number | null> {
        if (!replacesAssetId) return null;
        if (replacesAssetId === selfId) {
            throw invalid("Cihaz kendi yerine verilemez.", "ASSET_REPLACES_SELF");
        }
        const replaced = await this.assetRepository.findPlain(replacesAssetId);
        if (!replaced) {
            throw notFound("Yerine verilen cihaz bulunamadı.", "ASSET_NOT_FOUND");
        }
        return replacesAssetId;
    }

    private async ensureSerialIsFree(serialNumber: string, exceptId?: number): Promise<void> {
        const other = await this.assetRepository.findBySerialNumber(serialNumber, exceptId);
        if (other) {
            throw conflict(
                `Bu seri numarası başka bir cihazda kayıtlı: ${other.brand} ${other.modelName}.`,
                "ASSET_SERIAL_EXISTS",
            );
        }
    }

    /** Geçerli bir tarih ve bugünden sonra değil */
    private checkDate(value: string, label: string): void {
        if (!isValidDateString(value)) {
            throw invalid(`${label} geçersiz.`, "ASSET_INVALID_DATE");
        }
        if (value > today()) {
            throw invalid(`${label} bugünden sonra olamaz.`, "ASSET_FUTURE_DATE");
        }
    }

    /** Yeni hareket, cihazın son hareketinden önceki bir tarihe yazılamaz */
    private async checkMovementDate(
        assetId: number,
        value: string,
        label: string,
    ): Promise<void> {
        this.checkDate(value, label);
        const last = await this.assetRepository.findLastEventDate(assetId);
        const lastStr = last ? fromDate(last) : null;
        if (lastStr && value < lastStr) {
            throw invalid(
                `${label}, cihazın son hareketinden (${trDate(lastStr)}) önce olamaz.`,
                "ASSET_DATE_ORDER",
            );
        }
    }

    private async findReportEventOrThrow(assetId: number, eventId: number) {
        const event = await this.assetRepository.findEvent(assetId, eventId);
        if (!event) throw notFound("Hareket bulunamadı.", "ASSET_EVENT_NOT_FOUND");
        if (event.type !== "ASSIGNED" && event.type !== "RETURNED" && event.type !== "DISPOSED") {
            throw invalid(
                "Tutanak sadece zimmet, iade ve imha hareketlerine eklenebilir.",
                "ASSET_REPORT_EVENT_TYPE",
            );
        }
        return event;
    }

    /* ----------------------------- Serileştirme ----------------------------- */

    private async detail(assetId: number): Promise<AssetDetail> {
        const row = await this.assetRepository.findById(assetId);
        if (!row) throw notFound("Cihaz bulunamadı.", "ASSET_NOT_FOUND");
        return this.serializeDetail(row);
    }

    private serialize(row: AssetListRow): AssetListItem {
        const lastHolderEvent = row.events[0] ?? null;
        const isAssigned = row.status === "ASSIGNED";
        const assignment =
            isAssigned && lastHolderEvent?.type === "ASSIGNED" ? lastHolderEvent : null;
        const lastReturn =
            !isAssigned && lastHolderEvent?.type === "RETURNED" ? lastHolderEvent : null;
        const disposal =
            row.status === "DISPOSED" && lastHolderEvent?.type === "DISPOSED" ? lastHolderEvent : null;

        return {
            id: row.id,
            category: row.category,
            brand: row.brand,
            model: row.modelName,
            serialNumber: row.serialNumber,
            specifications: row.specifications,
            status: row.status,

            phoneNumber: row.phoneNumber,
            operator: row.operator,
            operatorOther: row.operatorOther,

            holder: isAssigned ? personRef(row.user) : null,
            assignedAt: isAssigned ? fromDate(row.assignedAt) : null,

            lastHolder: lastReturn ? personRef(lastReturn.user) : null,
            returnedAt: lastReturn ? fromDate(lastReturn.date) : null,

            faultNote: row.faultNote,
            service:
                row.status === "IN_SERVICE"
                    ? {
                        vendor: row.serviceVendor,
                        sentAt: fromDate(row.serviceSentAt),
                        expectedAt: fromDate(row.serviceExpectedAt),
                        ticketNo: row.serviceTicketNo,
                    }
                    : null,

            currentAssignment: assignment
                ? {
                    eventId: assignment.id,
                    reportFileName: assignment.reportFileName,
                    replacedAsset: assetRef(assignment.relatedAsset),
                }
                : null,

            disposal: disposal
                ? {
                    eventId: disposal.id,
                    date: fromDate(disposal.date),
                    reason: disposal.note,
                    reportFileName: disposal.reportFileName,
                }
                : null,

            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
        };
    }

    private serializeDetail(row: AssetDetailRow): AssetDetail {
        return {
            ...this.serialize(row),
            events: row.history.map((e) => this.serializeEvent(e)),
        };
    }

    private serializeEvent(e: AssetEventRow): AssetEventItem {
        return {
            id: e.id,
            type: e.type,
            date: fromDate(e.date),
            statusAfter: e.statusAfter,
            person: personRef(e.user),
            relatedAsset: assetRef(e.relatedAsset),
            serviceVendor: e.serviceVendor,
            note: e.note,
            reportFileName: e.reportFileName,
            actor: personRef(e.actor),
            createdAt: e.createdAt.toISOString(),
        };
    }
}