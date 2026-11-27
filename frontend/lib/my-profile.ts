import { apiFetch } from "@/lib/api";

/** Profilim: giriş yapan kişinin kendi bilgileri (backend: GET /auth/me/profile) */
export type EmergencyContact = {
    id: number;
    fullName: string;
    relationship: string;
    phone: string;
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
    maidenName: string | null;
    /** "YYYY-AA-GG" */
    birthDate: string | null;
    maritalStatus: "SINGLE" | "MARRIED" | null;
    bloodType: BloodType | null;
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
    personalEmail: string | null;
    personalPhone: string | null;
    emergencyContacts: EmergencyContact[];
    /** Kokpit şifresinin son değiştirildiği an (ISO) */
    passwordChangedAt: string | null;
};

export type BloodType =
    | "A_POS"
    | "A_NEG"
    | "B_POS"
    | "B_NEG"
    | "AB_POS"
    | "AB_NEG"
    | "O_POS"
    | "O_NEG";

/** Kişinin kendisinin değiştirebildiği alanlar */
export type MyProfileInput = Partial<{
    maidenName: string | null;
    birthDate: string | null;
    maritalStatus: MyProfile["maritalStatus"];
    bloodType: BloodType | null;
    personalEmail: string | null;
    personalPhone: string | null;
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
export const BLOOD_TYPE_LABELS: Record<BloodType, string> = {
    A_POS: "A Rh+",
    A_NEG: "A Rh−",
    B_POS: "B Rh+",
    B_NEG: "B Rh−",
    AB_POS: "AB Rh+",
    AB_NEG: "AB Rh−",
    O_POS: "0 Rh+",
    O_NEG: "0 Rh−",
};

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

export async function updateEmergencyContact(
    id: number,
    input: EmergencyContactInput,
): Promise<MyProfile> {
    const result = await apiFetch<ProfileResponse>(`/auth/me/emergency-contacts/${id}`, {
        method: "PATCH",
        body: JSON.stringify(input),
    });
    return result.profile;
}

export async function removeEmergencyContact(id: number): Promise<MyProfile> {
    const result = await apiFetch<ProfileResponse>(`/auth/me/emergency-contacts/${id}`, {
        method: "DELETE",
    });
    return result.profile;
}

/** "05321234567" → "0532 123 45 67" */
export function formatPhone(value: string | null | undefined): string {
    if (!value) return "";
    const d = value.replace(/\D/g, "");
    if (d.length === 11) return `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9)}`;
    return value;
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