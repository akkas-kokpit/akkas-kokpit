import type {
    LEGAL_CASE_STATUSES,
    LEGAL_CASE_TYPES,
    LEGAL_DOCUMENT_TYPES,
    LEGAL_EXPENSE_TYPES,
    LEGAL_OUTCOMES,
    LEGAL_PARTY_ROLES,
    LEGAL_RISKS,
} from "../schemas/legal.schema.js";

/* Hukuk Takip: API'nin döndürdüğü kayıtlar. Tarihler "YYYY-MM-DD" metnidir. */

export type LegalCaseType = (typeof LEGAL_CASE_TYPES)[number];
export type LegalCaseStatus = (typeof LEGAL_CASE_STATUSES)[number];
export type LegalPartyRole = (typeof LEGAL_PARTY_ROLES)[number];
export type LegalOutcome = (typeof LEGAL_OUTCOMES)[number];
export type LegalRisk = (typeof LEGAL_RISKS)[number];
export type LegalExpenseType = (typeof LEGAL_EXPENSE_TYPES)[number];
export type LegalDocumentType = (typeof LEGAL_DOCUMENT_TYPES)[number];

/** İşlemi yapan kişi. viewAll yoksa yalnızca avukatı olduğu davaları görür. */
export type LegalActor = { id: number; viewAll: boolean };

export type LegalCompanyItem = {
    id: number;
    name: string;
    parentId: number | null;
    /** Doğrudan bu firmada açılmış dosya sayısı (kişinin görebildikleri) */
    caseCount: number;
};

export type LegalLawyerItem = {
    id: number;
    /** Kokpit kişisi; dışarıdan avukatta boş */
    userId: number | null;
    name: string;
    title: string | null;
    phone: string | null;
    email: string | null;
    barNo: string | null;
    powerOfAttorneyEnd: string | null;
    /** Unvanından kendiliğinden geldi */
    automatic: boolean;
    /** Listeden çıkarılmadı */
    isActive: boolean;
    /** Yeni davada seçilebilir (listede, hesabı aktif, unvanı hâlâ avukat ya da elle eklendi) */
    selectable: boolean;
    /** Boşsa bütün firmalar */
    companyIds: number[];
    caseCount: number;
};

export type LegalCandidateItem = { id: number; fullName: string; title: string | null };

export type LegalCaseItem = {
    id: number;
    company: { id: number; name: string; parentId: number | null; parentName: string | null };
    lawyer: { id: number; name: string } | null;
    type: LegalCaseType;
    status: LegalCaseStatus;
    subject: string;
    court: string | null;
    fileNo: string | null;
    decisionNo: string | null;
    partyRole: LegalPartyRole | null;
    counterparty: string | null;
    counterpartyLawyer: string | null;
    openedAt: string | null;
    amount: number | null;
    risk: LegalRisk | null;
    outcome: LegalOutcome | null;
    description: string | null;
    /** En yeni son durum notu */
    lastNote: { date: string; text: string } | null;
    /** Bugün ve sonrasındaki ilk duruşma */
    nextHearing: { date: string; time: string | null; room: string | null } | null;
    /** Tarihi geçmiş ama sonucu girilmemiş duruşma sayısı */
    hearingsWithoutResult: number;
    /** Tamamlanmamış en yakın (ya da en çok gecikmiş) son tarih */
    nextDeadline: { title: string; dueDate: string } | null;
    updatedAt: string;
};

export type LegalNoteItem = { id: number; date: string; text: string };
export type LegalHearingItem = {
    id: number;
    date: string;
    time: string | null;
    room: string | null;
    result: string | null;
};
export type LegalDeadlineItem = {
    id: number;
    title: string;
    dueDate: string;
    isCompleted: boolean;
    note: string | null;
};
export type LegalExpenseItem = {
    id: number;
    type: LegalExpenseType;
    date: string;
    amount: number;
    isPaid: boolean;
    note: string | null;
};
export type LegalDocumentItem = {
    id: number;
    type: LegalDocumentType;
    fileName: string;
    mimeType: string;
    size: number;
    uploadedAt: string;
};

export type LegalCaseDetail = LegalCaseItem & {
    notes: LegalNoteItem[];
    hearings: LegalHearingItem[];
    deadlines: LegalDeadlineItem[];
    expenses: LegalExpenseItem[];
    documents: LegalDocumentItem[];
};

export type LegalFile = { path: string; fileName: string; mimeType: string; inline: boolean };
