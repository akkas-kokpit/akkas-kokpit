export type GenderValue = "FEMALE" | "MALE";
export type MaritalStatusValue = "SINGLE" | "MARRIED";
export type EmploymentStatusValue = "WORKING" | "LEFT";
/** Çalışma şekli: tam zamanlı / yarı zamanlı / danışman */
export type WorkTypeValue = "FULL_TIME" | "PART_TIME" | "CONSULTANT";
export type WorkLocationValue = "OFFICE" | "REMOTE" | "HYBRID" | "FIELD";
export type DependentRelationValue = "SPOUSE" | "CHILD" | "MOTHER" | "FATHER";

export const PERSONNEL_DOCUMENT_TYPES = [
    "ID_CARD",
    "RESIDENCE",
    "CRIMINAL_RECORD",
    "DIPLOMA",
    "HEALTH_REPORT",
    "DRIVING_LICENSE",
    "SGK_ENTRY",
    "CONTRACT",
    "CV",
    "CERTIFICATE",
    "PHOTO",
    "OTHER",
] as const;
export type PersonnelDocumentTypeValue =
    (typeof PERSONNEL_DOCUMENT_TYPES)[number];

/** Tarihler API'de "YYYY-MM-DD" metni olarak gider ve gelir. */
type DateString = string;

/* ----------------------------- Yanıtlar ----------------------------- */

export type GroupCompanyItem = { id: number; name: string };
export type JobTitleItem = { id: number; nameTr: string; nameEn: string | null };

/**
 * Hassas numaralar standart yanıtta sadece maskeli gider ("1********46").
 * Açık hali yalnızca /reveal uç noktalarından, yetki kontrolü ve kayıtla alınır.
 */
export type DependentItem = {
    id: number;
    relation: DependentRelationValue;
    fullName: string | null;
    tcNoMasked: string | null;
    phone: string | null;
    birthDate: DateString | null;
    /** Düzenleme süresinin bittiği an (ISO). Eklenmeden 7 gün sonra. */
    editableUntil: string;
    /** Yanıtı isteyen kişi bu kaydı şu an düzenleyip silebilir mi */
    canEdit: boolean;
};

/** Ek e-posta hesabının türü: Gmail ("Diğer (Gmail)") ya da ek Outlook hesabı */
export const ACCOUNT_KINDS = ["GMAIL", "OUTLOOK"] as const;
export type AccountKindValue = (typeof ACCOUNT_KINDS)[number];

/** Personelin ek e-posta hesapları (Gmail ve ek Outlook). Şifre açık olarak gönderilmez. */
export type PersonnelGmailAccountItem = {
    id: number;
    kind: AccountKindValue;
    email: string;
    hasPassword: boolean;
    passwordUpdatedAt: string | null;
};

export type EmergencyContactItem = {
    id: number;
    fullName: string;
    relationship: string;
    phone: string;
    /** Kaydın eklendiği yer: kişi kartı ya da kişinin kendi Profilim'i */
    source: EmergencyContactSourceValue;
    /** Düzenleme süresinin bittiği an (ISO). Eklenmeden 7 gün sonra. */
    editableUntil: string;
    /** Yanıtı isteyen kişi bu kaydı kişi kartından şu an düzenleyip silebilir mi */
    canEdit: boolean;
};

export type EmergencyContactSourceValue = "PERSON_CARD" | "MY_PROFILE";

/** Özlük evrakı. Dosyanın kendisi ayrı uç noktadan, yetki kontrolü ve kayıtla alınır. */
export type PersonnelDocumentItem = {
    id: number;
    type: PersonnelDocumentTypeValue;
    title: string | null;
    fileName: string;
    mimeType: string;
    size: number;
    validUntil: DateString | null;
    uploadedBy: { id: number; fullName: string };
    createdAt: string;
};

export type PersonnelSensitiveItem = {
    maritalStatus: MaritalStatusValue | null;
    personalEmails: string[];
    personalPhone: string | null;
    /** Şahsi araç (günlük kayıtta "Şahsi araç" seçilince plaka buradan önerilir) */
    personalVehiclePlate: string | null;
    personalVehicleModel: string | null;
    officialStartDate: DateString | null;
    leaveDate: DateString | null;
    leaveReason: string | null;
    hasBes: boolean | null;
    hasIep: boolean | null;
    tcNoMasked: string | null;
    ibanMasked: string | null;
    address: string | null;
    dependents: DependentItem[];
    emergencyContacts: EmergencyContactItem[];
    documents: PersonnelDocumentItem[];
};

export type PersonnelShiftItem = {
    name: string | null;
    /** "SS:DD", İstanbul saati */
    startTime: string | null;
    endTime: string | null;
    /** Elle girilen günlük net süre (dk); null ise saatlerden hesaplanır */
    dailyMinutes: number | null;
};

export type PersonnelProfileItem = {
    userId: number;
    /** İmzadaki cep: şirket cebi, yoksa şahsi telefon (imzada zaten yazdığı için herkese gelir) */
    signaturePhone: string | null;
    signaturePhoneSource: "company" | "personal" | null;
    birthDate: DateString | null;
    gender: GenderValue | null;
    company: GroupCompanyItem | null;
    jobTitle: JobTitleItem | null;
    employmentStatus: EmploymentStatusValue;
    /** Çalışma şekli. Kişi listesinde filtre olduğu için hassas değil, herkese gelir. */
    workType: WorkTypeValue | null;
    /** Çalışma modeli (ofis / home office / hibrit / saha). Hassas değil. */
    workLocation: WorkLocationValue | null;
    /** Mesai / vardiya bilgisi (İş bilgileri). Kişinin kendi mesaisi olduğu için hassas değil. */
    shift: PersonnelShiftItem;
    companyGmail: string | null;
    gmailAccounts: PersonnelGmailAccountItem[];
    extension: string | null;
    hasGmailPassword: boolean;
    gmailPasswordUpdatedAt: string | null;
    hasOutlookPassword: boolean;
    outlookPasswordUpdatedAt: string | null;
    /** Yetkisi olmayana null döner; alanlar hiç gönderilmez. */
    sensitive: PersonnelSensitiveItem | null;
    updatedAt: string | null;
};

/* ------------------------------ Girdiler ----------------------------- */
/* undefined = dokunma, null = temizle */

export type UpdateProfileInput = Partial<{
    // herkese açık kısım
    birthDate: DateString | null;
    gender: GenderValue | null;
    companyId: number | null;
    jobTitleId: number | null;
    employmentStatus: EmploymentStatusValue;
    companyGmail: string | null;
    extension: string | null;
    // hassas kısım
    maritalStatus: MaritalStatusValue | null;
    /** Tam liste gönderilir; boş liste = hepsini sil */
    personalEmails: string[];
    personalPhone: string | null;
    /** Şahsi araç (günlük kayıtta "Şahsi araç" seçilince plaka buradan önerilir) */
    personalVehiclePlate: string | null;
    personalVehicleModel: string | null;
    officialStartDate: DateString | null;
    leaveDate: DateString | null;
    leaveReason: string | null;
    workType: WorkTypeValue | null;
    hasBes: boolean | null;
    hasIep: boolean | null;
    shiftName: string | null;
    shiftStartTime: string | null;
    shiftEndTime: string | null;
    shiftDailyMinutes: number | null;
    tcNo: string | null;
    iban: string | null;
    address: string | null;
}>;

export type DependentInput = {
    relation: DependentRelationValue;
    fullName?: string | null;
    tcNo?: string | null;
    phone?: string | null;
    birthDate?: DateString | null;
};

export type EmergencyContactInput = {
    fullName: string;
    relationship: string;
    phone: string;
};
export type RevealableField =
    | "TC_NO"
    | "IBAN"
    | "GMAIL_PASSWORD"
    | "OUTLOOK_PASSWORD";

export type SensitiveLogItem = {
    id: number;
    field:
    | "GMAIL_PASSWORD"
    | "OUTLOOK_PASSWORD"
    | "TC_NO"
    | "IBAN"
    | "DEPENDENT_TC_NO"
    | "DOCUMENT";
    action: "VIEW" | "UPDATE" | "CLEAR" | "EXPORT";
    dependentId: number | null;
    documentId: number | null;
    gmailAccountId: number | null;
    actor: { id: number; fullName: string };
    description: string | null;
    createdAt: string;
};

/** Yeni ek hesap oluşturma (tür verilmezse Gmail) */
export type CreateGmailAccountInput = {
    kind?: AccountKindValue;
    email: string;
    password?: string | null;
};

/** Şirket Gmail hesabını güncelleme */
export type UpdateGmailAccountInput = {
    email?: string;
    password?: string | null;
};

export type GmailPasswordInput = { password: string | null };

/** Ekibim ekranından: yalnızca çalışma modeli */
export type WorkLocationInput = { workLocation: WorkLocationValue | null };

export type OutlookPasswordInput = {
    password: string | null;
};

/** Evrak yüklemede dosyanın yanında form alanı olarak gelir (multipart). */
export type UploadDocumentInput = {
    type?: string;
    title?: string;
    validUntil?: string;
};

export type GroupCompanyInput = { name: string };
export type JobTitleInput = { nameTr: string; nameEn?: string | null };