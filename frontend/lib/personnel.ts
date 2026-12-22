import { API_URL, ApiError, apiFetch } from "@/lib/api";
import { clearSession, getAccessToken } from "@/lib/auth-storage";
import { PDKS_SCHEDULED_BREAKS } from "@/lib/pdks-lunch";
import { formatPhone as formatPhoneDisplay } from "@/lib/phone";

/* ------------------------------------------------------------------ */
/* Sabit listeler                                                      */
/* ------------------------------------------------------------------ */

export type Gender = "FEMALE" | "MALE";
export type MaritalStatus = "SINGLE" | "MARRIED";
export type EmploymentStatus = "WORKING" | "LEFT";
/** Çalışma şekli (İş bilgileri) */
export type WorkType = "FULL_TIME" | "PART_TIME" | "CONSULTANT";
/** Çalışma modeli (İş bilgileri): kişinin nerede çalıştığı */
export type WorkLocation = "OFFICE" | "REMOTE" | "HYBRID" | "FIELD";
export type DependentRelation = "SPOUSE" | "CHILD" | "MOTHER" | "FATHER";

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

/** Açılır listede ve Kişiler filtresinde bu sırayla görünür */
export const WORK_TYPE_LABELS: Record<WorkType, string> = {
    FULL_TIME: "Tam zamanlı",
    PART_TIME: "Yarı zamanlı",
    CONSULTANT: "Danışman",
};

/** Açılır listede bu sırayla görünür */
export const WORK_LOCATION_LABELS: Record<WorkLocation, string> = {
    OFFICE: "Ofis",
    REMOTE: "Home office",
    HYBRID: "Hibrit",
    FIELD: "Saha",
};

/** Bir kişiye en fazla bu kadar şahsi e-posta eklenebilir (backend ile aynı) */
export const PERSONAL_EMAIL_MAX = 5;

export const DEPENDENT_RELATION_LABELS: Record<DependentRelation, string> = {
    SPOUSE: "Eş",
    CHILD: "Çocuk",
    MOTHER: "Anne",
    FATHER: "Baba",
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
/** Ek e-posta hesabı türü: "Diğer (Gmail)" ya da ek Outlook hesabı */
export type AccountKind = "GMAIL" | "OUTLOOK";

export type PersonnelGmailAccount = {
    id: number;
    kind: AccountKind;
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
    /** Çalışma şekli; İş bilgileri'nde düzenlenir, hassas değildir */
    workType: WorkType | null;
    /** Çalışma modeli; İş bilgileri'nde düzenlenir, hassas değildir */
    workLocation: WorkLocation | null;
    /** Mesai / vardiya bilgisi; İş bilgileri'nde yönetici girer */
    shift: PersonnelShift;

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

/**
 * Mesai / vardiya bilgisi. Saatler İstanbul saatiyle "SS:DD".
 * ÇSYS, başlangıç saatinden önceki QR girişlerini çalışmaya saymaz.
 */
export type PersonnelShift = {
    name: string | null;
    startTime: string | null;
    endTime: string | null;
    /** Elle girilen günlük net süre (dk); null ise saatlerden hesaplanır */
    dailyMinutes: number | null;
};

/** ÇSYS'deki planlı molalar (dk aralıkları) düşülerek günlük net süre */
export function shiftNetMinutes(startTime: string, endTime: string): number | null {
    const toMin = (v: string) => {
        const m = /^(\d{2}):(\d{2})$/.exec(v);
        return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
    };
    const from = toMin(startTime);
    const to = toMin(endTime);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return null;
    const breaks = PDKS_SCHEDULED_BREAKS.reduce(
        (total, [s, e]) => total + Math.max(0, Math.min(to, e) - Math.max(from, s)),
        0,
    );
    return to - from - breaks;
}

/** 510 → "8 sa 30 dk" */
export function formatShiftMinutes(minutes: number | null | undefined): string | null {
    if (minutes == null) return null;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return [h ? `${h} sa` : "", m ? `${m} dk` : ""].filter(Boolean).join(" ") || "0 dk";
}

/** Boşluksuz plaka: 2 rakam + 1–3 harf + 2–4 rakam (sunucudaki normalize-plate ile aynı kural) */
export const PLATE_RE = /^\d{2}[A-Z]{1,3}\d{2,4}$/;

export type PersonnelSensitive = {
    // Genel
    maritalStatus: MaritalStatus | null;

    // İletişim — şahsi
    personalEmails: string[]; // birden fazla olabilir
    personalPhone: string | null;
    /** Şahsi araç: günlük kayıtta "Şahsi araç" seçilince plaka buradan önerilir */
    personalVehiclePlate: string | null;
    personalVehicleModel: string | null;

    // İş bilgileri
    officialStartDate: string | null; // İşe başlama (resmi)
    leaveDate: string | null; // İşten ayrılış tarihi
    leaveReason: string | null;
    hasBes: boolean | null; // null = bilinmiyor (Excel'deki "?")
    hasIep: boolean | null;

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
    /** Eski alan: ekranda artık gösterilmiyor */
    tcNoMasked: string | null;
    phone: string | null;
    birthDate: string | null;
    /** Düzenleme süresinin bittiği an (ISO): eklenmeden 7 gün sonra */
    editableUntil: string;
    /** Bu kişi kaydı şu an düzenleyip silebilir mi (kural backend'de) */
    canEdit: boolean;
};

export type EmergencyContact = {
    id: number;
    fullName: string;
    relationship: string; // "Baba", "Eş", "Kardeş"…
    phone: string;
    /** Kişi kartından (İK) mı, kişinin kendi Profilim'inden mi eklendi */
    source: "PERSON_CARD" | "MY_PROFILE";
    /** Düzenleme süresinin bittiği an (ISO): eklenmeden 7 gün sonra */
    editableUntil: string;
    /** Bu kişi kaydı kişi kartından şu an düzenleyip silebilir mi (kural backend'de) */
    canEdit: boolean;
};

/** Düzenleme süresinden kalan gün (bugün dahil, yukarı yuvarlanır); süre dolduysa 0 */
export function editDaysLeft(editableUntil: string, now: Date = new Date()): number {
    const ms = new Date(editableUntil).getTime() - now.getTime();
    return ms > 0 ? Math.ceil(ms / (24 * 60 * 60 * 1000)) : 0;
}

/* Düzenleme girdileri: kart bölüm bölüm kaydedilir, hepsi kısmi */

export type PersonnelProfileInput = Partial<{
    birthDate: string | null;
    gender: Gender | null;
    companyId: number | null;
    jobTitleId: number | null;
    employmentStatus: EmploymentStatus;
    workType: WorkType | null;
    shiftName: string | null;
    shiftStartTime: string | null;
    shiftEndTime: string | null;
    shiftDailyMinutes: number | null;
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
    phone?: string | null;
    birthDate?: string | null;
};

export type SensitiveField =
    | "GMAIL_PASSWORD"
    | "OUTLOOK_PASSWORD"
    | "TC_NO"
    | "IBAN"
    | "DEPENDENT_TC_NO"
    | "DOCUMENT";
export type SensitiveAction = "VIEW" | "UPDATE" | "CLEAR" | "EXPORT";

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
    EXPORT: "dosyaya aktardı (banka maaş listesi)",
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
export type EmergencyContactInput = Pick<EmergencyContact, "fullName" | "relationship" | "phone">;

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

/**
 * Çalışma modeli: ekip yöneticisi Ekibim ekranından belirler (Admin herkesi).
 * Kişi kartı formunda düzenlenmez.
 */
export async function updateWorkLocation(
    userId: number,
    workLocation: WorkLocation | null,
): Promise<WorkLocation | null> {
    const r = await apiFetch<{ userId: number; workLocation: WorkLocation | null }>(
        `${base(userId)}/work-location`,
        { method: "PATCH", body: JSON.stringify({ workLocation }) },
    );
    return r.workLocation;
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
    /** Verilmezse Gmail */
    kind?: AccountKind;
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


/** Eklendikten sonra 7 gün; gönderilmeyen alana dokunulmaz */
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

export async function deleteDependent(userId: number, dependentId: number): Promise<void> {
    await apiFetch(`${base(userId)}/dependents/${dependentId}`, { method: "DELETE" });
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


/** Yalnızca kişi kartından eklenen kayıt, eklendikten sonra 7 gün */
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

export async function deleteEmergencyContact(userId: number, contactId: number): Promise<void> {
    await apiFetch(`${base(userId)}/emergency-contacts/${contactId}`, { method: "DELETE" });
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

/**
 * Yanlış yazılmış unvanı düzeltir (yeni unvan oluşturmaz). Unvanı kullanan
 * herkesin kişi kartına ve imzasına yansır. İngilizcesi boş bırakılabilir.
 */
export async function renameJobTitle(
    id: number,
    nameTr: string,
    nameEn: string | null,
): Promise<JobTitle & { userCount?: number }> {
    const r = await apiFetch<{ jobTitle: JobTitle & { userCount?: number } }>(
        `/personnel/job-titles/${id}`,
        { method: "PATCH", body: JSON.stringify({ nameTr, nameEn }) },
    );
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
/* ------------------------- Zimmet (demirbaş) ------------------------- *//* ------------------------- Zimmet (demirbaş) ------------------------- */
/* Backend: /personnel/assets/... (asset.routes.ts). Tarihler "YYYY-MM-DD". */

export type AssetStatus = "ASSIGNED" | "IN_STOCK" | "FAULTY" | "IN_SERVICE" | "DISPOSED";

export const ASSET_STATUS_LABELS: Record<AssetStatus, string> = {
    ASSIGNED: "Zimmette",
    IN_STOCK: "Depoda",
    FAULTY: "Arızalı",
    IN_SERVICE: "Serviste",
    DISPOSED: "İmha edildi",
};

export type AssetEventType =
    | "CREATED"
    | "ASSIGNED"
    | "RETURNED"
    | "SENT_TO_SERVICE"
    | "RETURNED_FROM_SERVICE"
    | "DISPOSED";

export const ASSET_EVENT_LABELS: Record<AssetEventType, string> = {
    CREATED: "Envantere eklendi",
    ASSIGNED: "Zimmetlendi",
    RETURNED: "İade alındı",
    SENT_TO_SERVICE: "Servise gönderildi",
    RETURNED_FROM_SERVICE: "Servisten döndü",
    DISPOSED: "İmha edildi",
};

export type AssetCategoryItem = { id: number; name: string };
export type AssetPerson = { id: number; fullName: string };
/** Değişimde diğer cihaz */
export type AssetRef = { id: number; label: string };
/** Telefon operatörü (Turkcell, Vodafone...) */
export type PhoneOperator = { id: number; name: string };

/** Liste satırı: cihaz ve şu an nerede olduğu */
export type AssetListItem = {
    id: number;
    category: AssetCategoryItem;
    brand: string;
    model: string;
    serialNumber: string | null;
    specifications: string | null;
    status: AssetStatus;
    /** Telefon hattı (telefon kategorisinde dolu). Numara 5XXXXXXXXX biçiminde. */
    phoneNumber: string | null;
    operator: PhoneOperator | null;
    /** "Diğer" seçilince elle yazılan operatör */
    operatorOther: string | null;
    /** Zimmette ise kimde ve hangi tarihten beri */
    holder: AssetPerson | null;
    assignedAt: string | null;
    /** Zimmette değilse son kullanan ve iade tarihi */
    lastHolder: AssetPerson | null;
    returnedAt: string | null;
    faultNote: string | null;
    service: {
        vendor: string | null;
        sentAt: string | null;
        expectedAt: string | null;
        ticketNo: string | null;
    } | null;
    /** Zimmette ise geçerli zimmet: tutanak ve değişim bilgisi */
    currentAssignment: {
        eventId: number;
        reportFileName: string | null;
        replacedAsset: AssetRef | null;
    } | null;
    /** İmha edildiyse: tarih, sebep ve imha tutanağı */
    disposal: {
        eventId: number;
        date: string;
        reason: string | null;
        reportFileName: string | null;
    } | null;
    createdAt: string;
    updatedAt: string;
};

export type AssetEvent = {
    id: number;
    type: AssetEventType;
    date: string;
    statusAfter: AssetStatus;
    person: AssetPerson | null;
    relatedAsset: AssetRef | null;
    serviceVendor: string | null;
    note: string | null;
    reportFileName: string | null;
    actor: AssetPerson | null;
    createdAt: string;
};

export type AssetDetail = AssetListItem & { events: AssetEvent[] };

/** Kişi kartı: bir cihazın bu kişiye verilişi ve (varsa) iadesi */
export type PersonAssetPeriod = {
    asset: {
        id: number;
        brand: string;
        model: string;
        serialNumber: string | null;
        category: AssetCategoryItem;
        status: AssetStatus;
    };
    isCurrent: boolean;
    assignment: {
        eventId: number;
        /** Teslim tarihi bilinmiyorsa boş */
        date: string | null;
        note: string | null;
        reportFileName: string | null;
        replacedAsset: AssetRef | null;
    };
    return: {
        eventId: number;
        date: string;
        faulty: boolean;
        note: string | null;
        reportFileName: string | null;
        replacementAsset: AssetRef | null;
    } | null;
};

/* İstekler */

export type CreateAssetInput = {
    categoryId: number;
    brand: string;
    model: string;
    serialNumber?: string | null;
    specifications?: string | null;
    /** Doluysa doğrudan zimmetlenir, boşsa depoya girer */
    userId?: number | null;
    assignedAt?: string | null;
    note?: string | null;
    /** Arızalı iade edilen bir cihazın yerine veriliyorsa */
    replacesAssetId?: number | null;
    /** Telefon kategorisinde zorunlu: numara ve operatör (listeden ya da "Diğer") */
    phoneNumber?: string | null;
    operatorId?: number | null;
    operatorOther?: string | null;
};

export type UpdateAssetInput = Partial<{
    categoryId: number;
    brand: string;
    model: string;
    serialNumber: string | null;
    specifications: string | null;
    /** Sadece zimmetteki cihazda */
    assignedAt: string;
    phoneNumber: string | null;
    operatorId: number | null;
    operatorOther: string | null;
}>;

export type AssignAssetInput = {
    userId: number;
    date: string;
    note?: string | null;
    replacesAssetId?: number | null;
};

export type ReturnAssetInput = { date: string; faulty: boolean; note?: string | null };

export type SendToServiceInput = {
    date: string;
    vendor: string;
    expectedAt?: string | null;
    ticketNo?: string | null;
    note?: string | null;
};

export type ReturnFromServiceInput = { date: string; fixed: boolean; note?: string | null };

export type DisposeAssetInput = { date: string; reason: string };

/* API */

const assetsBase = "/personnel/assets";

export async function fetchAssets(): Promise<AssetListItem[]> {
    const r = await apiFetch<{ assets: AssetListItem[] }>(assetsBase, { cache: "no-store" });
    return r.assets;
}

export async function fetchAsset(assetId: number): Promise<AssetDetail> {
    const r = await apiFetch<{ asset: AssetDetail }>(`${assetsBase}/${assetId}`, { cache: "no-store" });
    return r.asset;
}

export async function fetchPersonAssets(userId: number): Promise<PersonAssetPeriod[]> {
    const r = await apiFetch<{ periods: PersonAssetPeriod[] }>(`${assetsBase}/people/${userId}`, {
        cache: "no-store",
    });
    return r.periods;
}

export async function fetchAssetCategories(): Promise<AssetCategoryItem[]> {
    const r = await apiFetch<{ categories: AssetCategoryItem[] }>(`${assetsBase}/categories`);
    return r.categories;
}

export async function fetchPhoneOperators(): Promise<PhoneOperator[]> {
    const r = await apiFetch<{ operators: PhoneOperator[] }>(`${assetsBase}/phone-operators`);
    return r.operators;
}

/* Telefon hattı yardımcıları */

/**
 * Kategoriye göre hat türü (backend ile aynı kural):
 * - DESK: "Masa telefonu" (ya da adında "dahili" geçen) → sadece dahili numara
 * - MOBILE: adında "telefon" geçen diğerleri → cep numarası ve operatör
 * - null: telefon değil
 */
export type PhoneLineKind = "MOBILE" | "DESK" | null;

export function phoneLineKind(name: string | null | undefined): PhoneLineKind {
    const n = (name ?? "").toLocaleLowerCase("tr");
    if (n.includes("dahili") || (n.includes("masa") && n.includes("telefon"))) return "DESK";
    if (n.includes("telefon")) return "MOBILE";
    return null;
}

/** Listede gösterilecek hat: "Dahili 1234" ya da "0 532 123 45 67 · Turkcell" */
export function phoneLineLabel(a: Pick<AssetListItem, "category" | "phoneNumber" | "operator" | "operatorOther">): string | null {
    if (!a.phoneNumber) return null;
    if (phoneLineKind(a.category.name) === "DESK") return `Dahili ${a.phoneNumber}`;
    const op = operatorLabel(a);
    return op ? `${formatPhone(a.phoneNumber)} · ${op}` : formatPhone(a.phoneNumber);
}

/** "0 532 123 45 67", "+90 532..." → "5321234567"; geçersizse null */
export function normalizePhone(value: string): string | null {
    let digits = value.replace(/\D/g, "");
    if (digits.length === 12 && digits.startsWith("90")) digits = digits.slice(2);
    if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
    return /^5\d{9}$/.test(digits) ? digits : null;
}

/** "5321234567" → "0 532 123 45 67" */
export function formatPhone(digits: string): string {
    return formatPhoneDisplay(digits);
}

/** Listeden seçilen operatör ya da "Diğer" ile yazılan ad */
export function operatorLabel(a: Pick<AssetListItem, "operator" | "operatorOther">): string | null {
    return a.operator?.name ?? a.operatorOther ?? null;
}

export async function createAssetCategory(name: string): Promise<AssetCategoryItem> {
    const r = await apiFetch<{ category: AssetCategoryItem }>(`${assetsBase}/categories`, {
        method: "POST",
        body: JSON.stringify({ name }),
    });
    return r.category;
}

export async function createAsset(input: CreateAssetInput): Promise<AssetDetail> {
    const r = await apiFetch<{ asset: AssetDetail }>(assetsBase, {
        method: "POST",
        body: JSON.stringify(input),
    });
    return r.asset;
}

export async function updateAsset(assetId: number, input: UpdateAssetInput): Promise<AssetDetail> {
    const r = await apiFetch<{ asset: AssetDetail }>(`${assetsBase}/${assetId}`, {
        method: "PATCH",
        body: JSON.stringify(input),
    });
    return r.asset;
}

async function assetAction<T>(assetId: number, action: string, input: T): Promise<AssetDetail> {
    const r = await apiFetch<{ asset: AssetDetail }>(`${assetsBase}/${assetId}/${action}`, {
        method: "POST",
        body: JSON.stringify(input),
    });
    return r.asset;
}

export const assignAsset = (assetId: number, input: AssignAssetInput) =>
    assetAction(assetId, "assign", input);
export const returnAsset = (assetId: number, input: ReturnAssetInput) =>
    assetAction(assetId, "return", input);
export const sendAssetToService = (assetId: number, input: SendToServiceInput) =>
    assetAction(assetId, "service", input);
export const returnAssetFromService = (assetId: number, input: ReturnFromServiceInput) =>
    assetAction(assetId, "service-return", input);
export const disposeAsset = (assetId: number, input: DisposeAssetInput) =>
    assetAction(assetId, "dispose", input);

/** Zimmet, iade ya da imha hareketine tutanak yükler (varsa değiştirir). */
export async function uploadAssetEventReport(
    assetId: number,
    eventId: number,
    file: File,
): Promise<AssetDetail> {
    const form = new FormData();
    form.append("file", file);
    const r = await apiFetch<{ asset: AssetDetail }>(
        `${assetsBase}/${assetId}/events/${eventId}/report`,
        { method: "POST", body: form },
    );
    return r.asset;
}

/** Tutanağı giriş bilgisiyle indirir (düz link Authorization başlığı taşıyamaz). */
/** Tutanak dosyasını giriş bilgisiyle indirir (düz link Authorization başlığı taşıyamaz). */
async function fetchReportBlob(path: string): Promise<Blob> {
    let response: Response;
    try {
        const token = getAccessToken();
        response = await fetch(`${API_URL}${path}`, {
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
        throw new ApiError(data?.message ?? "Tutanak açılamadı.", response.status, data?.code);
    }
    return response.blob();
}

export function fetchAssetEventReport(assetId: number, eventId: number): Promise<Blob> {
    return fetchReportBlob(`${assetsBase}/${assetId}/events/${eventId}/report`);
}

/* ---------------- Zimmetlerim: kişinin kendi zimmetleri ---------------- */

/** Oturumdaki kullanıcının zimmetleri (şu an üzerindekiler + geçmiş) */
export async function fetchMyAssets(): Promise<PersonAssetPeriod[]> {
    const r = await apiFetch<{ periods: PersonAssetPeriod[] }>(`${assetsBase}/me`, { cache: "no-store" });
    return r.periods;
}

/** Kendi zimmet tutanağı; backend olayın bu kişiye ait olduğunu kontrol eder */
export function fetchMyAssetEventReport(assetId: number, eventId: number): Promise<Blob> {
    return fetchReportBlob(`${assetsBase}/me/${assetId}/events/${eventId}/report`);
}
