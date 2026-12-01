import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import { decrypt } from "../utils/crypto.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { assertPhoneAvailable } from "../utils/phone-owner.js";
import { photoUrlFor } from "../utils/profile-photo-storage.js";

/**
 * Profilim: kişinin kendi bilgileri.
 * Kişi sadece doğum tarihini ve şahsi e-posta / cebini değiştirebilir;
 * acil durum kişisi ekleyebilir ama eklenen kişiyi düzenleyemez, silemez.
 * iletişim bilgileri İK / yönetici tarafından kişi kartından yönetilir.
 */

export type EmergencyContactItem = {
    id: number;
    fullName: string;
    relationship: string;
    phone: string;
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
    emergencyContacts: EmergencyContactItem[];
    /** Kokpit şifresinin son değiştirildiği an (ISO); hiç değiştirilmediyse null */
    passwordChangedAt: string | null;
};

/** Kişinin kendi değiştirebildiği alanlar; başka alan gönderilirse yok sayılır */
export type UpdateMyProfileInput = Partial<{
    birthDate: string | null;
    /** Tam liste; boş liste = hepsini sil */
    personalEmails: unknown;
    personalPhone: string | null;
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
        errors.push({ field, message: `${label} 0 ile başlayan 11 haneli olmalı (05xx xxx xx xx).` });
        return null;
    }
    return digits;
}

export class MyProfileService {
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
                        maritalStatus: true,
                        workType: true,
                        officialStartDate: true,
                        extension: true,
                        companyGmail: true,
                        outlookPasswordEnc: true,
                        personalEmails: true,
                        personalPhone: true,
                        company: { select: { name: true } },
                        jobTitle: { select: { nameTr: true } },
                        gmailAccounts: {
                            select: { id: true, kind: true, email: true, passwordEnc: true },
                            orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
                        },
                        emergencyContacts: {
                            select: { id: true, fullName: true, relationship: true, phone: true },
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
            emergencyContacts: profile?.emergencyContacts ?? [],
            passwordChangedAt: user.passwordChangedAt?.toISOString() ?? null,
        };
    }

    /** Sadece gönderilen alanlar değişir */
    async update(userId: number, input: UpdateMyProfileInput): Promise<MyProfile> {
        const errors: FieldError[] = [];
        const data: {
            birthDate?: Date | null;
            personalEmails?: string[];
            personalPhone?: string | null;
        } = {};
        const has = (key: keyof UpdateMyProfileInput) =>
            Object.prototype.hasOwnProperty.call(input, key);

        if (has("birthDate")) {
            const value = input.birthDate;
            if (value === null || value === "") {
                data.birthDate = null;
            } else if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
                errors.push({ field: "birthDate", message: "Doğum tarihi geçersiz." });
            } else {
                const date = new Date(`${value}T00:00:00Z`);
                const year = Number(value.slice(0, 4));
                if (Number.isNaN(date.getTime()) || year < 1900 || date > new Date()) {
                    errors.push({ field: "birthDate", message: "Doğum tarihi geçersiz." });
                } else {
                    data.birthDate = date;
                }
            }
        }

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

    /** Eklenen kişi sonradan düzenlenemez ve silinemez */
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
                data: { userId, ...contact, sortOrder: (last?.sortOrder ?? -1) + 1 },
            });
        });

        return this.get(userId);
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