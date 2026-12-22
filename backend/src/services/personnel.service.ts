import { recordShiftChange } from "../utils/shift-history.js";
import { access } from "node:fs/promises";

import type {
    Prisma,
    SensitiveAction,
    User,
    UserRole,
} from "../generated/prisma/client.js";

import { AppError } from "../errors/app-error.js";
import type {
    DependentRow,
    EmergencyContactRow,
    DocumentRow,
    GmailAccountRow,
    PersonnelRepository,
    ProfileWithRelations,
    SensitiveLogEntry,
    SignaturePersonRow,
} from "../repositories/personnel.repository.js";
import type { UserRepository } from "../repositories/user.repository.js";
import { syncPersonLineToAssets } from "./asset-line-sync.js";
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
    type WorkLocationValue,
} from "../types/personnel.js";
import { decrypt, decryptOrNull, encrypt } from "../utils/crypto.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { titleCaseEn, titleCaseTr } from "../utils/title-case.js";
import { maskIban, maskTcNo } from "../utils/mask.js";
import {
    assertRecordEditable,
    editableUntil,
    isRecordLocked,
    recordSourceForbidden,
} from "../utils/record-edit-window.js";
import {
    documentFilePath,
    documentMimeFor,
    removeDocumentFile,
} from "../utils/personnel-document-storage.js";
import { assertPhoneAvailable } from "../utils/phone-owner.js";
import { isUniqueConstraintError } from "../utils/prisma-errors.js";
import { cleanFileName, isInlineViewable } from "../utils/report-storage.js";

import type { Permission } from "../constants/permissions.js";


export type Actor = {
    id: number;
    role: UserRole;
    permissions: Permission[];
};

function isAdmin(actor: Actor): boolean {
    return actor.role === "ADMIN";
}

export function canViewSensitive(actor: Actor): boolean {
    return actor.permissions.includes("people:profile:sensitive");
}


/**
 * Mail İmzaları sayfasındaki bir kişi. Yalnızca imzada görünen bilgiler;
 * hassas hiçbir alan yok.
 */
export type SignaturePersonItem = {
    userId: number;
    fullName: string;
    /** İmzada tamamı büyük yazılır (iki kelimelik soyadları için) */
    lastName: string;
    /** Outlook e-postası */
    email: string;
    /** Şirket cebi (formda düzenlenen alan) */
    phone: string | null;
    /** İmzada yazan cep: şirket cebi, yoksa kişi kartındaki şahsi telefon */
    signaturePhone: string | null;
    signaturePhoneSource: SignaturePhoneSource;
    jobTitleId: number | null;
    titleTr: string | null;
    titleEn: string | null;
    company: string | null;
};

export type SignaturePhoneSource = "company" | "personal" | null;

/** İmzadaki cep: önce şirket cebi, yoksa şahsi telefon */
export function pickSignaturePhone(
    companyPhone: string | null | undefined,
    personalPhone: string | null | undefined,
): { signaturePhone: string | null; signaturePhoneSource: SignaturePhoneSource } {
    if (companyPhone?.trim()) {
        return { signaturePhone: companyPhone, signaturePhoneSource: "company" };
    }
    if (personalPhone?.trim()) {
        return { signaturePhone: personalPhone, signaturePhoneSource: "personal" };
    }
    return { signaturePhone: null, signaturePhoneSource: null };
}

/** Mail İmzaları formundaki unvan: kaç kişide kullanıldığıyla birlikte */
export type SignatureJobTitleItem = JobTitleItem & { userCount: number };

/** Mail İmzaları sayfasından doldurulabilen alanlar */
export type UpdateSignatureInput = {
    jobTitleId?: number;
    phone?: string;
    /** Numara başkasının şirket cebiyse de kaydet (ortak hat; kullanıcı onayladı) */
    allowSharedPhone?: boolean;
};

/** Şirket cebi değiştiyse eski ve yeni değer (kayıt geçmişi için) */
export type SignatureUpdateResult = {
    person: SignaturePersonItem;
    phoneChange: { from: string | null; to: string } | null;
};

function toSignatureItem(u: SignaturePersonRow): SignaturePersonItem {
    return {
        userId: u.id,
        fullName: `${u.firstName} ${u.lastName}`.trim(),
        lastName: u.lastName,
        email: u.email,
        phone: u.phone,
        ...pickSignaturePhone(u.phone, u.profile?.personalPhone),
        jobTitleId: u.profile?.jobTitle?.id ?? null,
        titleTr: u.profile?.jobTitle?.nameTr ?? null,
        titleEn: u.profile?.jobTitle?.nameEn ?? null,
        company: u.profile?.company?.name ?? null,
    };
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

/** Çözülemeyen kayıt kartı düşürmesin: "okunamadı" görünür, yenisi girilebilir */
const UNREADABLE = "Okunamadı – yeniden girin";

function maskOrNull(
    enc: string | null | undefined,
    mask: (v: string) => string,
): string | null {
    if (!enc) return null;
    const value = decryptOrNull(enc);
    return value === null ? UNREADABLE : mask(value);
}

function unreadable(): AppError {
    return new AppError(
        "Bu kayıt bu sistemin anahtarıyla açılamıyor (başka bir ortamdan gelmiş olabilir). Kişi Kartı'ndan yeniden girin.",
        { statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, code: "SENSITIVE_VALUE_UNREADABLE" },
    );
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

    // Çözülemeyen eski kayıt "farklı" sayılır: yenisi üstüne yazılır
    const current = decryptOrNull(currentEnc);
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
        const user = await this.findUserOrThrow(userId);
        const profile = await this.personnelRepository.findProfile(userId);
        return this.serialize(actor, userId, profile, canViewSensitive(actor), user.phone);
    }

    /**
     * Kişinin kendi kartı. Yetkisi ne olursa olsun hassas bilgiler
     * (TC, IBAN, aile, şahsi iletişim...) bu yanıtta yer almaz.
     */
    async getOwnProfile(actor: Actor): Promise<PersonnelProfileItem> {
        const user = await this.findUserOrThrow(actor.id);
        const profile = await this.personnelRepository.findProfile(actor.id);
        return this.serialize(actor, actor.id, profile, false, user.phone);
    }

    /**
     * Mail İmzaları sayfası: sisteme girebilen ve işten ayrılmamış herkes.
     * Kişi kartı açılan her yeni çalışan listeye kendiliğinden girer.
     */
    async listSignatures(
        actor: Actor,
    ): Promise<{ people: SignaturePersonItem[]; canEdit: boolean }> {
        const rows = await this.personnelRepository.findSignaturePeople();
        return {
            people: rows.map(toSignatureItem),
            // Eksikleri bu sayfadan doldurmak ayrı izin: "Mail imzası bilgilerini düzenle"
            canEdit: actor.permissions.includes("signatures:edit"),
        };
    }

    /**
     * Mail İmzaları sayfasından unvan ve şirket cebi. Değerler kişi kartındaki
     * alanların kendisine yazılır: kart ve imza aynı anda güncellenir.
     * Unvan değişikliği kişi kartı kaydıyla aynı şekilde geçmişe düşer.
     */
    async updateSignature(
        actor: Actor,
        userId: number,
        payload: UpdateSignatureInput,
        ipAddress?: string,
    ): Promise<SignatureUpdateResult> {
        const user = await this.userRepository.findById(userId);
        if (!user) throw notFound("Kişi bulunamadı.", "USER_NOT_FOUND");

        if (payload.jobTitleId !== undefined) {
            await this.findJobTitleOrThrow(payload.jobTitleId);
            await this.personnelRepository.saveProfile(
                userId,
                { jobTitleId: payload.jobTitleId, updatedById: actor.id },
                [],
                { actorId: actor.id, ipAddress },
            );
        }

        let phoneChange: SignatureUpdateResult["phoneChange"] = null;
        const phone = payload.phone?.trim();
        if (phone && phone !== user.phone) {
            await assertPhoneAvailable(phone, {
                exceptUserId: userId,
                field: "phone",
                revealOwner: true,
                // Şirket cebi birden çok kişide olabilir (allowSharedPhone artık gerekmiyor)
                allowSharedCompany: true,
            });
            await this.userRepository.update(userId, { phone });
            phoneChange = { from: user.phone, to: phone };
            // Kişide zimmetli cep telefonu varsa onun numarası da güncellenir
            await syncPersonLineToAssets(userId, "MOBILE", user.phone, phone);
        }

        const row = await this.personnelRepository.findSignaturePerson(userId);
        if (!row) throw notFound("Kişi bulunamadı.", "USER_NOT_FOUND");
        return { person: toSignatureItem(row), phoneChange };
    }

    async updateProfile(
        actor: Actor,
        userId: number,
        payload: UpdateProfileInput,
        ipAddress?: string,
    ): Promise<PersonnelProfileItem> {
        const user = await this.findUserOrThrow(userId);

        if (payload.companyId) await this.findCompanyOrThrow(payload.companyId);

        // Aynı numara iki kişide olmasın (şirket cebi ya da şahsi cep)
        if (payload.personalPhone) {
            await assertPhoneAvailable(payload.personalPhone, {
                exceptUserId: userId,
                field: "personalPhone",
                revealOwner: true,
            });
        }
        if (payload.jobTitleId) await this.findJobTitleOrThrow(payload.jobTitleId);

        // Dahili değişirse zimmetteki masa telefonu da güncellenecek: eski değer gerekli
        const extensionBefore =
            payload.extension !== undefined
                ? (await this.personnelRepository.findProfile(userId))?.extension ?? null
                : undefined;

        await this.assertValidShift(userId, payload);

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

            birthDate: toDate(payload.birthDate),
            gender: payload.gender,
            maritalStatus: payload.maritalStatus,

            // Kurum
            companyId: payload.companyId,
            jobTitleId: payload.jobTitleId,
            employmentStatus,

            // İletişim
            companyGmail: text(payload.companyGmail)?.toLowerCase(),
            extension: text(payload.extension),
            personalEmails: payload.personalEmails,
            personalPhone: text(payload.personalPhone),
            personalVehiclePlate: payload.personalVehiclePlate,
            personalVehicleModel: text(payload.personalVehicleModel),

            // İş bilgileri
            officialStartDate: toDate(payload.officialStartDate),
            leaveDate: toDate(payload.leaveDate),
            leaveReason: text(payload.leaveReason),
            workType: payload.workType,
            hasBes: payload.hasBes,
            hasIep: payload.hasIep,

            // Mesai / vardiya bilgisi
            shiftName: text(payload.shiftName),
            shiftStartTime: payload.shiftStartTime,
            shiftEndTime: payload.shiftEndTime,
            shiftDailyMinutes: payload.shiftDailyMinutes,

            // Özlük (şifreli)
            tcNoEnc: tc.enc,
            ibanEnc: iban.enc,
            address: text(payload.address),

            updatedById: actor.id,
        };

        // Mesai değişikliği bugünden geçerli: önceki saatler tarihçeye yazılır
        const shiftTouched = payload.shiftName !== undefined || payload.shiftStartTime !== undefined ||
            payload.shiftEndTime !== undefined || payload.shiftDailyMinutes !== undefined;
        const shiftBefore = shiftTouched ? await this.personnelRepository.findProfile(userId) : null;

        const profile = await this.personnelRepository.saveProfile(
            userId,
            data,
            logs,
            { actorId: actor.id, ipAddress },
        );

        if (shiftTouched) await recordShiftChange(userId, shiftBefore, profile);

        // Kişide zimmetli masa telefonu varsa dahilisi de güncellenir
        if (extensionBefore !== undefined && profile?.extension !== extensionBefore) {
            await syncPersonLineToAssets(userId, "DESK", extensionBefore, profile?.extension);
        }

        return this.serialize(actor, userId, profile, canViewSensitive(actor), user.phone);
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

        const value = decryptOrNull(enc);
        if (value === null) throw unreadable();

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

        const value = decryptOrNull(row.tcNoEnc);
        if (value === null) throw unreadable();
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
                r.field === "GMAIL_PASSWORD" || r.gmailAccount
                    ? `${r.targetUser
                        ? `${r.targetUser.firstName} ${r.targetUser.lastName}`
                        : "Bilinmeyen"} adlı personelin ` +
                    `${r.gmailAccount?.email ?? (r.field === "OUTLOOK_PASSWORD" ? "Outlook" : "Gmail")} hesabının şifresi ` +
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

        const kind = payload.kind ?? "GMAIL";
        const email = payload.email.trim().toLowerCase();
        const passwordEnc = payload.password ? encrypt(payload.password) : null;

        try {
            const account = await this.personnelRepository.createGmailAccount(
                userId,
                actor.id,
                email,
                passwordEnc,
                kind,
            );
            return this.serializeGmailAccount(account);
        } catch (error) {
            if (isUniqueConstraintError(error)) {
                throw new AppError("Bu e-posta hesabı bu kişide zaten kayıtlı.", {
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
            throw notFound("Hesap bulunamadı.", "GMAIL_ACCOUNT_NOT_FOUND");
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
                throw new AppError("Bu e-posta hesabı bu kişide zaten kayıtlı.", {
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
            throw notFound("Hesap bulunamadı.", "GMAIL_ACCOUNT_NOT_FOUND");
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
            throw notFound("Hesap bulunamadı.", "GMAIL_ACCOUNT_NOT_FOUND");
        }
        if (!account.passwordEnc) {
            throw notFound("Kayıtlı şifre yok.", "SENSITIVE_VALUE_NOT_FOUND");
        }

        const value = decrypt(account.passwordEnc);
        await this.personnelRepository.log({
            viewerId: actor.id,
            targetUserId: userId,
            gmailAccountId: accountId,
            field: account.kind === "OUTLOOK" ? "OUTLOOK_PASSWORD" : "GMAIL_PASSWORD",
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

    /* --------------------------- Çalışma modeli --------------------------- */

    /**
     * Çalışma modelini kişinin ekip yöneticisi belirler (Ekibim ekranı).
     * Admin herkesinkini değiştirebilir: ekipsizler ve yöneticilerin kendisi
     * için. Kişi kendi çalışma modelini değiştiremez. Kişi kartı yetkisi
     * gerekmez; değişiklik kişinin kayıt geçmişine düşer.
     */
    async setWorkLocation(
        actor: Actor,
        userId: number,
        workLocation: WorkLocationValue | null,
        ipAddress?: string,
    ): Promise<{ userId: number; workLocation: WorkLocationValue | null }> {
        await this.findUserOrThrow(userId);

        const allowed =
            actor.role === "ADMIN" ||
            // Kendi modeli: yalnız ekip yöneticisi ("my-teams:view" ona kendiliğinden açılır)
            (userId === actor.id && actor.permissions.includes("my-teams:view")) ||
            (userId !== actor.id &&
                (await this.personnelRepository.isTeamManagerOf(actor.id, userId)));

        if (!allowed) {
            throw new AppError(
                "Bu kişinin çalışma modelini yalnızca ekip yöneticisi belirleyebilir.",
                { statusCode: HTTP_STATUS.FORBIDDEN, code: "WORK_LOCATION_FORBIDDEN" },
            );
        }

        const profile = await this.personnelRepository.saveProfile(
            userId,
            { workLocation, updatedById: actor.id },
            [],
            { actorId: actor.id, ipAddress },
        );

        return { userId, workLocation: profile.workLocation };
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
                phone: text(payload.phone) ?? null,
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
        return this.serializeDependent(actor, row);
    }

    /** Eklendikten sonra 7 gün düzenlenebilir; Admin için süre sınırı yok. */
    async updateDependent(
        actor: Actor,
        userId: number,
        dependentId: number,
        payload: Partial<DependentInput>,
    ): Promise<DependentItem> {
        const current = await this.findDependentOrThrow(userId, dependentId);
        assertRecordEditable(current.createdAt, isAdmin(actor));

        const tc = diffSecret(current.tcNoEnc, normalizeTcNo(payload.tcNo));

        const row = await this.personnelRepository.updateDependent(
            dependentId,
            {
                relation: payload.relation,
                fullName: text(payload.fullName),
                tcNoEnc: tc.enc,
                phone: text(payload.phone),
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
        return this.serializeDependent(actor, row);
    }

    /** Eklendikten sonra 7 gün silinebilir; Admin için süre sınırı yok. */
    async deleteDependent(
        actor: Actor,
        userId: number,
        dependentId: number,
    ): Promise<void> {
        const current = await this.findDependentOrThrow(userId, dependentId);
        assertRecordEditable(current.createdAt, isAdmin(actor));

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
            source: "PERSON_CARD",
            sortOrder:
                await this.personnelRepository.nextEmergencyContactOrder(userId),
        });
        await this.personnelRepository.touchProfile(userId, actor.id);
        return this.serializeEmergencyContact(actor, row);
    }

    /**
     * Kişi kartından eklenen kayıt, eklendikten sonra 7 gün kişi kartından
     * düzenlenebilir. Kişinin Profilim'den eklediği kayda kişi kartından
     * dokunulamaz. Admin için ikisi de geçerli değil.
     */
    async updateEmergencyContact(
        actor: Actor,
        userId: number,
        contactId: number,
        payload: Partial<EmergencyContactInput>,
    ): Promise<EmergencyContactItem> {
        const current = await this.findEditableEmergencyContact(actor, userId, contactId);

        const row = await this.personnelRepository.updateEmergencyContact(
            current.id,
            {
                fullName: payload.fullName?.trim(),
                relationship: payload.relationship?.trim(),
                phone: payload.phone?.trim(),
            },
        );
        await this.personnelRepository.touchProfile(userId, actor.id);
        return this.serializeEmergencyContact(actor, row);
    }

    async deleteEmergencyContact(
        actor: Actor,
        userId: number,
        contactId: number,
    ): Promise<void> {
        const current = await this.findEditableEmergencyContact(actor, userId, contactId);
        await this.personnelRepository.deleteEmergencyContact(current.id);
        await this.personnelRepository.touchProfile(userId, actor.id);
    }

    private async findEditableEmergencyContact(
        actor: Actor,
        userId: number,
        contactId: number,
    ): Promise<EmergencyContactRow> {
        const current = await this.personnelRepository.findEmergencyContact(
            userId,
            contactId,
        );
        if (!current) {
            throw notFound("Acil durum kişisi bulunamadı.", "EMERGENCY_CONTACT_NOT_FOUND");
        }
        const admin = isAdmin(actor);
        if (!admin && current.source !== "PERSON_CARD") {
            throw recordSourceForbidden(
                "Bu kişiyi çalışan kendi Profilim sayfasından ekledi; yalnızca kendisi düzenleyip silebilir.",
            );
        }
        assertRecordEditable(current.createdAt, admin);
        return current;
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

    /** Unvanlar; düzeltme uyarısı için kaç kişide kullanıldığı da gelir */
    async listJobTitles(): Promise<SignatureJobTitleItem[]> {
        return this.listSignatureJobTitles();
    }

    /** Mail İmzaları formu: unvanlar + kullanan kişi sayısı */
    async listSignatureJobTitles(): Promise<SignatureJobTitleItem[]> {
        const rows = await this.personnelRepository.findJobTitlesWithUsage();
        return rows.map((r) => ({
            id: r.id,
            nameTr: r.nameTr,
            nameEn: r.nameEn,
            userCount: r._count.profiles,
        }));
    }

    /**
     * Yanlış yazılmış unvanı düzeltir (yeni unvan oluşturmaz). Unvanı kullanan
     * herkesin kişi kartına ve imzasına yansır. Baş harf kuralı burada da geçerli;
     * İngilizcesi boş bırakılabilir.
     */
    async renameJobTitle(
        actor: Actor,
        id: number,
        payload: JobTitleInput,
        ipAddress?: string,
    ): Promise<SignatureJobTitleItem> {
        const nameEn = text(payload.nameEn);
        try {
            const row = await this.personnelRepository.renameJobTitle(
                id,
                titleCaseTr(payload.nameTr),
                nameEn ? titleCaseEn(nameEn) : null,
                { actorId: actor.id, ipAddress },
            );
            if (!row) throw notFound("Unvan bulunamadı.", "JOB_TITLE_NOT_FOUND");
            return {
                id: row.id,
                nameTr: row.nameTr,
                nameEn: row.nameEn,
                userCount: row._count.profiles,
            };
        } catch (error) {
            if (isUniqueConstraintError(error)) {
                throw new AppError("Bu adla başka bir unvan zaten kayıtlı.", {
                    statusCode: HTTP_STATUS.CONFLICT,
                    code: "JOB_TITLE_ALREADY_EXISTS",
                });
            }
            throw error;
        }
    }

    async createJobTitle(payload: JobTitleInput): Promise<JobTitleItem> {
        try {
            // Her kelimenin baş harfi büyük ("iş güvenliği uzmanı" -> "İş Güvenliği Uzmanı")
            const nameEn = text(payload.nameEn);
            const row = await this.personnelRepository.createJobTitle(
                titleCaseTr(payload.nameTr),
                nameEn ? titleCaseEn(nameEn) : null,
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

    private async findUserOrThrow(userId: number): Promise<User> {
        const user = await this.userRepository.findById(userId);
        if (!user) throw notFound("Kişi bulunamadı.", "USER_NOT_FOUND");
        return user;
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

    private async findDocumentOrThrow(
        userId: number,
        id: number,
    ): Promise<DocumentRow> {
        const row = await this.personnelRepository.findDocument(userId, id);
        if (!row) throw notFound("Evrak bulunamadı.", "DOCUMENT_NOT_FOUND");
        return row;
    }

    /** Mesai bitişi başlangıçtan sonra olmalı (gece vardiyası desteklenmiyor: ÇSYS 21.00'de kapanır). */
    private async assertValidShift(userId: number, payload: UpdateProfileInput) {
        if (payload.shiftStartTime === undefined && payload.shiftEndTime === undefined) return;
        const current = await this.personnelRepository.findProfile(userId);
        const start = payload.shiftStartTime !== undefined ? payload.shiftStartTime : current?.shiftStartTime;
        const end = payload.shiftEndTime !== undefined ? payload.shiftEndTime : current?.shiftEndTime;
        if (start && end && end <= start) {
            throw new AppError("Mesai bitiş saati başlangıç saatinden sonra olmalı.", {
                statusCode: HTTP_STATUS.BAD_REQUEST,
                code: "INVALID_SHIFT_TIMES",
            });
        }
    }

    /* --------------------------- Serileştirme --------------------------- */

    private serialize(
        actor: Actor,
        userId: number,
        p: ProfileWithRelations | null,
        includeSensitive: boolean,
        /** User.phone (şirket cebi): imzadaki cebi seçmek için */
        companyPhone: string | null,
    ): PersonnelProfileItem {
        return {
            userId,
            // İmza için: şirket cebi yoksa şahsi telefon. Hassas bilgi izni olmasa da
            // gelir, çünkü imzada zaten yazıyor.
            ...pickSignaturePhone(companyPhone, p?.personalPhone),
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
            workType: p?.workType ?? null,
            workLocation: p?.workLocation ?? null,
            shift: {
                name: p?.shiftName ?? null,
                startTime: p?.shiftStartTime ?? null,
                endTime: p?.shiftEndTime ?? null,
                dailyMinutes: p?.shiftDailyMinutes ?? null,
            },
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
                    maritalStatus: p?.maritalStatus ?? null,
                    personalEmails: p?.personalEmails ?? [],
                    personalPhone: p?.personalPhone ?? null,
                    personalVehiclePlate: p?.personalVehiclePlate ?? null,
                    personalVehicleModel: p?.personalVehicleModel ?? null,
                    officialStartDate: fromDate(p?.officialStartDate ?? null),
                    leaveDate: fromDate(p?.leaveDate ?? null),
                    leaveReason: p?.leaveReason ?? null,
                    hasBes: p?.hasBes ?? null,
                    hasIep: p?.hasIep ?? null,
                    // Standart yanıtta sadece maskeli
                    tcNoMasked: maskOrNull(p?.tcNoEnc, maskTcNo),
                    ibanMasked: maskOrNull(p?.ibanEnc, maskIban),
                    address: p?.address ?? null,
                    dependents: (p?.dependents ?? []).map((d) =>
                        this.serializeDependent(actor, d),
                    ),
                    emergencyContacts: (p?.emergencyContacts ?? []).map((c) =>
                        this.serializeEmergencyContact(actor, c),
                    ),
                    documents: (p?.documents ?? []).map((d) =>
                        this.serializeDocument(d),
                    ),
                }
                : null,
        };
    }

    private serializeDependent(actor: Actor, d: DependentRow): DependentItem {
        return {
            id: d.id,
            relation: d.relation,
            fullName: d.fullName,
            tcNoMasked: maskOrNull(d.tcNoEnc, maskTcNo),
            phone: d.phone,
            birthDate: fromDate(d.birthDate),
            editableUntil: editableUntil(d.createdAt).toISOString(),
            canEdit:
                actor.permissions.includes("people:profile:edit") &&
                (isAdmin(actor) || !isRecordLocked(d.createdAt)),
        };
    }

    private serializeEmergencyContact(
        actor: Actor,
        c: EmergencyContactRow,
    ): EmergencyContactItem {
        return {
            id: c.id,
            fullName: c.fullName,
            relationship: c.relationship,
            phone: c.phone,
            source: c.source,
            editableUntil: editableUntil(c.createdAt).toISOString(),
            canEdit:
                actor.permissions.includes("people:profile:edit") &&
                (isAdmin(actor) ||
                    (c.source === "PERSON_CARD" && !isRecordLocked(c.createdAt))),
        };
    }

    private serializeGmailAccount(
        account: GmailAccountRow,
    ): PersonnelGmailAccountItem {
        return {
            id: account.id,
            kind: account.kind,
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
