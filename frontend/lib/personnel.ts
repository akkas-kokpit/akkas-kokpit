import { API_URL, ApiError, apiFetch } from "@/lib/api";
import { clearSession, getAccessToken } from "@/lib/auth-storage";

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

export type PersonnelDocumentType =
    | "ID_CARD"
    | "RESIDENCE"
    | "CRIMINAL_RECORD"
    | "DIPLOMA"
    | "HEALTH_REPORT"
    | "DRIVING_LICENSE"
    | "SGK_ENTRY"
    | "CONTRACT"
    | "CV"
    | "CERTIFICATE"
    | "PHOTO"
    | "OTHER";

/** Açılır listedeki sıra da budur ("Diğer" en sonda). */
export const DOCUMENT_TYPE_LABELS: Record<PersonnelDocumentType, string> = {
    ID_CARD: "Kimlik fotokopisi",
    RESIDENCE: "İkametgah belgesi",
    CRIMINAL_RECORD: "Adli sicil kaydı",
    DIPLOMA: "Diploma",
    HEALTH_REPORT: "Sağlık raporu",
    DRIVING_LICENSE: "Ehliyet",
    SGK_ENTRY: "SGK işe giriş bildirgesi",
    CONTRACT: "İş sözleşmesi",
    CV: "Özgeçmiş",
    CERTIFICATE: "Sertifika",
    PHOTO: "Vesikalık fotoğraf",
    OTHER: "Diğer",
};

/** Backend'in kabul ettiği türler; dosya seçicide de bu liste kullanılır. */
export const DOCUMENT_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,.heic,.doc,.docx";
export const DOCUMENT_MAX_SIZE = 10 * 1024 * 1024;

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
export type PersonnelGmailAccount = {
    id: number;
    email: string;
    hasPassword: boolean;
    passwordUpdatedAt: string | null;
};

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
    companyGmail: string | null; // Geçiş dönemi için eski alan
    gmailAccounts: PersonnelGmailAccount[];
    extension: string | null; // dahili

    // Gmail şifresi asla bu nesnede gelmez; sadece var mı ve ne zaman güncellendi
    hasGmailPassword: boolean;
    gmailPasswordUpdatedAt: string | null;

    hasOutlookPassword: boolean;
    outlookPasswordUpdatedAt: string | null;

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

    // Özlük evrakları (dosyanın kendisi openDocument ile, kayda geçerek açılır)
    documents: PersonnelDocument[];
};

export type PersonnelDocument = {
    id: number;
    type: PersonnelDocumentType;
    title: string | null; // "Diğer"de evrakın adı, diğerlerinde isteğe bağlı açıklama
    fileName: string;
    mimeType: string;
    size: number; // bayt
    validUntil: string | null; // "YYYY-MM-DD"
    uploadedBy: { id: number; fullName: string };
    createdAt: string;
};

export type DocumentUploadInput = {
    file: File;
    type: PersonnelDocumentType;
    title?: string | null;
    validUntil?: string | null;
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
            | "dependents"
            | "emergencyContacts"
            | "documents"
            | "tcNoMasked"
            | "ibanMasked"
        >
    >;

export type DependentInput = {
    relation: DependentRelation;
    fullName?: string | null;
    tcNo?: string | null;
    birthDate?: string | null;
};

export type SensitiveField =
    | "GMAIL_PASSWORD"
    | "OUTLOOK_PASSWORD"
    | "TC_NO"
    | "IBAN"
    | "DEPENDENT_TC_NO"
    | "DOCUMENT";
export type SensitiveAction = "VIEW" | "UPDATE" | "CLEAR";

export const SENSITIVE_FIELD_LABELS: Record<SensitiveField, string> = {
    GMAIL_PASSWORD: "Gmail şifresi",
    OUTLOOK_PASSWORD: "Outlook şifresi",
    TC_NO: "TC kimlik no",
    IBAN: "IBAN",
    DEPENDENT_TC_NO: "Eş/çocuk TC",
    DOCUMENT: "Evrak",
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
    documentId: number | null;
    gmailAccountId: number | null;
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
    | { field: "TC_NO" | "IBAN" | "GMAIL_PASSWORD" | "OUTLOOK_PASSWORD" }
    | { field: "DEPENDENT_TC_NO"; dependentId: number };

const REVEAL_PATH = {
    TC_NO: "tc-no",
    IBAN: "iban",
    GMAIL_PASSWORD: "gmail-password",
    OUTLOOK_PASSWORD: "outlook-password",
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

/* Çoklu Gmail hesapları: listesi fetchProfile().gmailAccounts içinde gelir. */
export type CreateGmailAccountInput = {
    email: string;
    password?: string | null;
};

export type UpdateGmailAccountInput = {
    email?: string;
    password?: string | null; // undefined: değiştirme, null: temizle
};

export async function addGmailAccount(
    userId: number,
    input: CreateGmailAccountInput,
): Promise<PersonnelGmailAccount> {
    const r = await apiFetch<{ account: PersonnelGmailAccount }>(
        `${base(userId)}/gmail-accounts`,
        { method: "POST", body: JSON.stringify(input) },
    );
    return r.account;
}

export async function updateGmailAccount(
    userId: number,
    accountId: number,
    input: UpdateGmailAccountInput,
): Promise<PersonnelGmailAccount> {
    const r = await apiFetch<{ account: PersonnelGmailAccount }>(
        `${base(userId)}/gmail-accounts/${accountId}`,
        { method: "PATCH", body: JSON.stringify(input) },
    );
    return r.account;
}

export async function deleteGmailAccount(userId: number, accountId: number): Promise<void> {
    await apiFetch(`${base(userId)}/gmail-accounts/${accountId}`, { method: "DELETE" });
}

export async function revealGmailAccountPassword(
    userId: number,
    accountId: number,
): Promise<string> {
    const r = await apiFetch<{ value: string }>(
        `${base(userId)}/gmail-accounts/${accountId}/reveal/password`,
        { cache: "no-store" },
    );
    return r.value;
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

export async function setOutlookPassword(
    userId: number,
    password: string | null,
): Promise<void> {
    await apiFetch(`${base(userId)}/outlook-password`, {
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

/* Evraklar */

export async function uploadDocument(
    userId: number,
    input: DocumentUploadInput,
): Promise<PersonnelDocument> {
    // Metin alanları dosyadan önce eklenir; backend bunları dosyayla birlikte okur.
    const form = new FormData();
    form.append("type", input.type);
    if (input.title) form.append("title", input.title);
    if (input.validUntil) form.append("validUntil", input.validUntil);
    form.append("file", input.file);

    const r = await apiFetch<{ document: PersonnelDocument }>(
        `${base(userId)}/documents`,
        { method: "POST", body: form },
    );
    return r.document;
}

export async function deleteDocument(
    userId: number,
    documentId: number,
): Promise<void> {
    await apiFetch(`${base(userId)}/documents/${documentId}`, {
        method: "DELETE",
    });
}

/**
 * Evrak dosyasını giriş bilgisiyle indirir (her açılış backend'de kayda geçer).
 * Düz link kullanılamaz: giriş, Authorization başlığıyla yapılıyor.
 */
export async function fetchDocumentBlob(
    userId: number,
    documentId: number,
): Promise<Blob> {
    let response: Response;
    try {
        const token = getAccessToken();
        response = await fetch(
            `${API_URL}${base(userId)}/documents/${documentId}/file`,
            { headers: token ? { Authorization: `Bearer ${token}` } : {} },
        );
    } catch {
        throw new ApiError(
            "Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.",
            0,
            "NETWORK_ERROR",
        );
    }

    if (response.status === 401) {
        clearSession();
        window.location.replace("/login");
    }

    if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new ApiError(
            data?.message ?? "Evrak açılamadı.",
            response.status,
            data?.code,
        );
    }

    return response.blob();
}

/** PDF ve görseller yeni sekmede açılır, diğerleri (Word) indirilir. */
export function canPreviewDocument(mimeType: string): boolean {
    return mimeType === "application/pdf" || mimeType.startsWith("image/");
}

/** 1.2 MB, 340 KB gibi */
export function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toLocaleString("tr-TR", {
        maximumFractionDigits: 1,
    })} MB`;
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
/* ------------------------- Zimmet Bilgileri ------------------------- */

/* Zimmet kategorileri (backend: AssetCategory). Açılır listedeki sıra da budur. */
export type AssetCategory =
    | "DESKTOP"
    | "NOTEBOOK"
    | "TABLET"
    | "MONITOR"
    | "PROJECTOR"
    | "MOBILE_PHONE"
    | "DESK_PHONE"
    | "USB_DRIVE"
    | "HEADSET"
    | "OTHER";

export const ASSET_CATEGORY_LABELS: Record<AssetCategory, string> = {
    DESKTOP: "Masaüstü bilgisayar",
    NOTEBOOK: "Dizüstü bilgisayar",
    TABLET: "Tablet",
    MONITOR: "Monitör",
    PROJECTOR: "Projeksiyon",
    MOBILE_PHONE: "Cep telefonu",
    DESK_PHONE: "Masa telefonu",
    USB_DRIVE: "USB disk",
    HEADSET: "Kulaklık",
    OTHER: "Diğer",
};

export const ASSET_CATEGORIES = Object.keys(ASSET_CATEGORY_LABELS) as AssetCategory[];

/** Ekranda görünen kategori: "Diğer" ise yazılan açıklama (ör. "Yazıcı") */
export function assetCategoryLabel(asset: {
    category: AssetCategory;
    categoryOther?: string | null;
}): string {
    if (asset.category === "OTHER" && asset.categoryOther) return asset.categoryOther;
    return ASSET_CATEGORY_LABELS[asset.category];
}

export type PersonnelAsset = {
    id: number;
    userId: number;
    category: AssetCategory;
    /** Kategori "Diğer" ise ne olduğu */
    categoryOther: string | null;
    pcBrand: string;
    pcModel: string;
    specifications: string | null;
    receivedAt: string;
    returnedAt: string | null;
    isChanged: boolean;
    hasFault: boolean;
    changeReason: string | null;
    reportFileName: string | null;
    reportFilePath: string | null;
    createdAt: string;
    updatedAt: string;
};

export type PersonnelAssetInput = {
    /** Yeni zimmette zorunlu (backend kontrol eder); kişi kartındaki eski bölüm göndermiyor */
    category?: AssetCategory;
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

export async function fetchPersonnelAssets(userId: number): Promise<PersonnelAsset[]> {
    const result = await apiFetch<{ assets: PersonnelAsset[] }>(`${base(userId)}/assets`);
    return result.assets;
}

export async function addPersonnelAsset(
    userId: number,
    input: PersonnelAssetInput,
): Promise<PersonnelAsset> {
    const result = await apiFetch<{ asset: PersonnelAsset }>(`${base(userId)}/assets`, {
        method: "POST",
        body: JSON.stringify(input),
    });
    return result.asset;
}

export async function updatePersonnelAsset(
    userId: number,
    assetId: number,
    input: Partial<PersonnelAssetInput>,
): Promise<PersonnelAsset> {
    const result = await apiFetch<{ asset: PersonnelAsset }>(
        `${base(userId)}/assets/${assetId}`,
        { method: "PATCH", body: JSON.stringify(input) },
    );
    return result.asset;
}

export async function uploadPersonnelAssetReport(
    userId: number,
    assetId: number,
    file: File,
): Promise<PersonnelAsset> {
    const form = new FormData();
    form.append("file", file);
    const result = await apiFetch<{ asset: PersonnelAsset }>(
        `${base(userId)}/assets/${assetId}/report`,
        { method: "POST", body: form },
    );
    return result.asset;
}

export async function fetchPersonnelAssetReport(
    userId: number,
    assetId: number,
): Promise<Blob> {
    let response: Response;
    try {
        const token = getAccessToken();
        response = await fetch(`${API_URL}${base(userId)}/assets/${assetId}/report`, {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            cache: "no-store",
        });
    } catch {
        throw new ApiError(
            "Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.",
            0,
            "NETWORK_ERROR",
        );
    }

    if (response.status === 401) {
        clearSession();
        window.location.replace("/login");
    }
    if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new ApiError(
            data?.message ?? "Zimmet tutanağı açılamadı.",
            response.status,
            data?.code,
        );
    }
    return response.blob();
}

/* ------------------- Tüm personelin zimmetleri ------------------- */
/* Demirbaş Yönetimi → Zimmet ekranı: GET /personnel/assets          */

export type AssetPerson = {
    id: number;
    fullName: string;
};

/** listAllAssets yanıtı: dosya yolu (reportFilePath) backend'de ayıklanır. */
export type PersonnelAssetWithPerson = Omit<
    PersonnelAsset,
    "reportFilePath" | "createdAt" | "updatedAt"
> & {
    person: AssetPerson | null;
};

export async function fetchAllPersonnelAssets(): Promise<PersonnelAssetWithPerson[]> {
    const result = await apiFetch<{ assets: PersonnelAssetWithPerson[] }>(
        "/personnel/assets",
        { cache: "no-store" },
    );
    return result.assets;
}