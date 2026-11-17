import { access } from "node:fs/promises";

import type {
    AssetCategory,
    Prisma,
    SensitiveAction,
    UserRole,
} from "../generated/prisma/client.js";

import { AppError } from "../errors/app-error.js";
import type {
    DependentRow,
    DocumentRow,
    GmailAccountRow,
    PersonnelRepository,
    ProfileWithRelations,
    SensitiveLogEntry,
} from "../repositories/personnel.repository.js";
import type { UserRepository } from "../repositories/user.repository.js";
import {
    PERSONNEL_DOCUMENT_TYPES,
    type CreateGmailAccountInput,
    type DependentInput,
    type DependentItem,
    type EmergencyContactInput,
    type EmergencyContactItem,
    type GroupCompanyInput,
    type GroupCompanyItem,
    type JobTitleInput,
    type JobTitleItem,
    type PersonnelDocumentItem,
    type PersonnelGmailAccountItem,
    type PersonnelDocumentTypeValue,
    type PersonnelProfileItem,
    type RevealableField,
    type SensitiveLogItem,
    type UpdateGmailAccountInput,
    type UpdateProfileInput,
    type UploadDocumentInput,
} from "../types/personnel.js";
import { decrypt, encrypt } from "../utils/crypto.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { maskIban, maskTcNo } from "../utils/mask.js";
import {
    documentFilePath,
    documentMimeFor,
    removeDocumentFile,
} from "../utils/personnel-document-storage.js";
import { isUniqueConstraintError } from "../utils/prisma-errors.js";
import { cleanFileName, isInlineViewable } from "../utils/report-storage.js";

import type { Permission } from "../constants/permissions.js";

export type PersonnelAssetInput = {
    category: AssetCategory;
    /** Kategori OTHER ise zorunlu: demirbaşın ne olduğu */
    categoryOther?: string | null;
    pcBrand: string;
    pcModel: string;
    specifications?: string | null;
    receivedAt: string;
    returnedAt?: string | null;
    isChanged?: boolean;
    hasFault?: boolean;
    changeReason?: string | null;
};

export type UpdatePersonnelAssetInput =
    Partial<PersonnelAssetInput>;

export type Actor = {
    id: number;
    role: UserRole;
    permissions: Permission[];
};

export function canViewSensitive(actor: Actor): boolean {
    return actor.permissions.includes("people:profile:sensitive");
}


/** Evrak dosyasını açmak için gerekenler (controller dosyayı gönderir). */
export type DocumentFile = {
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

/** "YYYY-MM-DD" → Date (UTC gece yarısı). undefined = dokunma */
function toDate(value: string | null | undefined): Date | null | undefined {
    if (value === undefined) return undefined;
    if (value === null) return null;
    return new Date(`${value}T00:00:00.000Z`);
}

function fromDate(value: Date | null): string | null {
    return value ? value.toISOString().slice(0, 10) : null;
}

function normalizeTcNo(value: string | null | undefined) {
    const t = text(value);
    return t ? t.replace(/\D/g, "") : t;
}

function normalizeIban(value: string | null | undefined) {
    const t = text(value);
    return t ? t.replace(/\s+/g, "").toUpperCase() : t;
}

function maskOrNull(
    enc: string | null | undefined,
    mask: (v: string) => string,
): string | null {
    return enc ? mask(decrypt(enc)) : null;
}

function notFound(message: string, code: string): AppError {
    return new AppError(message, { statusCode: HTTP_STATUS.NOT_FOUND, code });
}

function forbidden(): AppError {
    return new AppError("Bu bilgiyi görüntüleme yetkiniz yok.", {
        statusCode: 403,
        code: "SENSITIVE_FORBIDDEN",
    });
}

function invalid(message: string, code: string): AppError {
    return new AppError(message, {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code,
    });
}

/**
 * Zimmet kategorisi "Diğer" ise açıklama zorunludur; diğer kategorilerde
 * açıklama tutulmaz (null). Kayıtta saklanacak değeri döndürür.
 */
function assetCategoryOther(
    category: AssetCategory,
    value: string | null | undefined,
): string | null {
    if (category !== "OTHER") return null;
    const other = text(value) ?? null;
    if (!other) {
        throw invalid(
            "\"Diğer\" seçildiğinde demirbaşın ne olduğu yazılmalı.",
            "ASSET_CATEGORY_OTHER_REQUIRED",
        );
    }
    return other;
}

/** Geçerli bir "YYYY-MM-DD" tarihi mi? (2026-02-30 gibi tarihler reddedilir) */
function isValidDateString(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && fromDate(date) === value;
}

/** Evrak formundaki alanları doğrular ve temizler. */
function parseDocumentInput(payload: UploadDocumentInput): {
    type: PersonnelDocumentTypeValue;
    title: string | null;
    validUntil: string | null;
} {
    const type = payload.type?.trim();
    if (!type || !PERSONNEL_DOCUMENT_TYPES.includes(type as PersonnelDocumentTypeValue)) {
        throw invalid("Evrak türü seçilmedi.", "DOCUMENT_TYPE_REQUIRED");
    }

    const title = text(payload.title) ?? null;
    if (type === "OTHER" && !title) {
        throw invalid("\"Diğer\" seçildiğinde evrak adı yazılmalı.", "DOCUMENT_TITLE_REQUIRED");
    }
    if (title && title.length > 120) {
        throw invalid("Evrak adı en fazla 120 karakter olabilir.", "DOCUMENT_TITLE_TOO_LONG");
    }

    const validUntil = text(payload.validUntil) ?? null;
    if (validUntil && !isValidDateString(validUntil)) {
        throw invalid("Geçerlilik tarihi hatalı.", "DOCUMENT_VALID_UNTIL_INVALID");
    }

    return { type: type as PersonnelDocumentTypeValue, title, validUntil };
}

/**
 * Şifreli bir alanın yeni değerini hesaplar.
 * - next undefined → alana dokunulmaz, kayıt yok
 * - değer aynı → yeniden yazılmaz, kayıt yok (gereksiz log oluşmasın)
 * - değişti → UPDATE, silindi → CLEAR
 */
function diffSecret(
    currentEnc: string | null | undefined,
    next: string | null | undefined,
): { enc: string | null | undefined; action: SensitiveAction | null } {
    if (next === undefined) return { enc: undefined, action: null };

    const current = currentEnc ? decrypt(currentEnc) : null;
    if (current === next) return { enc: undefined, action: null };

    return next === null
        ? { enc: null, action: "CLEAR" }
        : { enc: encrypt(next), action: "UPDATE" };
}

/* -------------------------------- Servis -------------------------------- */

export class PersonnelService {
    constructor(
        private readonly personnelRepository: PersonnelRepository,
        private readonly userRepository: UserRepository,
    ) { }

    /* ------------------------------ Profil ------------------------------ */

    async getProfile(actor: Actor, userId: number): Promise<PersonnelProfileItem> {
        await this.findUserOrThrow(userId);
        const profile = await this.personnelRepository.findProfile(userId);
        return this.serialize(userId, profile, canViewSensitive(actor));
    }

    /**
     * Kişinin kendi kartı. Yetkisi ne olursa olsun hassas bilgiler
     * (TC, IBAN, aile, şahsi iletişim...) bu yanıtta yer almaz.
     */
    async getOwnProfile(actor: Actor): Promise<PersonnelProfileItem> {
        await this.findUserOrThrow(actor.id);
        const profile = await this.personnelRepository.findProfile(actor.id);
        return this.serialize(actor.id, profile, false);
    }

    async updateProfile(
        actor: Actor,
        userId: number,
        payload: UpdateProfileInput,
        ipAddress?: string,
    ): Promise<PersonnelProfileItem> {
        await this.findUserOrThrow(userId);

        if (payload.companyId) await this.findCompanyOrThrow(payload.companyId);
        if (payload.jobTitleId) await this.findJobTitleOrThrow(payload.jobTitleId);

        const secrets = await this.personnelRepository.findSecrets(userId);
        const tc = diffSecret(secrets?.tcNoEnc, normalizeTcNo(payload.tcNo));
        const iban = diffSecret(secrets?.ibanEnc, normalizeIban(payload.iban));

        const logs: SensitiveLogEntry[] = [];
        const base = { viewerId: actor.id, targetUserId: userId };
        if (tc.action) logs.push({ ...base, field: "TC_NO", action: tc.action });
        if (iban.action) logs.push({ ...base, field: "IBAN", action: iban.action });

        // Ayrılış tarihi girilip durum belirtilmediyse "Ayrıldı" yap
        const employmentStatus =
            payload.employmentStatus ??
            (payload.leaveDate ? ("LEFT" as const) : undefined);

        const data: Prisma.PersonnelProfileUncheckedUpdateInput = {
            // Genel
            maidenName: text(payload.maidenName),
            birthDate: toDate(payload.birthDate),
            gender: payload.gender,
            maritalStatus: payload.maritalStatus,
            bloodType: payload.bloodType,

            // Kurum
            companyId: payload.companyId,
            jobTitleId: payload.jobTitleId,
            employmentStatus,

            // İletişim
            companyGmail: text(payload.companyGmail)?.toLowerCase(),
            extension: text(payload.extension),
            personalEmail: text(payload.personalEmail)?.toLowerCase(),
            personalPhone: text(payload.personalPhone),

            // İş bilgileri
            actualStartDate: toDate(payload.actualStartDate),
            officialStartDate: toDate(payload.officialStartDate),
            leaveDate: toDate(payload.leaveDate),
            leaveReason: text(payload.leaveReason),
            hasBes: payload.hasBes,
            hasIep: payload.hasIep,
            hasMesem: payload.hasMesem,

            // Özlük (şifreli)
            tcNoEnc: tc.enc,
            ibanEnc: iban.enc,
            address: text(payload.address),

            updatedById: actor.id,
        };

        const profile = await this.personnelRepository.saveProfile(
            userId,
            data,
            logs,
            { actorId: actor.id, ipAddress },
        );
        return this.serialize(userId, profile, canViewSensitive(actor));
    }

    /* ------------------------ Göster (açık değer) ------------------------ */

    /** Her çağrı yetki kontrolünden geçer ve kayda yazılır. */
    async reveal(
        actor: Actor,
        userId: number,
        field: RevealableField,
    ): Promise<string> {
        if (!canViewSensitive(actor)) throw forbidden();

        await this.findUserOrThrow(userId);

        const secrets = await this.personnelRepository.findSecrets(userId);

        const enc =
            field === "TC_NO"
                ? secrets?.tcNoEnc
                : field === "IBAN"
                    ? secrets?.ibanEnc
                    : field === "GMAIL_PASSWORD"
                        ? secrets?.gmailPasswordEnc
                        : field === "OUTLOOK_PASSWORD"
                            ? secrets?.outlookPasswordEnc
                            : null;

        if (!enc) {
            throw notFound("Kayıtlı bilgi yok.", "SENSITIVE_VALUE_NOT_FOUND");
        }

        const value = decrypt(enc);

        await this.personnelRepository.log({
            viewerId: actor.id,
            targetUserId: userId,
            field,
            action: "VIEW",
        });

        return value;
    }

    async revealDependentTcNo(
        actor: Actor,
        userId: number,
        dependentId: number,
    ): Promise<string> {
        if (!canViewSensitive(actor)) throw forbidden();

        const row = await this.findDependentOrThrow(userId, dependentId);
        if (!row.tcNoEnc) {
            throw notFound("Kayıtlı bilgi yok.", "SENSITIVE_VALUE_NOT_FOUND");
        }

        const value = decrypt(row.tcNoEnc);
        await this.personnelRepository.log({
            viewerId: actor.id,
            targetUserId: userId,
            field: "DEPENDENT_TC_NO",
            action: "VIEW",
            dependentId,
        });
        return value;
    }

    async listSensitiveLogs(
        actor: Actor,
        userId: number,
    ): Promise<SensitiveLogItem[]> {
        if (!canViewSensitive(actor)) throw forbidden();
        await this.findUserOrThrow(userId);

        const rows = await this.personnelRepository.findLogs(userId);
        return rows.map((r) => ({
            id: r.id,
            field: r.field,
            action: r.action,
            dependentId: r.dependentId,
            documentId: r.documentId,
            gmailAccountId: r.gmailAccountId,
            actor: {
                id: r.viewer.id,
                fullName: `${r.viewer.firstName} ${r.viewer.lastName}`,
            },
            description:
                r.field === "GMAIL_PASSWORD"
                    ? `${r.targetUser
                        ? `${r.targetUser.firstName} ${r.targetUser.lastName}`
                        : "Bilinmeyen"} adlı personelin ` +
                    `${r.gmailAccount?.email ?? "Gmail"} hesabının şifresi ` +
                    `${r.action === "VIEW" ? "görüntülendi" :
                        r.action === "CLEAR" ? "kaldırıldı" :
                            "güncellendi"
                    }. İşlemi yapan: ${r.viewer.firstName} ${r.viewer.lastName}.`
                    : null,
            createdAt: r.createdAt.toISOString(),
        }));
    }

    /* ------------------------ Çoklu Gmail hesapları ------------------------ */

    async addGmailAccount(
        actor: Actor,
        userId: number,
        payload: CreateGmailAccountInput,
    ): Promise<PersonnelGmailAccountItem> {
        await this.findUserOrThrow(userId);
        await this.personnelRepository.ensureProfile(userId, actor.id);

        const email = payload.email.trim().toLowerCase();
        const passwordEnc = payload.password ? encrypt(payload.password) : null;

        try {
            const account = await this.personnelRepository.createGmailAccount(
                userId,
                actor.id,
                email,
                passwordEnc,
            );
            return this.serializeGmailAccount(account);
        } catch (error) {
            if (isUniqueConstraintError(error)) {
                throw new AppError("Bu Gmail hesabı zaten kayıtlı.", {
                    statusCode: HTTP_STATUS.CONFLICT,
                    code: "GMAIL_ACCOUNT_ALREADY_EXISTS",
                });
            }
            throw error;
        }
    }

    async updateGmailAccount(
        actor: Actor,
        userId: number,
        accountId: number,
        payload: UpdateGmailAccountInput,
    ): Promise<PersonnelGmailAccountItem> {
        const current = await this.personnelRepository.findGmailAccount(
            userId,
            accountId,
        );
        if (!current) {
            throw notFound("Gmail hesabı bulunamadı.", "GMAIL_ACCOUNT_NOT_FOUND");
        }

        const secret = diffSecret(current.passwordEnc, payload.password);
        const data: Prisma.PersonnelGmailAccountUncheckedUpdateInput = {
            email: payload.email?.trim().toLowerCase(),
            passwordEnc: secret.enc,
            passwordUpdatedAt: secret.action
                ? (secret.enc ? new Date() : null)
                : undefined,
        };

        try {
            const account = await this.personnelRepository.updateGmailAccount(
                userId,
                accountId,
                actor.id,
                data,
                secret.action,
            );
            return this.serializeGmailAccount(account);
        } catch (error) {
            if (isUniqueConstraintError(error)) {
                throw new AppError("Bu Gmail hesabı zaten kayıtlı.", {
                    statusCode: HTTP_STATUS.CONFLICT,
                    code: "GMAIL_ACCOUNT_ALREADY_EXISTS",
                });
            }
            throw error;
        }
    }

    async deleteGmailAccount(
        actor: Actor,
        userId: number,
        accountId: number,
    ): Promise<void> {
        const current = await this.personnelRepository.findGmailAccount(
            userId,
            accountId,
        );
        if (!current) {
            throw notFound("Gmail hesabı bulunamadı.", "GMAIL_ACCOUNT_NOT_FOUND");
        }

        await this.personnelRepository.deleteGmailAccount(
            userId,
            accountId,
            actor.id,
            Boolean(current.passwordEnc),
        );
    }

    async revealGmailAccountPassword(
        actor: Actor,
        userId: number,
        accountId: number,
    ): Promise<string> {
        if (!canViewSensitive(actor)) throw forbidden();

        const account = await this.personnelRepository.findGmailAccount(
            userId,
            accountId,
        );
        if (!account) {
            throw notFound("Gmail hesabı bulunamadı.", "GMAIL_ACCOUNT_NOT_FOUND");
        }
        if (!account.passwordEnc) {
            throw notFound("Kayıtlı şifre yok.", "SENSITIVE_VALUE_NOT_FOUND");
        }

        const value = decrypt(account.passwordEnc);
        await this.personnelRepository.log({
            viewerId: actor.id,
            targetUserId: userId,
            gmailAccountId: accountId,
            field: "GMAIL_PASSWORD",
            action: "VIEW",
        });
        return value;
    }

    /* --------------------------- Gmail şifresi -------------------------- */

    async setGmailPassword(
        actor: Actor,
        userId: number,
        password: string | null,
    ): Promise<void> {
        await this.findUserOrThrow(userId);

        const secrets = await this.personnelRepository.findSecrets(userId);
        const gmail = diffSecret(secrets?.gmailPasswordEnc, password || null);
        if (!gmail.action) return; // değişiklik yok

        await this.personnelRepository.saveProfile(
            userId,
            {
                gmailPasswordEnc: gmail.enc,
                gmailPasswordUpdatedAt: gmail.enc ? new Date() : null,
                updatedById: actor.id,
            },
            [
                {
                    viewerId: actor.id,
                    targetUserId: userId,
                    field: "GMAIL_PASSWORD",
                    action: gmail.action,
                },
            ],
        );
    }

    /* -------------------------- Outlook şifresi -------------------------- */

    async setOutlookPassword(
        actor: Actor,
        userId: number,
        password: string | null,
    ): Promise<void> {
        await this.findUserOrThrow(userId);

        const secrets = await this.personnelRepository.findSecrets(userId);

        const outlook = diffSecret(
            secrets?.outlookPasswordEnc,
            password || null,
        );

        if (!outlook.action) return;

        await this.personnelRepository.saveProfile(
            userId,
            {
                outlookPasswordEnc: outlook.enc,
                outlookPasswordUpdatedAt: outlook.enc ? new Date() : null,
                updatedById: actor.id,
            },
            [
                {
                    viewerId: actor.id,
                    targetUserId: userId,
                    field: "OUTLOOK_PASSWORD",
                    action: outlook.action,
                },
            ],
        );
    }

    /* ------------------------------- Aile ------------------------------- */

    async addDependent(
        actor: Actor,
        userId: number,
        payload: DependentInput,
    ): Promise<DependentItem> {
        await this.findUserOrThrow(userId);
        await this.personnelRepository.ensureProfile(userId, actor.id);

        const tcNo = normalizeTcNo(payload.tcNo) ?? null;

        const row = await this.personnelRepository.createDependent(
            {
                userId,
                relation: payload.relation,
                fullName: text(payload.fullName) ?? null,
                tcNoEnc: tcNo ? encrypt(tcNo) : null,
                birthDate: toDate(payload.birthDate) ?? null,
                sortOrder: await this.personnelRepository.nextDependentOrder(userId),
            },
            tcNo
                ? {
                    viewerId: actor.id,
                    targetUserId: userId,
                    field: "DEPENDENT_TC_NO",
                    action: "UPDATE",
                }
                : null,
        );
        await this.personnelRepository.touchProfile(userId, actor.id);
        return this.serializeDependent(row);
    }

    async updateDependent(
        actor: Actor,
        userId: number,
        dependentId: number,
        payload: Partial<DependentInput>,
    ): Promise<DependentItem> {
        const current = await this.findDependentOrThrow(userId, dependentId);
        const tc = diffSecret(current.tcNoEnc, normalizeTcNo(payload.tcNo));

        const row = await this.personnelRepository.updateDependent(
            dependentId,
            {
                relation: payload.relation,
                fullName: text(payload.fullName),
                tcNoEnc: tc.enc,
                birthDate: toDate(payload.birthDate),
            },
            tc.action
                ? {
                    viewerId: actor.id,
                    targetUserId: userId,
                    field: "DEPENDENT_TC_NO",
                    action: tc.action,
                    dependentId,
                }
                : null,
        );
        await this.personnelRepository.touchProfile(userId, actor.id);
        return this.serializeDependent(row);
    }

    async deleteDependent(
        actor: Actor,
        userId: number,
        dependentId: number,
    ): Promise<void> {
        const current = await this.findDependentOrThrow(userId, dependentId);

        await this.personnelRepository.deleteDependent(
            dependentId,
            current.tcNoEnc
                ? {
                    viewerId: actor.id,
                    targetUserId: userId,
                    field: "DEPENDENT_TC_NO",
                    action: "CLEAR",
                    dependentId,
                }
                : null,
        );
        await this.personnelRepository.touchProfile(userId, actor.id);
    }

    /* ---------------------------- Acil durum ---------------------------- */

    async addEmergencyContact(
        actor: Actor,
        userId: number,
        payload: EmergencyContactInput,
    ): Promise<EmergencyContactItem> {
        await this.findUserOrThrow(userId);
        await this.personnelRepository.ensureProfile(userId, actor.id);

        const row = await this.personnelRepository.createEmergencyContact({
            userId,
            fullName: payload.fullName.trim(),
            relationship: payload.relationship.trim(),
            phone: payload.phone.trim(),
            sortOrder:
                await this.personnelRepository.nextEmergencyContactOrder(userId),
        });
        await this.personnelRepository.touchProfile(userId, actor.id);
        return this.serializeEmergencyContact(row);
    }

    async updateEmergencyContact(
        actor: Actor,
        userId: number,
        contactId: number,
        payload: Partial<EmergencyContactInput>,
    ): Promise<EmergencyContactItem> {
        await this.findEmergencyContactOrThrow(userId, contactId);

        const row = await this.personnelRepository.updateEmergencyContact(
            contactId,
            {
                fullName: payload.fullName?.trim(),
                relationship: payload.relationship?.trim(),
                phone: payload.phone?.trim(),
            },
        );
        await this.personnelRepository.touchProfile(userId, actor.id);
        return this.serializeEmergencyContact(row);
    }

    async deleteEmergencyContact(
        actor: Actor,
        userId: number,
        contactId: number,
    ): Promise<void> {
        await this.findEmergencyContactOrThrow(userId, contactId);
        await this.personnelRepository.deleteEmergencyContact(contactId);
        await this.personnelRepository.touchProfile(userId, actor.id);
    }

    /* ----------------------------- Evraklar ----------------------------- */

    /**
     * Evrakı kaydeder. Dosya bu noktada diske yazılmış durumda; kayıt
     * oluşturulamazsa (yetki, hatalı form, kişi yok) dosya silinir.
     */
    async uploadDocument(
        actor: Actor,
        userId: number,
        file: Express.Multer.File,
        payload: UploadDocumentInput,
    ): Promise<PersonnelDocumentItem> {
        try {
            if (!actor.permissions.includes("people:profile:edit")) throw forbidden();
            await this.findUserOrThrow(userId);

            const input = parseDocumentInput(payload);
            const fileName = cleanFileName(file.originalname);
            const mimeType = documentMimeFor(file.filename);
            if (!mimeType) {
                throw invalid(
                    "Yalnızca PDF, Word ve görsel dosyaları yüklenebilir.",
                    "INVALID_FILE_TYPE",
                );
            }

            await this.personnelRepository.ensureProfile(userId, actor.id);
            const row = await this.personnelRepository.createDocument(
                {
                    userId,
                    type: input.type,
                    title: input.title,
                    fileName,
                    storedName: file.filename,
                    mimeType,
                    size: file.size,
                    validUntil: toDate(input.validUntil) ?? null,
                    uploadedById: actor.id,
                },
                {
                    viewerId: actor.id,
                    targetUserId: userId,
                    field: "DOCUMENT",
                    action: "UPDATE",
                },
            );
            await this.personnelRepository.touchProfile(userId, actor.id);
            return this.serializeDocument(row);
        } catch (error) {
            await removeDocumentFile(file.filename);
            throw error;
        }
    }

    /**
     * Evrakı silindi olarak işaretler. Dosya diskte kalır; yanlışlıkla
     * silinen bir evrak gerekirse geri getirilebilir.
     */
    async deleteDocument(
        actor: Actor,
        userId: number,
        documentId: number,
    ): Promise<void> {
        if (!actor.permissions.includes("people:profile:edit")) throw forbidden();
        await this.findDocumentOrThrow(userId, documentId);

        await this.personnelRepository.softDeleteDocument(documentId, actor.id, {
            viewerId: actor.id,
            targetUserId: userId,
            field: "DOCUMENT",
            action: "CLEAR",
            documentId,
        });
        await this.personnelRepository.touchProfile(userId, actor.id);
    }

    /** Her açılış yetki kontrolünden geçer ve kayda yazılır. */
    async getDocumentFile(
        actor: Actor,
        userId: number,
        documentId: number,
    ): Promise<DocumentFile> {
        if (!actor.permissions.includes("people:profile:view")) throw forbidden();
        const row = await this.findDocumentOrThrow(userId, documentId);

        const filePath = documentFilePath(row.storedName);
        try {
            await access(filePath);
        } catch {
            throw notFound("Evrak dosyası bulunamadı.", "DOCUMENT_FILE_NOT_FOUND");
        }

        await this.personnelRepository.log({
            viewerId: actor.id,
            targetUserId: userId,
            field: "DOCUMENT",
            action: "VIEW",
            documentId,
        });

        return {
            path: filePath,
            fileName: row.fileName,
            mimeType: row.mimeType,
            inline: isInlineViewable(row.mimeType),
        };
    }


    /* -------------------------- Zimmet Bilgileri -------------------------- */

    /** Demirbaş Yönetimi ekranı için tüm zimmetleri getirir. */
    async listAllAssets(actor: Actor) {
        if (!actor.permissions.includes("assets:view")) {
            throw forbidden();
        }

        const rows = await this.personnelRepository.findAllAssets();

        return rows.map(({ asset, person }) => ({
            id: asset.id,
            userId: asset.userId,
            category: asset.category,
            categoryOther: asset.categoryOther,
            person: person
                ? {
                    id: person.id,
                    fullName: `${person.firstName} ${person.lastName}`.trim(),
                }
                : null,
            pcBrand: asset.pcBrand,
            pcModel: asset.pcModel,
            specifications: asset.specifications,
            receivedAt: fromDate(asset.receivedAt),
            returnedAt: fromDate(asset.returnedAt),
            isChanged: asset.isChanged,
            hasFault: asset.hasFault,
            changeReason: asset.changeReason,
            reportFileName: asset.reportFileName,
        }));
    }



    async listAssets(actor: Actor, userId: number) {
        if (!actor.permissions.includes("assets:view")) {
            throw forbidden();
        }
        await this.findUserOrThrow(userId);

        const rows = await this.personnelRepository.findAssets(userId);

        return rows.map((asset) => ({
            ...asset,
            receivedAt: fromDate(asset.receivedAt),
            returnedAt: fromDate(asset.returnedAt),
        }));
    }

    async addAsset(
        actor: Actor,
        userId: number,
        payload: PersonnelAssetInput,

    ) {
        if (
            !actor.permissions.includes("assets:view") ||
            !actor.permissions.includes("assets:edit")
        ) {
            throw forbidden();
        }
        await this.findUserOrThrow(userId);

        const pcBrand = payload.pcBrand?.trim();
        const pcModel = payload.pcModel?.trim();

        if (!pcBrand || !pcModel) {
            throw invalid(
                "Marka ve model alanları zorunludur.",
                "ASSET_REQUIRED_FIELDS",
            );
        }

        if (!isValidDateString(payload.receivedAt)) {
            throw invalid(
                "Teslim alış tarihi geçersiz.",
                "ASSET_INVALID_RECEIVED_DATE",
            );
        }

        if (
            payload.returnedAt &&
            !isValidDateString(payload.returnedAt)
        ) {
            throw invalid(
                "Teslim veriş tarihi geçersiz.",
                "ASSET_INVALID_RETURNED_DATE",
            );
        }

        if (
            payload.returnedAt &&
            payload.returnedAt < payload.receivedAt
        ) {
            throw invalid(
                "Teslim veriş tarihi, teslim alış tarihinden önce olamaz.",
                "ASSET_DATE_ORDER",
            );
        }

        const categoryOther = assetCategoryOther(
            payload.category,
            payload.categoryOther,
        );

        await this.personnelRepository.ensureProfile(
            userId,
            actor.id,
        );

        const asset = await this.personnelRepository.createAsset({
            userId,
            category: payload.category,
            categoryOther,
            pcBrand,
            pcModel,
            specifications: text(payload.specifications) ?? null,
            receivedAt: toDate(payload.receivedAt)!,
            returnedAt: toDate(payload.returnedAt) ?? null,
            isChanged: payload.isChanged ?? false,
            hasFault: payload.hasFault ?? false,
            changeReason: text(payload.changeReason) ?? null,
        });

        await this.personnelRepository.touchProfile(
            userId,
            actor.id,
        );

        return {
            ...asset,
            receivedAt: fromDate(asset.receivedAt),
            returnedAt: fromDate(asset.returnedAt),
        };
    }

    async updateAsset(
        actor: Actor,
        userId: number,
        assetId: number,
        payload: UpdatePersonnelAssetInput,
    ) {
        if (
            !actor.permissions.includes("assets:view") ||
            !actor.permissions.includes("assets:edit")
        ) {
            throw forbidden();
        }

        const current = await this.personnelRepository.findAsset(
            userId,
            assetId,
        );

        if (!current) {
            throw notFound(
                "Zimmet kaydı bulunamadı.",
                "ASSET_NOT_FOUND",
            );
        }

        const receivedAt =
            payload.receivedAt ?? fromDate(current.receivedAt)!;

        const returnedAt =
            payload.returnedAt === undefined
                ? fromDate(current.returnedAt)
                : payload.returnedAt;

        if (!isValidDateString(receivedAt)) {
            throw invalid(
                "Teslim alış tarihi geçersiz.",
                "ASSET_INVALID_RECEIVED_DATE",
            );
        }

        if (returnedAt && !isValidDateString(returnedAt)) {
            throw invalid(
                "Teslim veriş tarihi geçersiz.",
                "ASSET_INVALID_RETURNED_DATE",
            );
        }

        if (returnedAt && returnedAt < receivedAt) {
            throw invalid(
                "Teslim veriş tarihi, teslim alış tarihinden önce olamaz.",
                "ASSET_DATE_ORDER",
            );
        }

        if (
            payload.pcBrand !== undefined &&
            !payload.pcBrand.trim()
        ) {
            throw invalid(
                "Marka alanı boş bırakılamaz.",
                "ASSET_BRAND_REQUIRED",
            );
        }

        if (
            payload.pcModel !== undefined &&
            !payload.pcModel.trim()
        ) {
            throw invalid(
                "Model alanı boş bırakılamaz.",
                "ASSET_MODEL_REQUIRED",
            );
        }

        // Kategori ya da "Diğer" açıklaması gönderildiyse birlikte yeniden hesaplanır
        const categoryOther =
            payload.category !== undefined || payload.categoryOther !== undefined
                ? assetCategoryOther(
                    payload.category ?? current.category,
                    payload.categoryOther !== undefined
                        ? payload.categoryOther
                        : current.categoryOther,
                )
                : undefined;

        const asset = await this.personnelRepository.updateAsset(
            userId,
            assetId,
            {
                category: payload.category,
                categoryOther,
                pcBrand: payload.pcBrand?.trim(),
                pcModel: payload.pcModel?.trim(),
                specifications: text(payload.specifications),
                receivedAt:
                    payload.receivedAt !== undefined
                        ? toDate(payload.receivedAt)!
                        : undefined,
                returnedAt: toDate(payload.returnedAt),
                isChanged: payload.isChanged,
                hasFault: payload.hasFault,
                changeReason: text(payload.changeReason),
            },
        );

        await this.personnelRepository.touchProfile(
            userId,
            actor.id,
        );

        return {
            ...asset,
            receivedAt: fromDate(asset.receivedAt),
            returnedAt: fromDate(asset.returnedAt),
        };
    }


    /** Zimmet kaydına tutanak yükler veya mevcut tutanağı değiştirir. */
    async uploadAssetReport(
        actor: Actor,
        userId: number,
        assetId: number,
        file: Express.Multer.File,
    ) {
        let reportSaved = false;
        try {
            if (
                !actor.permissions.includes("assets:view") ||
                !actor.permissions.includes("assets:edit")
            ) {
                throw forbidden();
            }

            const current = await this.personnelRepository.findAsset(
                userId,
                assetId,
            );

            if (!current) {
                throw notFound(
                    "Zimmet kaydı bulunamadı.",
                    "ASSET_NOT_FOUND",
                );
            }

            if (!file) {
                throw invalid(
                    "Tutanak dosyası seçilmedi.",
                    "ASSET_REPORT_REQUIRED",
                );
            }

            const fileName = cleanFileName(file.originalname);
            const mimeType = documentMimeFor(file.filename);

            if (!mimeType) {
                throw invalid(
                    "Yalnızca PDF, Word ve görsel dosyaları yüklenebilir.",
                    "INVALID_FILE_TYPE",
                );
            }

            const asset = await this.personnelRepository.updateAsset(
                userId,
                assetId,
                {
                    reportFileName: fileName,
                    reportFilePath: file.filename,
                },
            );
            reportSaved = true;

            await this.personnelRepository.touchProfile(
                userId,
                actor.id,
            );

            // Yeni dosya kaydedildikten sonra eski tutanağı temizle.
            if (
                current.reportFilePath &&
                current.reportFilePath !== file.filename
            ) {
                await removeDocumentFile(current.reportFilePath);
            }

            return {
                ...asset,
                receivedAt: fromDate(asset.receivedAt),
                returnedAt: fromDate(asset.returnedAt),
            };
        } catch (error) {
            if (!reportSaved && file?.filename) {
                await removeDocumentFile(file.filename);
            }
            throw error;
        }
    }

    /** Yetkili kullanıcının zimmet tutanağını açmasını sağlar. */
    async getAssetReportFile(
        actor: Actor,
        userId: number,
        assetId: number,
    ): Promise<DocumentFile> {
        if (!actor.permissions.includes("assets:view")) {
            throw forbidden();
        }

        const asset = await this.personnelRepository.findAsset(
            userId,
            assetId,
        );

        if (!asset) {
            throw notFound(
                "Zimmet kaydı bulunamadı.",
                "ASSET_NOT_FOUND",
            );
        }

        if (!asset.reportFilePath || !asset.reportFileName) {
            throw notFound(
                "Bu zimmete ait tutanak bulunamadı.",
                "ASSET_REPORT_NOT_FOUND",
            );
        }

        const filePath = documentFilePath(asset.reportFilePath);
        const mimeType = documentMimeFor(asset.reportFilePath);

        if (!mimeType) {
            throw invalid(
                "Tutanak dosya türü desteklenmiyor.",
                "INVALID_FILE_TYPE",
            );
        }

        try {
            await access(filePath);
        } catch {
            throw notFound(
                "Tutanak dosyası bulunamadı.",
                "ASSET_REPORT_FILE_NOT_FOUND",
            );
        }

        return {
            path: filePath,
            fileName: asset.reportFileName,
            mimeType,
            inline: isInlineViewable(mimeType),
        };
    }


    /* -------------------------- Firma / unvan --------------------------- */

    async listCompanies(): Promise<GroupCompanyItem[]> {
        const rows = await this.personnelRepository.findCompanies();
        return rows.map(({ id, name }) => ({ id, name }));
    }

    async createCompany(payload: GroupCompanyInput): Promise<GroupCompanyItem> {
        try {
            const row = await this.personnelRepository.createCompany(
                payload.name.trim(),
            );
            return { id: row.id, name: row.name };
        } catch (error) {
            if (isUniqueConstraintError(error)) {
                throw new AppError("Bu firma zaten kayıtlı.", {
                    statusCode: HTTP_STATUS.CONFLICT,
                    code: "COMPANY_ALREADY_EXISTS",
                });
            }
            throw error;
        }
    }

    async listJobTitles(): Promise<JobTitleItem[]> {
        const rows = await this.personnelRepository.findJobTitles();
        return rows.map(({ id, nameTr, nameEn }) => ({ id, nameTr, nameEn }));
    }

    async createJobTitle(payload: JobTitleInput): Promise<JobTitleItem> {
        try {
            const row = await this.personnelRepository.createJobTitle(
                payload.nameTr.trim(),
                text(payload.nameEn) ?? null,
            );
            return { id: row.id, nameTr: row.nameTr, nameEn: row.nameEn };
        } catch (error) {
            if (isUniqueConstraintError(error)) {
                throw new AppError("Bu unvan zaten kayıtlı.", {
                    statusCode: HTTP_STATUS.CONFLICT,
                    code: "JOB_TITLE_ALREADY_EXISTS",
                });
            }
            throw error;
        }
    }

    /* --------------------------- Kontroller ----------------------------- */

    private async findUserOrThrow(userId: number): Promise<void> {
        if (!(await this.userRepository.findById(userId))) {
            throw notFound("Kişi bulunamadı.", "USER_NOT_FOUND");
        }
    }

    private async findCompanyOrThrow(id: number): Promise<void> {
        if (!(await this.personnelRepository.findCompanyById(id))) {
            throw notFound("Firma bulunamadı.", "COMPANY_NOT_FOUND");
        }
    }

    private async findJobTitleOrThrow(id: number): Promise<void> {
        if (!(await this.personnelRepository.findJobTitleById(id))) {
            throw notFound("Unvan bulunamadı.", "JOB_TITLE_NOT_FOUND");
        }
    }

    private async findDependentOrThrow(
        userId: number,
        id: number,
    ): Promise<DependentRow> {
        const row = await this.personnelRepository.findDependent(userId, id);
        if (!row) throw notFound("Aile kaydı bulunamadı.", "DEPENDENT_NOT_FOUND");
        return row;
    }

    private async findEmergencyContactOrThrow(userId: number, id: number) {
        const row = await this.personnelRepository.findEmergencyContact(userId, id);
        if (!row) {
            throw notFound(
                "Acil durum kişisi bulunamadı.",
                "EMERGENCY_CONTACT_NOT_FOUND",
            );
        }
        return row;
    }

    private async findDocumentOrThrow(
        userId: number,
        id: number,
    ): Promise<DocumentRow> {
        const row = await this.personnelRepository.findDocument(userId, id);
        if (!row) throw notFound("Evrak bulunamadı.", "DOCUMENT_NOT_FOUND");
        return row;
    }

    /* --------------------------- Serileştirme --------------------------- */

    private serialize(
        userId: number,
        p: ProfileWithRelations | null,
        includeSensitive: boolean,
    ): PersonnelProfileItem {
        return {
            userId,
            birthDate: fromDate(p?.birthDate ?? null),
            gender: p?.gender ?? null,
            company: p?.company ? { id: p.company.id, name: p.company.name } : null,
            jobTitle: p?.jobTitle
                ? {
                    id: p.jobTitle.id,
                    nameTr: p.jobTitle.nameTr,
                    nameEn: p.jobTitle.nameEn,
                }
                : null,
            employmentStatus: p?.employmentStatus ?? "WORKING",
            companyGmail: p?.companyGmail ?? null,
            gmailAccounts: (p?.gmailAccounts ?? []).map((account) =>
                this.serializeGmailAccount(account),
            ),
            extension: p?.extension ?? null,
            hasGmailPassword: Boolean(p?.gmailPasswordEnc),
            gmailPasswordUpdatedAt: p?.gmailPasswordUpdatedAt?.toISOString() ?? null,
            hasOutlookPassword: Boolean(p?.outlookPasswordEnc),
            outlookPasswordUpdatedAt: p?.outlookPasswordUpdatedAt?.toISOString() ?? null,
            updatedAt: p?.updatedAt.toISOString() ?? null,
            sensitive: includeSensitive
                ? {
                    maidenName: p?.maidenName ?? null,
                    maritalStatus: p?.maritalStatus ?? null,
                    bloodType: p?.bloodType ?? null,
                    personalEmail: p?.personalEmail ?? null,
                    personalPhone: p?.personalPhone ?? null,
                    actualStartDate: fromDate(p?.actualStartDate ?? null),
                    officialStartDate: fromDate(p?.officialStartDate ?? null),
                    leaveDate: fromDate(p?.leaveDate ?? null),
                    leaveReason: p?.leaveReason ?? null,
                    hasBes: p?.hasBes ?? null,
                    hasIep: p?.hasIep ?? null,
                    hasMesem: p?.hasMesem ?? null,
                    // Standart yanıtta sadece maskeli
                    tcNoMasked: maskOrNull(p?.tcNoEnc, maskTcNo),
                    ibanMasked: maskOrNull(p?.ibanEnc, maskIban),
                    address: p?.address ?? null,
                    dependents: (p?.dependents ?? []).map((d) =>
                        this.serializeDependent(d),
                    ),
                    emergencyContacts: (p?.emergencyContacts ?? []).map((c) =>
                        this.serializeEmergencyContact(c),
                    ),
                    documents: (p?.documents ?? []).map((d) =>
                        this.serializeDocument(d),
                    ),
                }
                : null,
        };
    }

    private serializeDependent(d: DependentRow): DependentItem {
        return {
            id: d.id,
            relation: d.relation,
            fullName: d.fullName,
            tcNoMasked: maskOrNull(d.tcNoEnc, maskTcNo),
            birthDate: fromDate(d.birthDate),
        };
    }

    private serializeEmergencyContact(
        c: ProfileWithRelations["emergencyContacts"][number],
    ): EmergencyContactItem {
        return {
            id: c.id,
            fullName: c.fullName,
            relationship: c.relationship,
            phone: c.phone,
        };
    }

    private serializeGmailAccount(
        account: GmailAccountRow,
    ): PersonnelGmailAccountItem {
        return {
            id: account.id,
            email: account.email,
            hasPassword: Boolean(account.passwordEnc),
            passwordUpdatedAt: account.passwordUpdatedAt?.toISOString() ?? null,
        };
    }

    private serializeDocument(d: DocumentRow): PersonnelDocumentItem {
        return {
            id: d.id,
            type: d.type,
            title: d.title,
            fileName: d.fileName,
            mimeType: d.mimeType,
            size: d.size,
            validUntil: fromDate(d.validUntil),
            uploadedBy: {
                id: d.uploadedBy.id,
                fullName: `${d.uploadedBy.firstName} ${d.uploadedBy.lastName}`,
            },
            createdAt: d.createdAt.toISOString(),
        };
    }
}