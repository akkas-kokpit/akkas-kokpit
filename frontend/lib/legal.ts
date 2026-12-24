import { API_URL, ApiError, apiFetch } from "@/lib/api";
import { clearSession, getAccessToken } from "@/lib/auth-storage";
import { daysUntil, todayString, type DueStatus } from "@/lib/isg-tracking";

/*
 * Hukuk Takip: grup firmalarının dava, icra, arabuluculuk ve ihtarnameleri.
 * Backend: /api/legal (backend/src/routes/legal.routes.ts). Kimin hangi dosyayı
 * göreceğini backend belirler: listeler zaten süzülmüş gelir.
 * Etiketler backend/src/utils/legal-excel.ts ile aynıdır.
 */

const BASE = "/legal";

/* --------------------------------- Türler --------------------------------- */

export const CASE_TYPE_LABELS = {
  LAWSUIT: "Dava",
  ENFORCEMENT: "İcra takibi",
  MEDIATION: "Arabuluculuk",
  NOTICE: "İhtarname",
} as const;
export type LegalCaseType = keyof typeof CASE_TYPE_LABELS;

export const CASE_STATUS_LABELS = {
  PREPARATION: "Hazırlık",
  PENDING: "Derdest",
  DECIDED: "Karar verildi",
  APPEAL: "İstinafta",
  CASSATION: "Temyizde",
  FINALIZED: "Kesinleşti",
  CLOSED: "Kapandı",
} as const;
export type LegalCaseStatus = keyof typeof CASE_STATUS_LABELS;

export const PARTY_ROLE_LABELS = {
  CLAIMANT: "Davacı / alacaklı",
  DEFENDANT: "Davalı / borçlu",
} as const;
export type LegalPartyRole = keyof typeof PARTY_ROLE_LABELS;

export const OUTCOME_LABELS = {
  WON: "Kazanıldı",
  LOST: "Kaybedildi",
  PARTIAL: "Kısmen",
  SETTLED: "Sulh",
  WITHDRAWN: "Feragat",
} as const;
export type LegalOutcome = keyof typeof OUTCOME_LABELS;

export const RISK_LABELS = { LOW: "Düşük", MEDIUM: "Orta", HIGH: "Yüksek" } as const;
export type LegalRisk = keyof typeof RISK_LABELS;

export const EXPENSE_TYPE_LABELS = {
  FEE: "Harç",
  EXPERT: "Bilirkişi",
  ATTORNEY: "Vekâlet ücreti",
  NOTIFICATION: "Tebligat / posta",
  OTHER: "Diğer",
} as const;
export type LegalExpenseType = keyof typeof EXPENSE_TYPE_LABELS;

export const DOCUMENT_TYPE_LABELS = {
  PETITION: "Dilekçe",
  DECISION: "Karar",
  MINUTES: "Tutanak",
  POWER_OF_ATTORNEY: "Vekâletname",
  EXPERT_REPORT: "Bilirkişi raporu",
  NOTICE: "İhtarname",
  OTHER: "Diğer",
} as const;
export type LegalDocumentType = keyof typeof DOCUMENT_TYPE_LABELS;

export type LegalCompany = { id: number; name: string; parentId: number | null; caseCount: number };

export type LegalLawyer = {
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
  isActive: boolean;
  /** Yeni dosyada seçilebilir */
  selectable: boolean;
  /** Boşsa bütün firmalar */
  companyIds: number[];
  caseCount: number;
};

export type LegalCandidate = { id: number; fullName: string; title: string | null };

export type LegalCase = {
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
  lastNote: { date: string; text: string } | null;
  nextHearing: { date: string; time: string | null; room: string | null } | null;
  hearingsWithoutResult: number;
  nextDeadline: { title: string; dueDate: string } | null;
  updatedAt: string;
};

export type LegalNote = { id: number; date: string; text: string };
export type LegalHearing = {
  id: number;
  date: string;
  time: string | null;
  room: string | null;
  result: string | null;
};
export type LegalDeadline = {
  id: number;
  title: string;
  dueDate: string;
  isCompleted: boolean;
  note: string | null;
};
export type LegalExpense = {
  id: number;
  type: LegalExpenseType;
  date: string;
  amount: number;
  isPaid: boolean;
  note: string | null;
};
export type LegalDocument = {
  id: number;
  type: LegalDocumentType;
  fileName: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
};

export type LegalCaseDetail = LegalCase & {
  notes: LegalNote[];
  hearings: LegalHearing[];
  deadlines: LegalDeadline[];
  expenses: LegalExpense[];
  documents: LegalDocument[];
};

export type LegalCaseInput = {
  companyId: number;
  lawyerId: number | null;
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
};

export type LegalLawyerInput = {
  companyIds?: number[];
  barNo?: string | null;
  powerOfAttorneyEnd?: string | null;
  name?: string;
  phone?: string | null;
  email?: string | null;
};

/** Alt kayıtlar: adres parçası → gönderilen alanlar */
export type LegalRecordInputs = {
  notes: Omit<LegalNote, "id">;
  hearings: Omit<LegalHearing, "id">;
  deadlines: Omit<LegalDeadline, "id">;
  expenses: Omit<LegalExpense, "id">;
};
export type LegalRecordKind = keyof LegalRecordInputs;

export const LEGAL_FILE_ACCEPT = ".pdf,.doc,.docx,.jpg,.jpeg,.png";
const LEGAL_FILE_MAX_SIZE = 10 * 1024 * 1024;

/** Dosya seçimini kontrol eder; uygunsa null döner */
export function legalFileProblem(file: File): string | null {
  if (!/\.(pdf|docx?|jpe?g|png)$/i.test(file.name)) {
    return "Yalnızca PDF, Word, JPG ve PNG dosyaları yüklenebilir.";
  }
  return file.size > LEGAL_FILE_MAX_SIZE ? "Dosya 10 MB'tan büyük olamaz." : null;
}

/* --------------------------------- Kurallar -------------------------------- */

/** Duruşma ve son tarihte uyarı bu kadar gün kala başlar */
export const LEGAL_WARNING_DAYS = 7;

export function legalDueStatus(value: string | null, today = todayString()): DueStatus {
  if (!value) return "NONE";
  const days = daysUntil(value, today);
  if (days < 0) return "OVERDUE";
  return days <= LEGAL_WARNING_DAYS ? "SOON" : "OK";
}

/** Kesinleşmemiş ve kapanmamış dosya */
export function isOpenCase(item: Pick<LegalCase, "status">): boolean {
  return item.status !== "FINALIZED" && item.status !== "CLOSED";
}

/** Sonuç yalnızca bu durumlarda girilir (backend ile aynı kural) */
export function allowsOutcome(status: LegalCaseStatus): boolean {
  return status === "DECIDED" || status === "FINALIZED" || status === "CLOSED";
}

/** Avukat bu firmaya bakıyor mu: firması seçilmemişse hepsine; üst firma alt firmalarını kapsar */
export function lawyerCovers(
  lawyer: LegalLawyer,
  company: Pick<LegalCompany, "id" | "parentId">,
): boolean {
  return (
    lawyer.companyIds.length === 0 ||
    lawyer.companyIds.includes(company.id) ||
    (company.parentId !== null && lawyer.companyIds.includes(company.parentId))
  );
}

const moneyFormat = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });

export function moneyLabel(value: number | null): string {
  return value === null ? "—" : moneyFormat.format(value);
}

/** "1.250.000,50" → 1250000.5; boşsa null, okunamıyorsa undefined */
export function parseMoney(value: string): number | null | undefined {
  const raw = value.replace(/[\s₺]/g, "");
  if (!raw) return null;
  if (!/^(\d{1,3}(\.\d{3})+|\d+)(,\d{1,2})?$/.test(raw)) return undefined;
  return Number(raw.replace(/\./g, "").replace(",", "."));
}

/** Kayıttaki tutarı forma yazar: 1250000.5 → "1.250.000,5" */
export function moneyInput(value: number | null): string {
  return value === null ? "" : value.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
}

/* ----------------------------------- API ---------------------------------- */

function send<T>(path: string, method: "POST" | "PATCH" | "PUT" | "DELETE", body?: unknown): Promise<T> {
  return apiFetch<T>(`${BASE}${path}`, { method, ...(body !== undefined && { body: JSON.stringify(body) }) });
}

export async function fetchLegalCompanies(): Promise<LegalCompany[]> {
  return (await apiFetch<{ companies: LegalCompany[] }>(`${BASE}/companies`)).companies;
}

export async function fetchLegalLawyers(): Promise<LegalLawyer[]> {
  return (await apiFetch<{ lawyers: LegalLawyer[] }>(`${BASE}/lawyers`)).lawyers;
}

export async function fetchLegalCandidates(): Promise<LegalCandidate[]> {
  return (await apiFetch<{ people: LegalCandidate[] }>(`${BASE}/lawyers/candidates`)).people;
}

export async function createLegalLawyer(input: LegalLawyerInput & { userId?: number }): Promise<void> {
  await send("/lawyers", "POST", input);
}

export async function updateLegalLawyer(
  id: number,
  input: LegalLawyerInput & { isActive?: boolean },
): Promise<void> {
  await send(`/lawyers/${id}`, "PATCH", input);
}

export async function fetchLegalCases(): Promise<LegalCase[]> {
  return (await apiFetch<{ cases: LegalCase[] }>(`${BASE}/cases`)).cases;
}

export async function fetchLegalCase(id: number): Promise<LegalCaseDetail> {
  return (await apiFetch<{ case: LegalCaseDetail }>(`${BASE}/cases/${id}`)).case;
}

/** id boşsa yeni dosya */
export async function saveLegalCase(id: number | null, input: LegalCaseInput): Promise<LegalCaseDetail> {
  const path = id ? `/cases/${id}` : "/cases";
  return (await send<{ case: LegalCaseDetail }>(path, id ? "PATCH" : "POST", input)).case;
}

export async function deleteLegalCase(id: number): Promise<void> {
  await send(`/cases/${id}`, "DELETE");
}

/** Alt kayıt ekler (recordId boş) ya da günceller; güncel dosyayı döndürür */
export async function saveLegalRecord<K extends LegalRecordKind>(
  kind: K,
  caseId: number,
  recordId: number | null,
  input: LegalRecordInputs[K],
): Promise<LegalCaseDetail> {
  const path = recordId ? `/${kind}/${recordId}` : `/cases/${caseId}/${kind}`;
  return (await send<{ case: LegalCaseDetail }>(path, recordId ? "PUT" : "POST", input)).case;
}

export async function deleteLegalRecord(
  kind: LegalRecordKind | "documents",
  id: number,
): Promise<LegalCaseDetail> {
  return (await send<{ case: LegalCaseDetail }>(`/${kind}/${id}`, "DELETE")).case;
}

export async function uploadLegalDocument(
  caseId: number,
  type: LegalDocumentType,
  file: File,
): Promise<LegalCaseDetail> {
  const form = new FormData();
  form.append("file", file);
  const data = await apiFetch<{ case: LegalCaseDetail }>(`${BASE}/cases/${caseId}/documents/${type}`, {
    method: "POST",
    body: form,
  });
  return data.case;
}

/** Giriş Bearer token ile yapıldığı için dosyalar blob olarak alınır */
export async function fetchLegalBlob(path: string, failMessage: string, body?: unknown): Promise<Blob> {
  let response: Response;
  try {
    const token = getAccessToken();
    response = await fetch(`${API_URL}${BASE}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(body !== undefined && { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new ApiError("Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.", 0, "NETWORK_ERROR");
  }

  if (response.status === 401) {
    clearSession();
    window.location.replace("/login");
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(data?.message ?? failMessage, response.status, data?.code);
  }
  return response.blob();
}

export function saveBlob(blob: Blob, fileName: string, openInTab: boolean): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  if (openInTab) {
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  } else {
    link.download = fileName;
  }
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** PDF ve görseller yeni sekmede açılır, Word dosyaları iner */
export async function openLegalDocument(document: LegalDocument): Promise<void> {
  const blob = await fetchLegalBlob(`/documents/${document.id}/file`, "Dosya açılamadı.");
  saveBlob(blob, document.fileName, blob.type === "application/pdf" || blob.type.startsWith("image/"));
}

/** Ekrandaki süzülmüş liste, aynı sırayla */
export async function downloadLegalExcel(ids: number[]): Promise<void> {
  const blob = await fetchLegalBlob("/cases/export", "Excel indirilemedi.", { ids });
  saveBlob(blob, `hukuk-dosyalari-${todayString()}.xlsx`, false);
}
