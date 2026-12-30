import { apiFetch } from "@/lib/api";
import { todayString } from "@/lib/isg-tracking";
import {
  fetchLegalBlob,
  parseMoney,
  saveBlob,
  type LegalCaseType,
  type LegalDocument,
  type LegalDocumentType,
} from "@/lib/legal";

/*
 * Hukuk Takip → Alacak Takibi: borcunu ödemeyen müşteriler.
 * Backend: /api/legal/debts (backend/src/routes/legal-debt.routes.ts)
 * Etiketler backend/src/utils/legal-debt-excel.ts ile aynıdır.
 */

const BASE = "/legal/debts";

export const DEBT_STAGE_LABELS = {
  NOTICE: "İhtar",
  MEDIATION: "Arabuluculuk",
  ENFORCEMENT: "İcra",
  TRANSFERRED: "Hukuki dosyaya aktarıldı",
  CLOSED: "Kapandı",
} as const;
export type LegalDebtStage = keyof typeof DEBT_STAGE_LABELS;
export const DEBT_STAGES = Object.keys(DEBT_STAGE_LABELS) as LegalDebtStage[];

export const DEBT_RESULT_LABELS = {
  COLLECTED: "Tahsil edildi",
  PARTIAL: "Kısmen tahsil edildi",
  UNCOLLECTED: "Tahsil edilemedi",
  DROPPED: "Takipten vazgeçildi",
} as const;
export type LegalDebtResult = keyof typeof DEBT_RESULT_LABELS;

export const CUSTOMER_STATUS_LABELS = {
  ACTIVE: "Aktif",
  PASSIVE: "Pasif",
  TERMINATED: "Feshedildi",
} as const;
export type LegalCustomerStatus = keyof typeof CUSTOMER_STATUS_LABELS;

export const NOTICE_DELIVERY_LABELS = {
  WAITING: "Tebliğ bekleniyor",
  DELIVERED: "Tebliğ edildi",
  RETURNED: "Adrese ulaşılamadı",
} as const;
export type LegalNoticeDelivery = keyof typeof NOTICE_DELIVERY_LABELS;

export const PAYMENT_METHOD_LABELS = {
  CARD: "Kredi kartı",
  TRANSFER: "Havale / EFT",
  CHEQUE: "Çek",
  CASH: "Nakit",
  OTHER: "Diğer",
} as const;
export type LegalPaymentMethod = keyof typeof PAYMENT_METHOD_LABELS;

export type LegalDebt = {
  id: number;
  company: { id: number; name: string };
  customerId: number | null;
  debtorName: string;
  lawyer: { id: number; name: string } | null;
  collector: { id: number; name: string } | null;
  stage: LegalDebtStage;
  stageDate: string | null;
  result: LegalDebtResult | null;
  customerStatus: LegalCustomerStatus | null;
  noticeDelivery: LegalNoticeDelivery | null;
  /** İhtarın üzerindeki tarih; ihtar aşamasının tarihiyle aynıdır */
  noticeDate: string | null;
  /** İhtarın gönderildiği tarih */
  noticeSentAt: string | null;
  /** Tebliğ edildiği tarih */
  noticeDeliveredAt: string | null;
  noticeAmount: number | null;
  accelerationAmount: number | null;
  balance: number | null;
  balanceDate: string | null;
  contact: string | null;
  collected: number;
  /** Tarihi bu ay olan ödemeler */
  collectedThisMonth: number;
  lastNote: { date: string; text: string } | null;
  /** Aktarıldığı hukuki dosya */
  caseId: number | null;
};

export type LegalDebtStep = {
  id: number;
  stage: LegalDebtStage;
  date: string | null;
  fileNo: string | null;
  note: string | null;
};
export type LegalDebtPayment = {
  id: number;
  date: string;
  amount: number;
  method: LegalPaymentMethod;
  note: string | null;
};
export type LegalDebtNote = { id: number; date: string; text: string };

export type LegalDebtDetail = LegalDebt & {
  /** Eskiden yeniye; sonuncusu bugünkü aşama */
  steps: LegalDebtStep[];
  payments: LegalDebtPayment[];
  notes: LegalDebtNote[];
  documents: LegalDocument[];
};

export type LegalDebtOptions = {
  companies: { id: number; name: string }[];
  lawyers: { id: number; name: string; selectable: boolean; companyIds: number[] }[];
  collectors: { id: number; name: string }[];
};

export type LegalDebtCustomer = { id: number; name: string; units: string[] };

export type StepInput = { date: string; fileNo: string | null; note: string | null };

export type LegalDebtInput = {
  companyId: number;
  customerId: number | null;
  debtorName: string;
  lawyerId: number | null;
  collectorId: number | null;
  customerStatus: LegalCustomerStatus | null;
  noticeDelivery: LegalNoticeDelivery | null;
  /** İhtarın üzerindeki tarih; ihtar aşamasının tarihiyle aynıdır */
  noticeDate: string | null;
  /** İhtarın gönderildiği tarih */
  noticeSentAt: string | null;
  /** Tebliğ edildiği tarih */
  noticeDeliveredAt: string | null;
  noticeAmount: number | null;
  accelerationAmount: number | null;
  balance: number | null;
  contact: string | null;
};

export type LegalDebtImportRow = {
  stage: LegalDebtStage;
  companyId: number;
  customerId: number | null;
  debtorName: string;
  date: string | null;
  noticeAmount: number | null;
  balance: number | null;
  contact: string | null;
  customerStatus: LegalCustomerStatus | null;
  note: string | null;
  noteDate: string;
  previousNotes: string | null;
};

export type LegalDebtPreviewRow = Omit<LegalDebtImportRow, "companyId"> & {
  source: string;
  unit: string;
  warnings: string[];
  existingCompanyIds: number[];
};

export type LegalDebtPreview = {
  rows: LegalDebtPreviewRow[];
  units: { unit: string; companyId: number | null }[];
  skippedSheets: string[];
};

/** parseMoney'nin eksiye izin vereni: müşteri alacaklıysa bakiye eksidir */
export function parseSignedMoney(value: string): number | null | undefined {
  const raw = value.trim();
  if (!raw.startsWith("-")) return parseMoney(raw);
  const amount = parseMoney(raw.slice(1));
  return amount === null ? undefined : amount && -amount;
}

/* ----------------------------------- API ---------------------------------- */

async function send(path: string, method: "POST" | "PUT" | "DELETE", body?: unknown): Promise<LegalDebtDetail> {
  const data = await apiFetch<{ debt: LegalDebtDetail }>(`${BASE}${path}`, {
    method,
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return data?.debt;
}

export async function fetchLegalDebts(): Promise<LegalDebt[]> {
  return (await apiFetch<{ debts: LegalDebt[] }>(BASE)).debts;
}

export async function fetchLegalDebt(id: number): Promise<LegalDebtDetail> {
  return (await apiFetch<{ debt: LegalDebtDetail }>(`${BASE}/${id}`)).debt;
}

export function fetchLegalDebtOptions(): Promise<LegalDebtOptions> {
  return apiFetch<LegalDebtOptions>(`${BASE}/options`);
}

export async function searchLegalDebtCustomers(query: string): Promise<LegalDebtCustomer[]> {
  const data = await apiFetch<{ customers: LegalDebtCustomer[] }>(
    `${BASE}/customers?q=${encodeURIComponent(query)}`,
  );
  return data.customers;
}

export function createLegalDebt(
  input: LegalDebtInput & StepInput & { stage: LegalDebtStage },
): Promise<LegalDebtDetail> {
  return send("", "POST", input);
}

export function updateLegalDebt(id: number, input: LegalDebtInput): Promise<LegalDebtDetail> {
  return send(`/${id}`, "PUT", input);
}

export async function deleteLegalDebt(id: number): Promise<void> {
  await send(`/${id}`, "DELETE");
}

/** Aşama değiştirir; eskisi geçmişte kalır */
export function moveLegalDebt(
  id: number,
  input: StepInput & { stage: LegalDebtStage; result: LegalDebtResult | null },
): Promise<LegalDebtDetail> {
  return send(`/${id}/steps`, "POST", input);
}

/** İcradaki alacağı Hukuki Dosyalar'a aktarır; notlar, belgeler ve ödemeler birlikte gelir */
export function transferLegalDebt(
  id: number,
  input: StepInput & { court: string | null; type: LegalCaseType; useExisting: boolean },
): Promise<LegalDebtDetail> {
  return send(`/${id}/transfer`, "POST", input);
}

export function updateLegalDebtStep(id: number, input: StepInput): Promise<LegalDebtDetail> {
  return send(`/steps/${id}`, "PUT", input);
}

export type LegalDebtRecordInputs = {
  payments: Omit<LegalDebtPayment, "id"> & { reduceBalance?: boolean };
  notes: Omit<LegalDebtNote, "id">;
};

/** Ödeme ya da not ekler (recordId boş) / günceller */
export function saveLegalDebtRecord<K extends keyof LegalDebtRecordInputs>(
  kind: K,
  debtId: number,
  recordId: number | null,
  input: LegalDebtRecordInputs[K],
): Promise<LegalDebtDetail> {
  return recordId ? send(`/${kind}/${recordId}`, "PUT", input) : send(`/${debtId}/${kind}`, "POST", input);
}

export function deleteLegalDebtRecord(
  kind: keyof LegalDebtRecordInputs | "steps" | "documents",
  id: number,
): Promise<LegalDebtDetail> {
  return send(`/${kind}/${id}`, "DELETE");
}

export async function uploadLegalDebtDocument(
  debtId: number,
  type: LegalDocumentType,
  file: File,
): Promise<LegalDebtDetail> {
  const body = new FormData();
  body.append("file", file);
  return (await apiFetch<{ debt: LegalDebtDetail }>(`${BASE}/${debtId}/documents/${type}`, { method: "POST", body })).debt;
}

/** PDF ve görseller yeni sekmede açılır, Word dosyaları iner */
export async function openLegalDebtDocument(document: LegalDocument): Promise<void> {
  const blob = await fetchLegalBlob(`/debts/documents/${document.id}/file`, "Dosya açılamadı.");
  saveBlob(blob, document.fileName, blob.type === "application/pdf" || blob.type.startsWith("image/"));
}

export async function downloadLegalDebtExcel(ids: number[]): Promise<void> {
  const blob = await fetchLegalBlob("/debts/export", "Excel indirilemedi.", { ids });
  saveBlob(blob, `alacak-takibi-${todayString()}.xlsx`, false);
}

/** Excel'i okutur; hiçbir şey kaydedilmez */
export function previewLegalDebtImport(file: File): Promise<LegalDebtPreview> {
  const body = new FormData();
  body.append("file", file);
  return apiFetch<LegalDebtPreview>(`${BASE}/import/preview`, { method: "POST", body });
}

export async function importLegalDebts(rows: LegalDebtImportRow[]): Promise<number> {
  return (await apiFetch<{ count: number }>(`${BASE}/import`, { method: "POST", body: JSON.stringify({ rows }) })).count;
}
