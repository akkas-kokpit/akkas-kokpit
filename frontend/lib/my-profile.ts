import { apiFetch } from "@/lib/api";
import { formatPhone as formatPhoneDisplay } from "@/lib/phone";

/** Profilim: giriş yapan kişinin kendi bilgileri (backend: GET /auth/me/profile) */
export type EmergencyContact = {
    id: number;
    fullName: string;
    relationship: string;
    phone: string;
    /** Kişi bu kaydı Profilim'den kendisi mi ekledi (değilse İK kişi kartından ekledi) */
    addedByMe: boolean;
    /** Düzenleme süresinin bittiği an (ISO): eklenmeden 7 gün sonra */
    editableUntil: string;
    /** Kişi bu kaydı şu an düzenleyip silebilir mi (kural backend'de) */
    canEdit: boolean;
};

/** Ek e-posta hesabı (ek Outlook ya da Gmail). id 0: listeye aktarılmamış eski Gmail kaydı */
export type MyAccount = {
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
    gender: "MALE" | "FEMALE" | null;
    /** "YYYY-AA-GG" */
    birthDate: string | null;
    /** Doğum günü çalışanlardan gizli mi; null ise bu seçenek gösterilmez */
    birthdayHidden: boolean | null;
    maritalStatus: "SINGLE" | "MARRIED" | null;
    jobTitle: string | null;
    company: string | null;
    workType: "FULL_TIME" | "PART_TIME" | "CONSULTANT" | null;
    /** İşe başlama "YYYY-AA-GG" */
    startDate: string | null;
    extension: string | null;
    /** Giriş yapılan Outlook hesabının şifresi kayıtlı mı */
    hasOutlookPassword: boolean;
    /** Ek Outlook hesapları */
    outlookAccounts: MyAccount[];
    /** "Diğer (Gmail)" hesapları */
    gmailAccounts: MyAccount[];
    /** Birden fazla olabilir */
    personalEmails: string[];
    personalPhone: string | null;
    /** Şahsi araç: günlük kayıtta "Şahsi araç" seçilince plaka buradan gelir */
    personalVehiclePlate: string | null;
    personalVehicleModel: string | null;
    emergencyContacts: EmergencyContact[];
    /** Kokpit şifresinin son değiştirildiği an (ISO) */
    passwordChangedAt: string | null;
};

/** Kişinin kendisinin değiştirebildiği alanlar */
/** Doğum tarihi İK tarafından girilir, burada yok */
export type MyProfileInput = Partial<{
    /** Tam liste gönderilir; boş liste = hepsini sil */
    personalEmails: string[];
    personalPhone: string | null;
    personalVehiclePlate: string | null;
    personalVehicleModel: string | null;
    birthdayHidden: boolean;
}>;

export type EmergencyContactInput = {
    fullName: string;
    relationship: string;
    phone: string;
};

export const GENDER_LABELS = { MALE: "Erkek", FEMALE: "Kadın" } as const;
export const MARITAL_LABELS = { SINGLE: "Bekâr", MARRIED: "Evli" } as const;
export const WORK_TYPE_TEXT = {
    FULL_TIME: "Tam zamanlı",
    PART_TIME: "Yarı zamanlı",
    CONSULTANT: "Danışman",
} as const;

type ProfileResponse = { profile: MyProfile };

export async function fetchMyProfile(): Promise<MyProfile> {
    return (await apiFetch<ProfileResponse>("/auth/me/profile")).profile;
}

export async function updateMyProfile(input: MyProfileInput): Promise<MyProfile> {
    const result = await apiFetch<ProfileResponse>("/auth/me/profile", {
        method: "PATCH",
        body: JSON.stringify(input),
    });
    return result.profile;
}

export async function addEmergencyContact(input: EmergencyContactInput): Promise<MyProfile> {
    const result = await apiFetch<ProfileResponse>("/auth/me/emergency-contacts", {
        method: "POST",
        body: JSON.stringify(input),
    });
    return result.profile;
}

/* Kişi kendi eklediği acil durum kişisini eklendikten sonra 7 gün düzenleyip silebilir. */

export async function updateEmergencyContact(
    contactId: number,
    input: EmergencyContactInput,
): Promise<MyProfile> {
    const result = await apiFetch<ProfileResponse>(`/auth/me/emergency-contacts/${contactId}`, {
        method: "PATCH",
        body: JSON.stringify(input),
    });
    return result.profile;
}

export async function deleteEmergencyContact(contactId: number): Promise<MyProfile> {
    const result = await apiFetch<ProfileResponse>(`/auth/me/emergency-contacts/${contactId}`, {
        method: "DELETE",
    });
    return result.profile;
}

/** "05321234567" → "0 532 123 45 67" */
export function formatPhone(value: string | null | undefined): string {
    return formatPhoneDisplay(value);
}

/** "1990-04-12" → "12 Nisan 1990" */
export function formatDate(value: string | null | undefined): string {
    if (!value) return "";
    return new Date(`${value}T12:00:00Z`).toLocaleDateString("tr-TR", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
    });
}

/** Tam yıl olarak yaş */
export function ageOf(birthDate: string | null | undefined): number | null {
    if (!birthDate) return null;
    const [y, m, d] = birthDate.split("-").map(Number);
    const now = new Date();
    let age = now.getFullYear() - y;
    if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age -= 1;
    return age >= 0 ? age : null;
}

/** İşe başlamadan bu yana geçen süre: "2 yıl 3 ay", "5 ay", "Bu ay başladı" */
export function tenureOf(startDate: string | null | undefined): string | null {
    if (!startDate) return null;
    const [y, m] = startDate.split("-").map(Number);
    const now = new Date();
    const months = (now.getFullYear() - y) * 12 + (now.getMonth() + 1 - m);
    if (months < 0) return null;
    if (months === 0) return "Bu ay başladı";
    const years = Math.floor(months / 12);
    const rest = months % 12;
    return [years ? `${years} yıl` : "", rest ? `${rest} ay` : ""].filter(Boolean).join(" ");
}

/**
 * Kişinin kendi şifresi: accountId yoksa giriş yapılan Outlook hesabının,
 * varsa o ek hesabın. Her görüntüleme kayda geçer.
 */
export async function revealMyPassword(accountId?: number): Promise<string> {
    const path =
        accountId === undefined
            ? "/auth/me/reveal/outlook-password"
            : `/auth/me/accounts/${accountId}/reveal/password`;
    return (await apiFetch<{ value: string }>(path, { cache: "no-store" })).value;
}