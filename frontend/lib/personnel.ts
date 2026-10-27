import { apiFetch } from "@/lib/api";

/* ------------------------------------------------------------------ */
/* Sabit listeler                                                      */
/* ------------------------------------------------------------------ */

export type Gender = "FEMALE" | "MALE";
export type MaritalStatus = "SINGLE" | "MARRIED";
export type EmploymentStatus = "WORKING" | "LEFT";
export type BloodType =
    | "A_POS" | "A_NEG"
    | "B_POS" | "B_NEG"
    | "AB_POS" | "AB_NEG"
    | "O_POS" | "O_NEG";
export type DependentRelation = "SPOUSE" | "CHILD";

export const GENDER_LABELS: Record<Gender, string> = {
    FEMALE: "Kadın",
    MALE: "Erkek",
};

export const MARITAL_STATUS_LABELS: Record<MaritalStatus, string> = {
    SINGLE: "Bekar",
    MARRIED: "Evli",
};

export const EMPLOYMENT_STATUS_LABELS: Record<EmploymentStatus, string> = {
    WORKING: "Çalışıyor",
    LEFT: "Ayrıldı",
};

export const BLOOD_TYPE_LABELS: Record<BloodType, string> = {
    A_POS: "A Rh+", A_NEG: "A Rh−",
    B_POS: "B Rh+", B_NEG: "B Rh−",
    AB_POS: "AB Rh+", AB_NEG: "AB Rh−",
    O_POS: "0 Rh+", O_NEG: "0 Rh−",
};

export const DEPENDENT_RELATION_LABELS: Record<DependentRelation, string> = {
    SPOUSE: "Eş",
    CHILD: "Çocuk",
};

/* ------------------------------------------------------------------ */
/* Firma ve unvan                                                      */
/* ------------------------------------------------------------------ */

/** Grup şirketi (Excel'deki "Firma"). */
export type GroupCompany = { id: number; name: string };

/** Unvan TR + EN birlikte tutulur (Excel'deki "Unvan" ve "Title"). */
export type JobTitle = { id: number; nameTr: string; nameEn: string | null };

/* ------------------------------------------------------------------ */
/* Kişi kartı                                                          */
/* ------------------------------------------------------------------ */

/**
 * Herkesin görebildiği kısım.
 * Not: Outlook e-postası User.email, şirket cebi User.phone'da kalır.
 */
export type PersonnelProfile = {
    userId: number;

    // Genel
    birthDate: string | null; // "YYYY-MM-DD"
    gender: Gender | null;

    // Kurum
    company: GroupCompany | null;
    jobTitle: JobTitle | null;
    employmentStatus: EmploymentStatus;

    // İletişim — şirket
    companyGmail: string | null;
    extension: string | null; // dahili

    // Gmail şifresi asla bu nesnede gelmez; sadece var mı ve ne zaman güncellendi
    hasGmailPassword: boolean;
    gmailPasswordUpdatedAt: string | null;

    /**
     * Hassas bilgiler. Yetkisi olmayan kullanıcıya backend `null` döner
     * (alanlar hiç gönderilmez, sadece ekranda gizlenmez).
     */
    sensitive: PersonnelSensitive | null;

    /** Kart hiç doldurulmadıysa null */
    updatedAt: string | null;
};

export type PersonnelSensitive = {
    // Genel
    maidenName: string | null;
    maritalStatus: MaritalStatus | null;
    bloodType: BloodType | null;

    // İletişim — şahsi
    personalEmail: string | null;
    personalPhone: string | null;

    // İş bilgileri
    actualStartDate: string | null; // İşe başlama (gerçek)
    officialStartDate: string | null; // İşe başlama (resmi)
    leaveDate: string | null; // İşten ayrılış tarihi
    leaveReason: string | null;
    hasBes: boolean | null; // null = bilinmiyor (Excel'deki "?")
    hasIep: boolean | null;
    hasMesem: boolean | null;

    // Özlük — standart yanıtta sadece maskeli; açık hali reveal* ile
    tcNoMasked: string | null;
    ibanMasked: string | null;
    address: string | null;

    // Aile ve acil durum
    dependents: Dependent[];
    emergencyContacts: EmergencyContact[];
};

export type Dependent = {
    id: number;
    relation: DependentRelation;
    fullName: string | null;
    tcNoMasked: string | null;
    birthDate: string | null;
};

export type EmergencyContact = {
    id: number;
    fullName: string;
    relationship: string; // "Baba", "Eş", "Kardeş"…
    phone: string;
};

/* Düzenleme girdileri: kart bölüm bölüm kaydedilir, hepsi kısmi */

export type PersonnelProfileInput = Partial<{
    birthDate: string | null;
    gender: Gender | null;
    companyId: number | null;
    jobTitleId: number | null;
    employmentStatus: EmploymentStatus;
    companyGmail: string | null;
    extension: string | null;
    tcNo: string | null; // gönderilmezse dokunulmaz, "" / null = sil
    iban: string | null;
}> &
    Partial<
        Omit<
            PersonnelSensitive,
            "dependents" | "emergencyContacts" | "tcNoMasked" | "ibanMasked"
        >
    >;

export type DependentInput = {
    relation: DependentRelation;
    fullName?: string | null;
    tcNo?: string | null;
    birthDate?: string | null;
};

export type SensitiveField = "GMAIL_PASSWORD" | "TC_NO" | "IBAN" | "DEPENDENT_TC_NO";
export type SensitiveAction = "VIEW" | "UPDATE" | "CLEAR";

export const SENSITIVE_FIELD_LABELS: Record<SensitiveField, string> = {
    GMAIL_PASSWORD: "Gmail şifresi",
    TC_NO: "TC kimlik no",
    IBAN: "IBAN",
    DEPENDENT_TC_NO: "Eş/çocuk TC",
};

export const SENSITIVE_ACTION_LABELS: Record<SensitiveAction, string> = {
    VIEW: "görüntüledi",
    UPDATE: "güncelledi",
    CLEAR: "sildi",
};

export type SensitiveLog = {
    id: number;
    field: SensitiveField;
    action: SensitiveAction;
    dependentId: number | null;
    actor: { id: number; fullName: string };
    createdAt: string;
};
export type EmergencyContactInput = Omit<EmergencyContact, "id">;

/* ------------------------------------------------------------------ */
/* API — backend'de /personnel altında                                 */
/* ------------------------------------------------------------------ */

const base = (userId: number) => `/personnel/${userId}`;

export async function fetchProfile(userId: number): Promise<PersonnelProfile> {
    const r = await apiFetch<{ profile: PersonnelProfile }>(
        `${base(userId)}/profile`,
    );
    return r.profile;
}

export async function updateProfile(
    userId: number,
    input: PersonnelProfileInput,
): Promise<PersonnelProfile> {
    const r = await apiFetch<{ profile: PersonnelProfile }>(
        `${base(userId)}/profile`,
        { method: "PATCH", body: JSON.stringify(input) },
    );
    return r.profile;
}

/* "Göster": açık değer ayrı istekle gelir, her çağrı backend'de kayda geçer */

export type RevealTarget =
    | { field: "TC_NO" | "IBAN" | "GMAIL_PASSWORD" }
    | { field: "DEPENDENT_TC_NO"; dependentId: number };

const REVEAL_PATH = {
    TC_NO: "tc-no",
    IBAN: "iban",
    GMAIL_PASSWORD: "gmail-password",
} as const;

export async function revealSensitive(
    userId: number,
    target: RevealTarget,
): Promise<string> {
    const path =
        target.field === "DEPENDENT_TC_NO"
            ? `${base(userId)}/dependents/${target.dependentId}/reveal/tc-no`
            : `${base(userId)}/reveal/${REVEAL_PATH[target.field]}`;
    const r = await apiFetch<{ value: string }>(path);
    return r.value;
}

export async function fetchSensitiveLogs(
    userId: number,
): Promise<SensitiveLog[]> {
    const r = await apiFetch<{ logs: SensitiveLog[] }>(
        `${base(userId)}/sensitive-logs`,
    );
    return r.logs;
}

export async function setGmailPassword(
    userId: number,
    password: string | null, // null = sil
): Promise<void> {
    await apiFetch(`${base(userId)}/gmail-password`, {
        method: "PUT",
        body: JSON.stringify({ password }),
    });
}

/* Aile */

export async function addDependent(
    userId: number,
    input: DependentInput,
): Promise<Dependent> {
    const r = await apiFetch<{ dependent: Dependent }>(
        `${base(userId)}/dependents`,
        { method: "POST", body: JSON.stringify(input) },
    );
    return r.dependent;
}

export async function updateDependent(
    userId: number,
    dependentId: number,
    input: Partial<DependentInput>,
): Promise<Dependent> {
    const r = await apiFetch<{ dependent: Dependent }>(
        `${base(userId)}/dependents/${dependentId}`,
        { method: "PATCH", body: JSON.stringify(input) },
    );
    return r.dependent;
}

export async function deleteDependent(
    userId: number,
    dependentId: number,
): Promise<void> {
    await apiFetch(`${base(userId)}/dependents/${dependentId}`, {
        method: "DELETE",
    });
}

/* Acil durum */

export async function addEmergencyContact(
    userId: number,
    input: EmergencyContactInput,
): Promise<EmergencyContact> {
    const r = await apiFetch<{ contact: EmergencyContact }>(
        `${base(userId)}/emergency-contacts`,
        { method: "POST", body: JSON.stringify(input) },
    );
    return r.contact;
}

export async function updateEmergencyContact(
    userId: number,
    contactId: number,
    input: Partial<EmergencyContactInput>,
): Promise<EmergencyContact> {
    const r = await apiFetch<{ contact: EmergencyContact }>(
        `${base(userId)}/emergency-contacts/${contactId}`,
        { method: "PATCH", body: JSON.stringify(input) },
    );
    return r.contact;
}

export async function deleteEmergencyContact(
    userId: number,
    contactId: number,
): Promise<void> {
    await apiFetch(`${base(userId)}/emergency-contacts/${contactId}`, {
        method: "DELETE",
    });
}

/* Firma / unvan listeleri */

export async function fetchGroupCompanies(): Promise<GroupCompany[]> {
    const r = await apiFetch<{ companies: GroupCompany[] }>(
        "/personnel/group-companies",
    );
    return r.companies;
}

export async function createGroupCompany(name: string): Promise<GroupCompany> {
    const r = await apiFetch<{ company: GroupCompany }>(
        "/personnel/group-companies",
        { method: "POST", body: JSON.stringify({ name }) },
    );
    return r.company;
}

export async function fetchJobTitles(): Promise<JobTitle[]> {
    const r = await apiFetch<{ jobTitles: JobTitle[] }>("/personnel/job-titles");
    return r.jobTitles;
}

export async function createJobTitle(
    nameTr: string,
    nameEn: string | null,
): Promise<JobTitle> {
    const r = await apiFetch<{ jobTitle: JobTitle }>("/personnel/job-titles", {
        method: "POST",
        body: JSON.stringify({ nameTr, nameEn }),
    });
    return r.jobTitle;
}

/* ------------------------------------------------------------------ */
/* Yardımcılar                                                         */
/* ------------------------------------------------------------------ */

/** "a** b**" — Excel'deki "Ad Soyad (Kod)" sütunu, saklanmaz, üretilir. */
export function maskedName(person: { firstName: string; lastName: string }) {
    const mask = (s: string) =>
        s
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map((w) => w[0] + "**")
            .join(" ");
    return `${mask(person.firstName)} ${mask(person.lastName)}`;
}