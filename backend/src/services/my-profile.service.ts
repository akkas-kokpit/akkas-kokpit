import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import { isBirthdayOn } from "../utils/birthday.js";
import { birthdayWishesEnabled } from "./birthday-wish.service.js";
import { decrypt } from "../utils/crypto.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { todayInIstanbul } from "../utils/istanbul-date.js";
import { isValidPlate, normalizePlate } from "../utils/normalize-plate.js";
import { assertPhoneAvailable } from "../utils/phone-owner.js";
import { photoUrlFor } from "../utils/profile-photo-storage.js";
import {
    assertRecordEditable,
    editableUntil,
    isRecordLocked,
    recordSourceForbidden,
} from "../utils/record-edit-window.js";

/**
 * Profilim: kişinin kendi bilgileri.
 * Kişi sadece şahsi e-posta / cebini ve şahsi aracını değiştirebilir (doğum tarihi İK'da);
 * acil durum kişisi ekleyebilir; kendi eklediği kişiyi eklendikten sonra
 * 7 gün düzenleyip silebilir, sonra kayıt kilitlenir. İK'nın kişi kartından
 * eklediği kişiye Profilim'den dokunulamaz. Admin için ikisi de geçerli değil.
 * iletişim bilgileri İK / yönetici tarafından kişi kartından yönetilir.
 */

export type EmergencyContactItem = {
    id: number;
    fullName: string;
    relationship: string;
    phone: string;
    /** Kişi bu kaydı Profilim'den kendisi mi ekledi (değilse İK kişi kartından ekledi) */
    addedByMe: boolean;
    /** Düzenleme süresinin bittiği an (ISO). Eklenmeden 7 gün sonra. */
    editableUntil: string;
    /** Kişi bu kaydı şu an düzenleyip silebilir mi */
    canEdit: boolean;
};

/** Ek e-posta hesabı (ek Outlook ya da Gmail). Şifre açık gönderilmez, "Göster" ile ayrıca istenir. */
export type MyAccountItem = {
    id: number;
    email: string;
    hasPassword: boolean;
};

export type MyProfile = {
    id: number;
    firstName: string;
    lastName: string;
    email: string;
    /** Şirket cep */
    phone: string | null;
    role: string;
    photoUrl: string | null;
    teams: string[];
    // Kişisel
    gender: string | null;
    birthDate: string | null;
    /** Doğum günü çalışanlardan gizli mi; bu özellik kapalıysa ya da tarih yoksa null */
    birthdayHidden: boolean | null;
    maritalStatus: string | null;
    // Şirket
    jobTitle: string | null;
    company: string | null;
    workType: string | null;
    startDate: string | null;
    extension: string | null;
    /** Giriş yapılan Outlook hesabının (email) şifresi kayıtlı mı */
    hasOutlookPassword: boolean;
    /** Ek Outlook hesapları */
    outlookAccounts: MyAccountItem[];
    /** "Diğer (Gmail)" hesapları */
    gmailAccounts: MyAccountItem[];
    // Şahsi iletişim
    personalEmails: string[];
    personalPhone: string | null;
    /** Şahsi araç: günlük kayıtta "Şahsi araç" seçilince plaka buradan gelir */
    personalVehiclePlate: string | null;
    personalVehicleModel: string | null;
    emergencyContacts: EmergencyContactItem[];
    /** Kokpit şifresinin son değiştirildiği an (ISO); hiç değiştirilmediyse null */
    passwordChangedAt: string | null;
};

/** Kişinin kendi değiştirebildiği alanlar; başka alan gönderilirse yok sayılır */
export type UpdateMyProfileInput = Partial<{
    /** Tam liste; boş liste = hepsini sil */
    personalEmails: unknown;
    personalPhone: string | null;
    personalVehiclePlate: unknown;
    personalVehicleModel: unknown;
    birthdayHidden: unknown;
}>;

export type EmergencyContactInput = {
    fullName?: unknown;
    relationship?: unknown;
    phone?: unknown;
};

type FieldError = { field: string; message: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_PERSONAL_EMAILS = 5;

function dateOnly(value: Date | null | undefined): string | null {
    return value ? value.toISOString().slice(0, 10) : null;
}

function validationError(errors: FieldError[]): AppError {
    return new AppError(errors[0]?.message ?? "Bilgiler geçersiz.", {
        statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
        code: "VALIDATION_ERROR",
        errors,
    });
}

/** Boş metin null olur; uzunluk sınırı aşılırsa hata */
function optionalText(
    value: unknown,
    field: string,
    label: string,
    max: number,
    errors: FieldError[],
): string | null {
    if (value === null || value === undefined) return null;
    if (typeof value !== "string") {
        errors.push({ field, message: `${label} geçersiz.` });
        return null;
    }
    const trimmed = value.trim();
    if (trimmed.length > max) {
        errors.push({ field, message: `${label} en fazla ${max} karakter olabilir.` });
    }
    return trimmed || null;
}

/** Cep telefonu: 0 ile başlayan 11 hane (boşluklar atılır) → "05321234567" */
function normalizePhone(
    value: unknown,
    field: string,
    label: string,
    errors: FieldError[],
    required = false,
): string | null {
    if (value === null || value === undefined || value === "") {
        if (required) errors.push({ field, message: `${label} zorunludur.` });
        return null;
    }
    if (typeof value !== "string") {
        errors.push({ field, message: `${label} geçersiz.` });
        return null;
    }
    let digits = value.replace(/[\s()-]/g, "");
    if (digits.startsWith("+90")) digits = `0${digits.slice(3)}`;
    if (!/^0\d{10}$/.test(digits)) {
        errors.push({ field, message: `${label} 0 ile başlayan 11 haneli olmalı (0 5xx xxx xx xx).` });
        return null;
    }
    return digits;
}

export class MyProfileService {
    /** Bugün (İstanbul) kişinin doğum günü mü; kartta tarih yoksa false */
    async isBirthdayToday(userId: number): Promise<boolean> {
        const profile = await prisma.personnelProfile.findUnique({
            where: { userId },
            select: { birthDate: true },
        });
        return isBirthdayOn(profile?.birthDate, todayInIstanbul());
    }

    async get(userId: number): Promise<MyProfile> {
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                phone: true,
                role: true,
                photoStoredName: true,
                passwordChangedAt: true,
                teamMemberships: { select: { team: { select: { name: true } } } },
                managedTeams: { select: { name: true } },
                profile: {
                    select: {
                        gender: true,
                        birthDate: true,
                        birthdayHidden: true,
                        maritalStatus: true,
                        workType: true,
                        officialStartDate: true,
                        extension: true,
                        companyGmail: true,
                        outlookPasswordEnc: true,
                        personalEmails: true,
                        personalPhone: true,
                        personalVehiclePlate: true,
                        personalVehicleModel: true,
                        company: { select: { name: true } },
                        jobTitle: { select: { nameTr: true } },
                        gmailAccounts: {
                            select: { id: true, kind: true, email: true, passwordEnc: true },
                            orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
                        },
                        emergencyContacts: {
                            select: {
                                id: true,
                                fullName: true,
                                relationship: true,
                                phone: true,
                                source: true,
                                createdAt: true,
                            },
                            orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
                        },
                    },
                },
            },
        });

        if (!user) {
            throw new AppError("Kullanıcı bulunamadı.", {
                statusCode: HTTP_STATUS.NOT_FOUND,
                code: "USER_NOT_FOUND",
            });
        }

        const profile = user.profile;
        const teams = new Set([
            ...user.teamMemberships.map((m) => m.team.name),
            ...user.managedTeams.map((t) => t.name),
        ]);
        const accounts = profile?.gmailAccounts ?? [];
        const toItem = (a: (typeof accounts)[number]): MyAccountItem => ({
            id: a.id,
            email: a.email,
            hasPassword: Boolean(a.passwordEnc),
        });
        const gmailAccounts = accounts.filter((a) => a.kind === "GMAIL").map(toItem);
        // Geçiş dönemi: listeye aktarılmamış eski tek Gmail alanı (şifresi yok)
        if (gmailAccounts.length === 0 && profile?.companyGmail) {
            gmailAccounts.push({ id: 0, email: profile.companyGmail, hasPassword: false });
        }

        return {
            id: user.id,
            firstName: user.firstName,
            lastName: user.lastName,
            email: user.email,
            phone: user.phone,
            role: user.role,
            photoUrl: photoUrlFor(user.photoStoredName),
            teams: [...teams].sort((a, b) => a.localeCompare(b, "tr-TR")),
            gender: profile?.gender ?? null,
            birthDate: dateOnly(profile?.birthDate),
            birthdayHidden:
                birthdayWishesEnabled() && profile?.birthDate ? profile.birthdayHidden : null,
            maritalStatus: profile?.maritalStatus ?? null,
            jobTitle: profile?.jobTitle?.nameTr ?? null,
            company: profile?.company?.name ?? null,
            workType: profile?.workType ?? null,
            startDate: dateOnly(profile?.officialStartDate),
            extension: profile?.extension ?? null,
            hasOutlookPassword: Boolean(profile?.outlookPasswordEnc),
            outlookAccounts: accounts.filter((a) => a.kind === "OUTLOOK").map(toItem),
            gmailAccounts,
            personalEmails: profile?.personalEmails ?? [],
            personalPhone: profile?.personalPhone ?? null,
            personalVehiclePlate: profile?.personalVehiclePlate ?? null,
            personalVehicleModel: profile?.personalVehicleModel ?? null,
            emergencyContacts: (profile?.emergencyContacts ?? []).map((c) => {
                const addedByMe = c.source === "MY_PROFILE";
                return {
                    id: c.id,
                    fullName: c.fullName,
                    relationship: c.relationship,
                    phone: c.phone,
                    addedByMe,
                    editableUntil: editableUntil(c.createdAt).toISOString(),
                    canEdit:
                        user.role === "ADMIN" ||
                        (addedByMe && !isRecordLocked(c.createdAt)),
                };
            }),
            passwordChangedAt: user.passwordChangedAt?.toISOString() ?? null,
        };
    }

    /** Sadece gönderilen alanlar değişir */
    async update(userId: number, input: UpdateMyProfileInput): Promise<MyProfile> {
        const errors: FieldError[] = [];
        const data: {
            personalEmails?: string[];
            personalPhone?: string | null;
            personalVehiclePlate?: string | null;
            personalVehicleModel?: string | null;
            birthdayHidden?: boolean;
        } = {};
        const has = (key: keyof UpdateMyProfileInput) =>
            Object.prototype.hasOwnProperty.call(input, key);

        if (has("personalEmails")) {
            const raw = input.personalEmails;
            if (raw !== null && !Array.isArray(raw)) {
                errors.push({ field: "personalEmails", message: "Şahsi e-posta geçersiz." });
            } else {
                const list: string[] = [];
                for (const item of raw ?? []) {
                    const email = optionalText(item, "personalEmails", "Şahsi e-posta", 160, errors);
                    if (!email) continue;
                    if (/[^\x21-\x7E]/.test(email)) {
                        errors.push({ field: "personalEmails", message: "E-posta adresinde Türkçe karakter olamaz." });
                        continue;
                    }
                    if (!EMAIL_PATTERN.test(email)) {
                        errors.push({ field: "personalEmails", message: `Şahsi e-posta geçersiz: ${email}` });
                        continue;
                    }
                    const lower = email.toLocaleLowerCase("tr-TR");
                    if (!list.includes(lower)) list.push(lower);
                }
                if (list.length > MAX_PERSONAL_EMAILS) {
                    errors.push({
                        field: "personalEmails",
                        message: `En fazla ${MAX_PERSONAL_EMAILS} şahsi e-posta eklenebilir.`,
                    });
                }
                data.personalEmails = list;
            }
        }

        if (has("personalPhone")) {
            data.personalPhone = normalizePhone(input.personalPhone, "personalPhone", "Şahsi cep", errors);
        }

        if (has("personalVehiclePlate")) {
            const raw = optionalText(input.personalVehiclePlate, "personalVehiclePlate", "Plaka", 15, errors);
            const plate = raw ? normalizePlate(raw) : null;
            if (plate && !isValidPlate(plate)) {
                errors.push({ field: "personalVehiclePlate", message: "Plaka 34 ABC 123 biçiminde olmalı." });
            }
            data.personalVehiclePlate = plate;
        }

        if (has("personalVehicleModel")) {
            data.personalVehicleModel = optionalText(
                input.personalVehicleModel, "personalVehicleModel", "Model", 60, errors,
            );
        }

        if (has("birthdayHidden")) {
            if (typeof input.birthdayHidden === "boolean") data.birthdayHidden = input.birthdayHidden;
            else errors.push({ field: "birthdayHidden", message: "Doğum günü tercihi geçersiz." });
        }

        if (errors.length > 0) throw validationError(errors);

        // Aynı numara başka bir kişide kayıtlıysa kabul edilmez
        if (data.personalPhone) {
            await assertPhoneAvailable(data.personalPhone, {
                exceptUserId: userId,
                field: "personalPhone",
                revealOwner: false,
            });
        }

        if (Object.keys(data).length > 0) {
            // Kişi kartı henüz açılmamışsa oluşturulur
            await prisma.personnelProfile.upsert({
                where: { userId },
                create: { userId, ...data, updatedById: userId },
                update: { ...data, updatedById: userId },
            });
        }

        return this.get(userId);
    }

    private parseContact(input: EmergencyContactInput) {
        const errors: FieldError[] = [];
        const fullName = optionalText(input.fullName, "fullName", "Ad soyad", 120, errors);
        const relationship = optionalText(input.relationship, "relationship", "Yakınlık", 60, errors);
        const phone = normalizePhone(input.phone, "phone", "Cep telefonu", errors, true);
        if (!fullName) errors.push({ field: "fullName", message: "Ad soyad zorunludur." });
        if (!relationship) errors.push({ field: "relationship", message: "Yakınlık zorunludur." });
        if (errors.length > 0) throw validationError(errors);
        return { fullName: fullName!, relationship: relationship!, phone: phone! };
    }

    /** Eklenen kişi 7 gün boyunca düzenlenip silinebilir */
    async addEmergencyContact(userId: number, input: EmergencyContactInput): Promise<MyProfile> {
        const contact = this.parseContact(input);

        await prisma.$transaction(async (tx) => {
            // Acil durum kişisi kişi kartına bağlı: kart yoksa oluştur
            await tx.personnelProfile.upsert({
                where: { userId },
                create: { userId, updatedById: userId },
                update: { updatedById: userId },
            });
            const last = await tx.emergencyContact.findFirst({
                where: { userId },
                orderBy: { sortOrder: "desc" },
                select: { sortOrder: true },
            });
            await tx.emergencyContact.create({
                data: {
                    userId,
                    ...contact,
                    source: "MY_PROFILE",
                    sortOrder: (last?.sortOrder ?? -1) + 1,
                },
            });
        });

        return this.get(userId);
    }


    /** Tüm alanlar gönderilir (ekleme formuyla aynı kurallar) */
    async updateEmergencyContact(
        userId: number,
        contactId: number,
        input: EmergencyContactInput,
    ): Promise<MyProfile> {
        await this.findEditableContact(userId, contactId);
        const contact = this.parseContact(input);
        await prisma.emergencyContact.update({ where: { id: contactId }, data: contact });
        return this.get(userId);
    }

    async deleteEmergencyContact(userId: number, contactId: number): Promise<MyProfile> {
        await this.findEditableContact(userId, contactId);
        await prisma.emergencyContact.delete({ where: { id: contactId } });
        return this.get(userId);
    }

    /**
     * Kişi yalnızca kendi eklediği kaydı, eklendikten sonra 7 gün içinde
     * değiştirebilir. Admin için ikisi de geçerli değil.
     */
    private async findEditableContact(userId: number, contactId: number) {
        const [contact, user] = await Promise.all([
            prisma.emergencyContact.findFirst({
                where: { id: contactId, userId },
                select: { id: true, source: true, createdAt: true },
            }),
            prisma.user.findUnique({ where: { id: userId }, select: { role: true } }),
        ]);
        if (!contact) {
            throw new AppError("Acil durum kişisi bulunamadı.", {
                statusCode: HTTP_STATUS.NOT_FOUND,
                code: "EMERGENCY_CONTACT_NOT_FOUND",
            });
        }
        const isAdmin = user?.role === "ADMIN";
        if (!isAdmin && contact.source !== "MY_PROFILE") {
            throw recordSourceForbidden(
                "Bu kişiyi İK kişi kartından ekledi; buradan düzenlenemez ve silinemez.",
            );
        }
        assertRecordEditable(contact.createdAt, isAdmin);
        return contact;
    }

    /**
     * Kişinin kendi şifresini görmesi. accountId yoksa giriş yapılan Outlook
     * hesabının şifresi, varsa o ek hesabın şifresi. Her görüntüleme kişi
     * kartındaki erişim kaydına düşer.
     */
    async revealOwnPassword(userId: number, accountId?: number): Promise<string> {
        if (accountId === undefined) {
            const profile = await prisma.personnelProfile.findUnique({
                where: { userId },
                select: { outlookPasswordEnc: true },
            });
            if (!profile?.outlookPasswordEnc) throw this.noPassword();
            const value = decrypt(profile.outlookPasswordEnc);
            await prisma.sensitiveAccessLog.create({
                data: { viewerId: userId, targetUserId: userId, field: "OUTLOOK_PASSWORD", action: "VIEW" },
            });
            return value;
        }

        const account = await prisma.personnelGmailAccount.findFirst({
            where: { id: accountId, userId },
            select: { id: true, kind: true, passwordEnc: true },
        });
        if (!account) {
            throw new AppError("Hesap bulunamadı.", {
                statusCode: HTTP_STATUS.NOT_FOUND,
                code: "GMAIL_ACCOUNT_NOT_FOUND",
            });
        }
        if (!account.passwordEnc) throw this.noPassword();
        const value = decrypt(account.passwordEnc);
        await prisma.sensitiveAccessLog.create({
            data: {
                viewerId: userId,
                targetUserId: userId,
                gmailAccountId: account.id,
                field: account.kind === "OUTLOOK" ? "OUTLOOK_PASSWORD" : "GMAIL_PASSWORD",
                action: "VIEW",
            },
        });
        return value;
    }

    private noPassword(): AppError {
        return new AppError("Kayıtlı şifre yok. İK ile iletişime geç.", {
            statusCode: HTTP_STATUS.NOT_FOUND,
            code: "SENSITIVE_VALUE_NOT_FOUND",
        });
    }
}

export const myProfileService = new MyProfileService();