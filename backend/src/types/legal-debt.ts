import type {
    LEGAL_CUSTOMER_STATUSES,
    LEGAL_DEBT_RESULTS,
    LEGAL_DEBT_STAGES,
    LEGAL_NOTICE_DELIVERIES,
    LEGAL_PAYMENT_METHODS,
    LegalDebtImportRow,
} from "../schemas/legal-debt.schema.js";
import type { LegalDocumentItem } from "./legal.js";

/* Alacak Takibi: API'nin döndürdüğü kayıtlar. Tarihler "YYYY-MM-DD" metnidir. */

export type LegalDebtStage = (typeof LEGAL_DEBT_STAGES)[number];
export type LegalDebtResult = (typeof LEGAL_DEBT_RESULTS)[number];
export type LegalCustomerStatus = (typeof LEGAL_CUSTOMER_STATUSES)[number];
export type LegalNoticeDelivery = (typeof LEGAL_NOTICE_DELIVERIES)[number];
export type LegalPaymentMethod = (typeof LEGAL_PAYMENT_METHODS)[number];

export type LegalDebtItem = {
    id: number;
    company: { id: number; name: string };
    /** Kokpit firması; eşleşmediyse boş */
    customerId: number | null;
    debtorName: string;
    lawyer: { id: number; name: string } | null;
    collector: { id: number; name: string } | null;
    stage: LegalDebtStage;
    /** Bu aşamaya geçtiği tarih */
    stageDate: string | null;
    result: LegalDebtResult | null;
    customerStatus: LegalCustomerStatus | null;
    noticeDelivery: LegalNoticeDelivery | null;
    /** İhtarın üzerindeki tarih; ihtar aşamasının tarihiyle aynıdır */
    noticeDate: string | null;
    noticeSentAt: string | null;
    noticeDeliveredAt: string | null;
    noticeAmount: number | null;
    accelerationAmount: number | null;
    balance: number | null;
    /** Bakiyenin en son girildiği gün */
    balanceDate: string | null;
    contact: string | null;
    /** Girilen ödemelerin toplamı */
    collected: number;
    /** Tarihi bu ay olan ödemeler */
    collectedThisMonth: number;
    lastNote: { date: string; text: string } | null;
    /** Aktarıldığı hukuki dosya */
    caseId: number | null;
};

export type LegalDebtDetail = LegalDebtItem & {
    /** Eskiden yeniye; sonuncusu bugünkü aşama */
    steps: { id: number; stage: LegalDebtStage; date: string | null; fileNo: string | null; note: string | null }[];
    payments: { id: number; date: string; amount: number; method: LegalPaymentMethod; note: string | null }[];
    notes: { id: number; date: string; text: string }[];
    documents: LegalDocumentItem[];
};

/** Formdaki seçenekler */
export type LegalDebtOptions = {
    companies: { id: number; name: string }[];
    lawyers: { id: number; name: string; selectable: boolean; companyIds: number[] }[];
    collectors: { id: number; name: string }[];
};

export type LegalDebtCustomer = { id: number; name: string; units: string[] };

export type LegalDebtPreviewRow = Omit<LegalDebtImportRow, "companyId"> & {
    /** "İCRA, 3. satır" */
    source: string;
    /** Excel "Hizmet veren" */
    unit: string;
    /** Kullanıcının bakması gerekenler */
    warnings: string[];
    /** Aynı borçlu bu firmada zaten kayıtlı */
    existingCompanyIds: number[];
};

export type LegalDebtPreview = {
    rows: LegalDebtPreviewRow[];
    /** Excel'deki hizmet verenler ve tahmin edilen firma */
    units: { unit: string; companyId: number | null }[];
    /** Okunmayan sayfalar */
    skippedSheets: string[];
};
