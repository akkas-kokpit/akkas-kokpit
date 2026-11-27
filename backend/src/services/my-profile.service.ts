import { BloodType, MaritalStatus } from "../generated/prisma/client.js";

import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import { decrypt } from "../utils/crypto.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { assertPhoneAvailable } from "../utils/phone-owner.js";
import { photoUrlFor } from "../utils/profile-photo-storage.js";

/**
 * Profilim: kişinin kendi bilgileri.
 * Kişi sadece kendi kişisel bilgilerini (kızlık soyadı, doğum tarihi, medeni durum,
 * kan grubu, şahsi e-posta / cep) ve acil durum kişilerini değiştirebilir.
 * Ad soyad, cinsiyet ve şirket iletişim bilgileri İK / yönetici tarafından yönetilir.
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
    maidenName: string | null;
    birthDate: string | null;
    maritalStatus: string | null;
    bloodType: string | null;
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
    personalEmail: string | null;
    personalPhone: string | null;
    emergencyContacts: EmergencyContactItem[];
    /** Kokpit şifresinin son değiştirildiği an (ISO); hiç değiştirilmediyse null */
    passwordChangedAt: string | null;
};

export type UpdateMyProfileInput = Partial<{
    maidenName: string | null;
    birthDate: string | null;
    maritalStatus: string | null;
    bloodType: string | null;
    personalEmail: string | null;
    personalPhone: string | null;
}>;

export type EmergencyContactInput = {
    fullName?: unknown;
    relationship?: unknown;
    phone?: unknown;
};

type FieldError = { field: string; message: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
                        maidenName: true,
                        birthDate: true,
                        maritalStatus: true,
                        bloodType: true,
                        workType: true,
                        actualStartDate: true,
                        officialStartDate: true,
                        extension: true,
                        companyGmail: true,
                        outlookPasswordEnc: true,
                        personalEmail: true,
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
            maidenName: profile?.maidenName ?? null,
            birthDate: dateOnly(profile?.birthDate),
            maritalStatus: profile?.maritalStatus ?? null,
            bloodType: profile?.bloodType ?? null,
            jobTitle: profile?.jobTitle?.nameTr ?? null,
            company: profile?.company?.name ?? null,
            workType: profile?.workType ?? null,
            startDate: dateOnly(profile?.actualStartDate ?? profile?.officialStartDate),
            extension: profile?.extension ?? null,
            hasOutlookPassword: Boolean(profile?.outlookPasswordEnc),
            outlookAccounts: accounts.filter((a) => a.kind === "OUTLOOK").map(toItem),
            gmailAccounts,
            personalEmail: profile?.personalEmail ?? null,
            personalPhone: profile?.personalPhone ?? null,
            emergencyContacts: profile?.emergencyContacts ?? [],
            passwordChangedAt: user.passwordChangedAt?.toISOString() ?? null,
        };
    }

    /** Sadece gönderilen alanlar değişir */
    async update(userId: number, input: UpdateMyProfileInput): Promise<MyProfile> {
        const errors: FieldError[] = [];
        const data: {
            maidenName?: string | null;
            birthDate?: Date | null;
            maritalStatus?: MaritalStatus | null;
            bloodType?: BloodType | null;
            personalEmail?: string | null;
            personalPhone?: string | null;
        } = {};
        const has = (key: keyof UpdateMyProfileInput) =>
            Object.prototype.hasOwnProperty.call(input, key);

        if (has("maidenName")) {
            data.maidenName = optionalText(input.maidenName, "maidenName", "Kızlık soyadı", 80, errors);
        }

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

        if (has("maritalStatus")) {
            const value = input.maritalStatus;
            if (value === null || value === "") data.maritalStatus = null;
            else if (Object.values(MaritalStatus).includes(value as MaritalStatus)) data.maritalStatus = value as MaritalStatus;
            else errors.push({ field: "maritalStatus", message: "Medeni durum geçersiz." });
        }

        if (has("bloodType")) {
            const value = input.bloodType;
            if (value === null || value === "") data.bloodType = null;
            else if (Object.values(BloodType).includes(value as BloodType)) data.bloodType = value as BloodType;
            else errors.push({ field: "bloodType", message: "Kan grubu geçersiz." });
        }

        if (has("personalEmail")) {
            const email = optionalText(input.personalEmail, "personalEmail", "Şahsi e-posta", 160, errors);
            if (email && !EMAIL_PATTERN.test(email)) {
                errors.push({ field: "personalEmail", message: "Şahsi e-posta geçersiz." });
            }
            data.personalEmail = email ? email.toLocaleLowerCase("tr-TR") : null;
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

    async updateEmergencyContact(
        userId: number,
        contactId: number,
        input: EmergencyContactInput,
    ): Promise<MyProfile> {
        const contact = this.parseContact(input);
        // userId koşulu: kişi sadece kendi acil durum kişisini değiştirebilir
        const result = await prisma.emergencyContact.updateMany({
            where: { id: contactId, userId },
            data: contact,
        });
        if (result.count === 0) throw this.contactNotFound();
        return this.get(userId);
    }

    async removeEmergencyContact(userId: number, contactId: number): Promise<MyProfile> {
        const result = await prisma.emergencyContact.deleteMany({
            where: { id: contactId, userId },
        });
        if (result.count === 0) throw this.contactNotFound();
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

    private contactNotFound(): AppError {
        return new AppError("Acil durum kişisi bulunamadı.", {
            statusCode: HTTP_STATUS.NOT_FOUND,
            code: "EMERGENCY_CONTACT_NOT_FOUND",
        });
    }
}

export const myProfileService = new MyProfileService();