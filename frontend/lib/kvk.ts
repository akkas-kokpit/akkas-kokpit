import { apiFetch } from "@/lib/api";

/** KVK Yönetim Paneli (backend: /api/kvk). İzin: "kvk:manage". */

export type KvkTracking = "MONTHLY" | "PERIODIC" | "YEARLY" | "YEARLY_NEW";
export type KvkBilling = "OK" | "WAITING" | "PROBLEM";
export type KvkDocument = "NONE" | "COPY" | "ORIGINAL";

export type KvkExpert = { id: number; name: string; isActive: boolean };

export type KvkRenewal = {
  /** Sıradaki bitiş ya da yenileme günü */
  date: string | null;
  /** Geçmişse eksi */
  daysLeft: number | null;
  /** written: yazılı · calculated: tarih + süreden · rolled: otomatik uzadı */
  source: "written" | "calculated" | "rolled" | null;
};

export type KvkFirm = {
  id: number;
  expertId: number | null;
  name: string;
  shortName: string | null;
  displayName: string;
  customerId: number | null;
  status: "ACTIVE" | "ENDED";
  tracking: KvkTracking;
  billing: KvkBilling;
  notStarted: boolean;
  inAudit: boolean;
  mustVisitMonthly: boolean;
  startYear: number | null;
  returning: boolean;
  consultingDocument: KvkDocument;
  prokvkDocument: KvkDocument;
  contractDate: string | null;
  endDate: string | null;
  durationMonths: number | null;
  autoRenew: boolean | null;
  currentFee: string | null;
  renewal: KvkRenewal;
};

export type KvkFirmYear = {
  year: number;
  fee: string | null;
  training: string | null;
  /** Ücretin faturası kesildi (Excel'deki sarı hücre); null: bilinmiyor */
  feeInvoiced?: boolean | null;
};
export type KvkNote = {
  id: number;
  text: string;
  createdAt: string;
  author: string | null;
};

export type KvkFirmDetail = KvkFirm & {
  endedAt: string | null;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  description: string | null;
  signedBy: string | null;
  consultingNo: string | null;
  contractDateText: string | null;
  /** Yalnız danışmanlık sözleşmesinin uzaması (autoRenew ikisinin birleşimi) */
  consultingAutoRenew: boolean | null;
  prokvkNo: string | null;
  prokvkOpenedAt: string | null;
  prokvkNote: string | null;
  prokvkMonths: number | null;
  prokvkAutoRenew: boolean | null;
  prokvkCpi: boolean | null;
  salesperson: string | null;
  meetingBy: string | null;
  visitedBy: string | null;
  offerText: string | null;
  currentFeeInvoiced: boolean | null;
  auditFee: string | null;
  auditCount: number | null;
  expertHistory: string | null;
  verbisRegistered: boolean | null;
  customer: {
    id: number;
    name: string;
    units: string[];
    address1: string | null;
    district: string | null;
    city: string | null;
    taxOffice: string | null;
    taxNumber: string | null;
    isActive: boolean;
  } | null;
  years: KvkFirmYear[];
  notes: KvkNote[];
  logs: KvkNote[];
};

/** "Tüm liste" satırı: firmanın bütün alanları, notların yalnız metni */
export type KvkSheetFirm = Omit<
  KvkFirmDetail,
  "customer" | "logs" | "notes"
> & {
  notes: string[];
};

/** Düzenlenebilen alanlar; gönderilmeyen alana dokunulmaz */
export type KvkFirmInput = Partial<
  Omit<
    KvkFirmDetail,
    | "id"
    | "expertId"
    | "displayName"
    | "renewal"
    | "endedAt"
    | "consultingAutoRenew"
    | "contractDateText"
    | "customer"
    | "notes"
    | "logs"
  >
>;

export type KvkOverview = {
  today: string;
  experts: KvkExpert[];
  firms: KvkFirm[];
};

export type KvkCustomer = {
  id: number;
  name: string;
  units: string[];
  district: string | null;
  city: string | null;
  /** Başka bir KVK firmasına bağlı */
  inList: boolean;
};

export type KvkImportResult = {
  total: number;
  created: number;
  skipped: number;
  /** Listede olup yalnız fatura işareti tamamlanacak firmalar */
  invoiceMarks: number;
  linked: number;
  newExperts: string[];
  warnings: string[];
  firms: { name: string; expert: string | null; customer: string | null }[];
};

const send = <T>(path: string, method: string, body?: unknown) =>
  apiFetch<T>(`/kvk${path}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

type FirmResult = { firm: KvkFirmDetail };

export const fetchKvkOverview = () => apiFetch<KvkOverview>("/kvk");

export const fetchKvkFirm = async (id: number) =>
  (await apiFetch<FirmResult>(`/kvk/firms/${id}`)).firm;

export const fetchKvkSheet = async () =>
  (await apiFetch<{ firms: KvkSheetFirm[] }>("/kvk/firms")).firms;

export const createKvkFirm = async (input: {
  name: string;
  shortName: string | null;
  expertId: number | null;
  customerId: number | null;
}) => (await send<FirmResult>("/firms", "POST", input)).firm;

export const updateKvkFirm = async (id: number, input: KvkFirmInput) =>
  (await send<FirmResult>(`/firms/${id}`, "PATCH", input)).firm;

export const moveKvkFirms = (firmIds: number[], expertId: number | null) =>
  send<{ moved: number }>("/firms/move", "POST", { firmIds, expertId });

export const addKvkNote = async (id: number, text: string) =>
  (await send<FirmResult>(`/firms/${id}/notes`, "POST", { text })).firm;

export const deleteKvkNote = async (id: number) =>
  (await send<FirmResult>(`/notes/${id}`, "DELETE")).firm;

export const createKvkExpert = async (name: string) =>
  (await send<{ expert: KvkExpert }>("/experts", "POST", { name })).expert;

export const updateKvkExpert = async (
  id: number,
  input: { name?: string; isActive?: boolean },
) =>
  (await send<{ expert: KvkExpert }>(`/experts/${id}`, "PATCH", input)).expert;

export const searchKvkCustomers = async (query: string) =>
  (
    await apiFetch<{ customers: KvkCustomer[] }>(
      `/kvk/customers?ara=${encodeURIComponent(query)}`,
    )
  ).customers;

/** preview: hiçbir şey yazılmaz, ne olacağı döner */
export function importKvkExcel(file: File, preview: boolean) {
  const body = new FormData();
  body.append("file", file);
  return apiFetch<KvkImportResult>(
    `/kvk/import${preview ? "?onizleme=1" : ""}`,
    { method: "POST", body },
  );
}
