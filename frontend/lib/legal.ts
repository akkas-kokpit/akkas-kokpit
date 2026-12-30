import { API_URL, ApiError, apiFetch } from "@/lib/api";
import { clearSession, getAccessToken } from "@/lib/auth-storage";
import { normalizeCompanyName } from "@/lib/checkups";
import { daysUntil, todayString, type DueStatus } from "@/lib/isg-tracking";
import type { LegalDebtDetail } from "@/lib/legal-debt";

/*
 * Hukuk Takip: grup firmalarının dava, icra, arabuluculuk ve ihtarnameleri.
 * Backend: /api/legal (backend/src/routes/legal.routes.ts). Kimin hangi dosyayı
 * göreceğini backend belirler: listeler zaten süzülmüş gelir.
 * Etiketler backend/src/utils/legal-excel.ts ile aynıdır.
 */

const BASE = "/legal";

/* --------------------------------- Türler --------------------------------- */

export const CASE_TYPE_LABELS = {
  LAWSUIT: "Hukuk davası",
  ENFORCEMENT: "İcra",
  INSTRUCTION: "Talimat",
  MISC: "Değişik iş",
  MEDIATION: "Arabuluculuk",
  NOTICE: "İhtarname",
} as const;
export type LegalCaseType = keyof typeof CASE_TYPE_LABELS;

export const CASE_STATUS_LABELS = {
  PREPARATION: "Hazırlık",
  PENDING: "Açık",
  DECIDED: "Karara çıkmış",
  APPEAL: "İstinafta",
  CASSATION: "Temyizde",
  FINALIZED: "Kesinleşti",
  CLOSED: "Kapandı",
} as const;
export type LegalCaseStatus = keyof typeof CASE_STATUS_LABELS;

/** İcranın gidişi; boşsa takip sürüyor */
export const FOLLOW_STATE_LABELS = {
  OBJECTED: "İtiraz var, durdurulmuş",
  STOPPED: "Durdurulmuş",
  LAPSED: "Takipsizlik, kapalı",
} as const;
export type LegalFollowState = keyof typeof FOLLOW_STATE_LABELS;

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

export type LegalCompany = { id: number; name: string; caseCount: number };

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
  /** Grup firması; müşteri adına takip edilen dosyada boş, clientName dolu */
  company: { id: number; name: string } | null;
  clientName: string | null;
  /** Müşteri listesindeki kaydı; adı elle yazıldıysa boş */
  customerId: number | null;
  /** Özel Dosyalar'dan; muhatabı çalışansa person, müşteriyse clientName */
  isPrivate: boolean;
  person: { id: number; name: string } | null;
  lawyer: { id: number; name: string } | null;
  type: LegalCaseType;
  status: LegalCaseStatus;
  subject: string | null;
  court: string | null;
  fileNo: string | null;
  decisionNo: string | null;
  partyRole: LegalPartyRole | null;
  counterparty: string | null;
  counterpartyLawyer: string | null;
  openedAt: string | null;
  /** Dosya borcu (kalan) ya da dava değeri */
  amount: number | null;
  paidAmount: number | null;
  paidAt: string | null;
  followState: LegalFollowState | null;
  /** Pasife düştü: listede gri ve en altta */
  isPassive: boolean;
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
  /** Alacak Takibi'nden aktarıldıysa oradaki kayıt */
  debt: LegalDebtDetail | null;
  notes: LegalNote[];
  hearings: LegalHearing[];
  deadlines: LegalDeadline[];
  expenses: LegalExpense[];
  documents: LegalDocument[];
};

export type LegalCaseInput = {
  companyId: number | null;
  /** Listeden seçilen müşteri; bu doluysa clientName gönderilmez */
  customerId: number | null;
  clientName: string | null;
  /** Yalnızca özel dosyada */
  personId?: number | null;
  lawyerId: number | null;
  type: LegalCaseType;
  status: LegalCaseStatus;
  subject: string | null;
  court: string | null;
  fileNo: string | null;
  decisionNo: string | null;
  partyRole: LegalPartyRole | null;
  counterparty: string | null;
  counterpartyLawyer: string | null;
  openedAt: string | null;
  amount: number | null;
  paidAmount: number | null;
  paidAt: string | null;
  followState: LegalFollowState | null;
  risk: LegalRisk | null;
  outcome: LegalOutcome | null;
  description: string | null;
};

/** Avukatların Excel'inden okunan satır */
export type LegalCasePreviewRow = {
  source: string;
  sheet: string;
  type: LegalCaseType;
  status: LegalCaseStatus;
  court: string | null;
  fileNo: string | null;
  openedAt: string | null;
  counterparty: string | null;
  partyRole: LegalPartyRole | null;
  subject: string | null;
  amount: number | null;
  paidAmount: number | null;
  paidAt: string | null;
  followState: LegalFollowState | null;
  isPassive: boolean;
  description: string | null;
  notes: string[];
  warnings: string[];
  /** Kokpit'te ya da Excel'in üst satırlarında aynı dosya var */
  exists: boolean;
};
export type LegalCasePreview = {
  rows: LegalCasePreviewRow[];
  sheets: { name: string; companyId: number | null; isClient: boolean }[];
  skippedSheets: string[];
};
export type LegalCaseImportRow = Omit<LegalCasePreviewRow, "source" | "sheet" | "warnings" | "exists"> & {
  companyId: number | null;
  customerId: number | null;
  clientName: string | null;
  lawyerId: number | null;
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

/** Üzerinde çalışılan dosya: kapanmamış ve pasife düşmemiş. Uyarılar ve sayılar yalnızca bunlardan gelir. */
export function isActiveCase(item: Pick<LegalCase, "status" | "isPassive">): boolean {
  return isOpenCase(item) && !item.isPassive;
}

/** Dosyanın sahibi: grup firması, müşteri ya da özel dosyada muhatabı */
export function ownerName(item: Pick<LegalCase, "company" | "clientName" | "person">): string {
  return item.company?.name ?? item.clientName ?? item.person?.name ?? "";
}

/** Seçim kutularında sahip: firma "3", müşteri "m:Kurukahveci" */
export function ownerKey(item: Pick<LegalCase, "company" | "clientName">): string {
  return item.company ? String(item.company.id) : clientKey(item.clientName ?? "");
}
export function clientKey(name: string): string {
  return `m:${name}`;
}
/** "m:Kurukahveci" → "Kurukahveci"; firmaysa null */
export function clientOf(key: string): string | null {
  return key.startsWith("m:") ? key.slice(2) : null;
}

/** Dosyaları takip edilen müşterilerin adları */
export function clientNames(cases: Pick<LegalCase, "clientName">[]): string[] {
  return [...new Set(cases.flatMap((item) => item.clientName ?? []))].sort((a, b) => a.localeCompare(b, "tr"));
}

/** Formda seçilen firma ya da müşteri (eski özel dosyada çalışan). Hiçbir kimliği yoksa adı elle yazılmış müşteridir. */
export type LegalOwner = {
  name: string;
  companyId?: number | null;
  customerId?: number | null;
  personId?: number | null;
};
export function ownerOf(item: Pick<LegalCase, "company" | "clientName" | "customerId" | "person">): LegalOwner {
  return {
    name: ownerName(item),
    companyId: item.company?.id,
    customerId: item.customerId,
    personId: item.person?.id,
  };
}
/** lawyerCovers ve süzgeçlerdeki anahtar */
export function ownerChoiceKey(owner: LegalOwner): string {
  return owner.companyId ? String(owner.companyId) : clientKey(owner.name.trim());
}
/** Kaydederken gönderilen alanlar */
export function ownerInput(owner: LegalOwner) {
  const listed = owner.companyId || owner.customerId || owner.personId;
  return {
    companyId: owner.companyId ?? null,
    customerId: owner.customerId ?? null,
    clientName: listed ? null : owner.name.trim(),
  };
}

/** Dosyası olan müşteriler; listede süzülen müşteri yeni dosyaya da gelir */
export function caseClients(cases: Pick<LegalCase, "clientName" | "customerId">[]): LegalOwner[] {
  const byName = new Map<string, LegalOwner>();
  for (const { clientName, customerId } of cases) {
    if (clientName && !byName.get(clientName)?.customerId) byName.set(clientName, { name: clientName, customerId });
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name, "tr"));
}

/**
 * Dosyalara daha önce elle yazılmış adlar: müşteri listesine bağlı olmayan sahipler ve
 * karşı taraflar. Kişinin görebildiği dosyalardan çıkar; özel
 * dosyaların adları hukuki dosya formuna gelmez, iki liste ayrı istenir.
 */
export function typedNames(cases: Pick<LegalCase, "clientName" | "customerId" | "counterparty">[]): string[] {
  const names = new Map<string, string>();
  for (const { clientName, customerId, counterparty } of cases) {
    for (const name of [customerId ? null : clientName, counterparty]) {
      const key = name && normalizeCompanyName(name);
      if (key && !names.has(key)) names.set(key, name!.trim());
    }
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b, "tr"));
}

/** Dosya karşı tarafın adıyla anılır; yazılmamışsa konu ya da dosya no */
export function caseTitle(item: Pick<LegalCase, "counterparty" | "subject" | "fileNo" | "id">): string {
  return item.counterparty ?? item.subject ?? item.fileNo ?? `Dosya ${item.id}`;
}

/** Sonuç yalnızca bu durumlarda girilir (backend ile aynı kural) */
export function allowsOutcome(status: LegalCaseStatus): boolean {
  return status === "DECIDED" || status === "FINALIZED" || status === "CLOSED";
}

/** Avukat bu firmaya bakıyor mu: firması seçilmemişse hepsine. Müşteri dosyasına her avukat bakabilir. */
export function lawyerCovers(lawyer: Pick<LegalLawyer, "companyIds">, owner: string): boolean {
  const companyId = Number(owner);
  return clientOf(owner) !== null || lawyer.companyIds.length === 0 || lawyer.companyIds.includes(companyId);
}

const moneyFormat = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });

export function moneyLabel(value: number | null): string {
  return value === null ? "—" : moneyFormat.format(value);
}

/** "1.250.000,50", "5.500,00 TL", "5500.00" → sayı; boşsa null, okunamıyorsa undefined */
export function parseMoney(value: string): number | null | undefined {
  // Excel'den ya da UYAP'tan yapıştırınca "TL" ve görünmeyen işaretler de gelebilir
  const raw = value.replace(/[\s₺\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069]|TL|TRY/gi, "");
  if (!raw) return null;
  if (/^\d+\.\d{1,2}$/.test(raw)) return Number(raw);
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

export async function createLegalLawyer(input: LegalLawyerInput & { userId: number }): Promise<void> {
  await send("/lawyers", "POST", input);
}

export async function updateLegalLawyer(
  id: number,
  input: LegalLawyerInput & { isActive?: boolean },
): Promise<void> {
  await send(`/lawyers/${id}`, "PATCH", input);
}

/** Özel dosyalar aynı işlemleri kendi adresinden yapar (backend: /api/legal/private) */
const areaPath = (isPrivate: boolean) => (isPrivate ? "/private" : "");

export async function fetchLegalCases(isPrivate = false): Promise<LegalCase[]> {
  return (await apiFetch<{ cases: LegalCase[] }>(`${BASE}${areaPath(isPrivate)}/cases`)).cases;
}

export async function fetchLegalCase(id: number, isPrivate = false): Promise<LegalCaseDetail> {
  return (await apiFetch<{ case: LegalCaseDetail }>(`${BASE}${areaPath(isPrivate)}/cases/${id}`)).case;
}

/** Özel dosya formu: seçilebilecek avukatlar ve grup firmaları */
export type LegalPrivateOptions = {
  companies: { id: number; name: string }[];
  lawyers: { id: number; name: string; selectable: boolean }[];
  /** Formu açan avukatsa kendi kaydı */
  ownLawyerId: number | null;
  /** Değilse avukat kutusu kilitlidir: dosyayı avukatı ekler */
  canChooseLawyer: boolean;
};
export function fetchLegalPrivateOptions(): Promise<LegalPrivateOptions> {
  return apiFetch<LegalPrivateOptions>(`${BASE}/private/options`);
}

/** id boşsa yeni dosya */
export async function saveLegalCase(
  id: number | null,
  input: LegalCaseInput,
  isPrivate = false,
): Promise<LegalCaseDetail> {
  const path = `${areaPath(isPrivate)}/cases${id ? `/${id}` : ""}`;
  return (await send<{ case: LegalCaseDetail }>(path, id ? "PATCH" : "POST", input)).case;
}

export async function setLegalCasePassive(
  id: number,
  isPassive: boolean,
  isPrivate = false,
): Promise<LegalCaseDetail> {
  return (await send<{ case: LegalCaseDetail }>(`${areaPath(isPrivate)}/cases/${id}`, "PATCH", { isPassive })).case;
}

export function previewLegalCaseImport(file: File): Promise<LegalCasePreview> {
  const body = new FormData();
  body.append("file", file);
  return apiFetch<LegalCasePreview>(`${BASE}/cases/import/preview`, { method: "POST", body });
}

export function importLegalCases(rows: LegalCaseImportRow[]): Promise<{ count: number; skipped: number }> {
  return send("/cases/import", "POST", { rows });
}

export async function deleteLegalCase(id: number, isPrivate = false): Promise<void> {
  await send(`${areaPath(isPrivate)}/cases/${id}`, "DELETE");
}

/** Alt kayıt ekler (recordId boş) ya da günceller; güncel dosyayı döndürür */
export async function saveLegalRecord<K extends LegalRecordKind>(
  kind: K,
  caseId: number,
  recordId: number | null,
  input: LegalRecordInputs[K],
  isPrivate = false,
): Promise<LegalCaseDetail> {
  const path = areaPath(isPrivate) + (recordId ? `/${kind}/${recordId}` : `/cases/${caseId}/${kind}`);
  return (await send<{ case: LegalCaseDetail }>(path, recordId ? "PUT" : "POST", input)).case;
}

export async function deleteLegalRecord(
  kind: LegalRecordKind | "documents",
  id: number,
  isPrivate = false,
): Promise<LegalCaseDetail> {
  return (await send<{ case: LegalCaseDetail }>(`${areaPath(isPrivate)}/${kind}/${id}`, "DELETE")).case;
}

export async function uploadLegalDocument(
  caseId: number,
  type: LegalDocumentType,
  file: File,
  isPrivate = false,
): Promise<LegalCaseDetail> {
  const form = new FormData();
  form.append("file", file);
  const data = await apiFetch<{ case: LegalCaseDetail }>(`${BASE}${areaPath(isPrivate)}/cases/${caseId}/documents/${type}`, {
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
export async function openLegalDocument(document: LegalDocument, isPrivate = false): Promise<void> {
  const blob = await fetchLegalBlob(`${areaPath(isPrivate)}/documents/${document.id}/file`, "Dosya açılamadı.");
  saveBlob(blob, document.fileName, blob.type === "application/pdf" || blob.type.startsWith("image/"));
}

/** Ekrandaki süzülmüş liste, aynı sırayla */
export async function downloadLegalExcel(ids: number[]): Promise<void> {
  const blob = await fetchLegalBlob("/cases/export", "Excel indirilemedi.", { ids });
  saveBlob(blob, `hukuk-dosyalari-${todayString()}.xlsx`, false);
}
