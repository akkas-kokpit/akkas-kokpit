import { apiFetch } from "@/lib/api";

/**
 * Cari Aktarımı: muhasebeden gelen cari listesini (Excel) yükler.
 * Önce önizleme (veritabanına yazmaz), onaylanınca aynı dosya yeniden gönderilir.
 * Kurallar: backend/src/services/customer-import.service.ts
 */

export type CustomerImportPreview = {
  fileName: string;
  sheetName: string;
  counts: {
    excelRows: number;
    newFirms: number;
    updatedFirms: number;
    addedUnits: number;
    unchanged: number;
    review: number;
    userMerges: number;
    inFileMergedRows: number;
    skippedNoTitle: number;
    emptyRows: number;
    /** Cari Kart Kodu ile bulunan firma (eski yüklemelerin geçmişinde yok) */
    codeMatched?: number;
    /** Kaydedilen / değişen cari kodu */
    newCodes?: number;
    /** Cari Kart Kodu boş, yüklenmeyen satır */
    noCode?: number;
  };
  units: { name: string; rowCount: number; isNew: boolean }[];
  newFirms: {
    rows: number[];
    title: string;
    units: string[];
    taxNumber: string | null;
    district: string | null;
    city: string | null;
    review: boolean;
    sameNumberFirms: string[];
  }[];
  updatedFirms: {
    firmId: number;
    name: string;
    excelTitle: string;
    rows: number[];
    currentUnits: string[];
    addedUnits: string[];
    filledFields: string[];
    reactivated: boolean;
    reason: string;
    review: boolean;
  }[];
  unchangedFirms: { firmId: number; name: string; units: string[]; rows: number[] }[];
  review: { rows: number[]; title: string; note: string }[];
  userMerges: {
    userFirmId: number;
    userFirmName: string;
    createdBy: string | null;
    intoName: string;
    intoIsNew: boolean;
  }[];
  skippedRows: number[];
  /** Cari Kart Kodu boş satırlar: yüklenmez */
  noCodeRows?: { row: number; title: string }[];
  /** Listelerde en fazla bu kadar satır gelir; sayılar her zaman tamdır */
  listLimit: number;
};

export type CustomerImportResult = {
  created: number;
  updated: number;
  addedUnits: number;
  reactivated: number;
  unchanged: number;
  mergedUserFirms: number;
};

function formOf(file: File) {
  const form = new FormData();
  form.append("file", file);
  return form;
}

export function previewCustomerImport(file: File) {
  return apiFetch<CustomerImportPreview>("/customers/import/preview", {
    method: "POST",
    body: formOf(file),
  });
}

export function applyCustomerImport(file: File) {
  return apiFetch<{ fileName: string; importId: number; result: CustomerImportResult }>("/customers/import", {
    method: "POST",
    body: formOf(file),
  });
}

/* ---------- Geçmiş ---------- */

export type CustomerImportSummary = {
  id: number;
  fileName: string;
  excelRows: number;
  created: number;
  updated: number;
  addedUnits: number;
  reactivated: number;
  unchanged: number;
  mergedUserFirms: number;
  createdAt: string;
  /** Terminalden yüklendiyse boş */
  createdBy: string | null;
};

/** Eski kayıtlar (önizleme saklanmadan önce): sadece eklenen / güncellenen listesi */
export type CustomerImportLegacyDetails = {
  created: { id: number; name: string; units: string[] }[];
  updated: { id: number; name: string; addedUnits: string[]; filledFields: string[]; reactivated: boolean }[];
  userMerges: { userFirmName: string; intoName: string }[];
};

export type CustomerImportDetail = CustomerImportSummary & {
  sheetName: string | null;
  /** version 2: yükleme anındaki önizlemenin aynısı */
  details:
    | { version: 2; preview: Omit<CustomerImportPreview, "fileName">; createdFirms: { id: number; name: string; units: string[] }[] }
    | CustomerImportLegacyDetails;
};

export function fetchCustomerImports() {
  return apiFetch<{ imports: CustomerImportSummary[] }>("/customers/import/history").then((d) => d.imports);
}

export function fetchCustomerImport(id: number) {
  return apiFetch<{ import: CustomerImportDetail }>(`/customers/import/history/${id}`).then((d) => d.import);
}
