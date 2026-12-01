import { apiFetch } from "@/lib/api";

/**
 * Cari Borçlar: DİA bakiye Excel'i ve firmaların borç listesi.
 * Kurallar: backend/src/services/receivable-import.service.ts
 */

export type ReceivableImportSummary = {
  id: number;
  fileName: string;
  excelRows: number;
  rowCount: number;
  matched: number;
  debtorCount: number;
  totalDebt: number;
  withMobile: number;
  createdAt: string;
  /** Terminalden yüklendiyse boş */
  createdBy: string | null;
};

export type ReceivableRow = {
  id: number;
  customerId: number | null;
  /** Kokpit'teki firma adı; eşleşmediyse boş */
  customerName: string | null;
  /** Yüklemeler arasında aynı firma + birim */
  firmKey: string;
  title: string;
  unit: string | null;
  code: string | null;
  taxNumber: string | null;
  phoneRaw: string | null;
  /** 905XXXXXXXXX */
  mobile: string | null;
  /** Artı: firma borçlu, eksi: alacaklı */
  balance: number;
  overdueAmount: number | null;
  /** YYYY-MM-DD */
  dueDate: string | null;
  overdueDays: number | null;
  /** Önceki yüklemedeki bakiye; önceki yükleme yoksa ya da firma orada yoksa null */
  previousBalance: number | null;
};

export type ReceivableList = {
  import: ReceivableImportSummary | null;
  previous: ReceivableImportSummary | null;
  rows: ReceivableRow[];
};

export type ReceivablePreviewRow = {
  row: number;
  title: string;
  customerName: string | null;
  unit: string | null;
  balance: number;
  phoneRaw: string | null;
  mobile: string | null;
  dueDate: string | null;
  overdueDays: number | null;
};

export type ReceivablePreview = {
  sheetName: string;
  headerRow: number;
  columns: { label: string; headers: string[] }[];
  missingColumns: string[];
  warnings: string[];
  counts: {
    excelRows: number;
    rows: number;
    debtors: number;
    creditors: number;
    zero: number;
    matched: number;
    unmatched: number;
    withMobile: number;
    landlineOnly: number;
    noPhone: number;
    skippedNoTitle: number;
    skippedNoAmount: number;
    emptyRows: number;
  };
  totalDebt: number;
  units: { name: string; count: number; total: number }[];
  top: ReceivablePreviewRow[];
  unmatched: ReceivablePreviewRow[];
  noMobile: ReceivablePreviewRow[];
  skippedRows: number[];
  listLimit: number;
  previous: { id: number; createdAt: string; totalDebt: number; debtorCount: number } | null;
};

export type ReceivableHistoryItem = {
  importId: number;
  importedAt: string;
  fileName: string;
  balance: number;
  overdueAmount: number | null;
  dueDate: string | null;
  overdueDays: number | null;
  mobile: string | null;
};

export function fetchReceivables(importId?: number) {
  return apiFetch<ReceivableList>(`/receivables${importId ? `?importId=${importId}` : ""}`);
}

export function fetchReceivableHistory(firmKey: string) {
  return apiFetch<{ history: ReceivableHistoryItem[] }>(
    `/receivables/history?firmKey=${encodeURIComponent(firmKey)}`,
  ).then((d) => d.history);
}

export function fetchReceivableImports() {
  return apiFetch<{ imports: ReceivableImportSummary[] }>("/receivables/imports").then((d) => d.imports);
}

function formOf(file: File) {
  const form = new FormData();
  form.append("file", file);
  return form;
}

export function previewReceivableImport(file: File) {
  return apiFetch<ReceivablePreview & { fileName: string }>("/receivables/import/preview", {
    method: "POST",
    body: formOf(file),
  });
}

export function applyReceivableImport(file: File) {
  return apiFetch<{ fileName: string; importId: number; preview: ReceivablePreview }>("/receivables/import", {
    method: "POST",
    body: formOf(file),
  });
}

/* ---------- Biçimlendirme ---------- */

const money = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 2 });
const moneyShort = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 });

export const formatMoney = (value: number) => money.format(value);
export const formatMoneyShort = (value: number) => moneyShort.format(value);

/** 905321234567 -> 0532 123 45 67 */
export function formatMobile(value: string) {
  const d = value.startsWith("90") ? value.slice(2) : value;
  return d.length === 10 ? `0${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6, 8)} ${d.slice(8)}` : value;
}

/** 2026-10-15 -> 15.10.2026 */
export function formatDate(value: string) {
  const [y, m, d] = value.split("-");
  return `${d}.${m}.${y}`;
}

export const formatDateTime = (value: string) =>
  new Date(value).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" });

/* ---------- Excel'e aktar ---------- */

/** Ekranda filtrelenmiş liste. Kapso'ya alıcı listesi hazırlamak için de kullanılır. */
export async function downloadReceivablesExcel(rows: ReceivableRow[], fileName: string): Promise<void> {
  // Kütüphane büyük; yalnızca butona basılınca yüklenir
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Cari Borçlar", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = [
    { header: "Ünvan", width: 48 },
    { header: "Kokpit firma adı", width: 40 },
    { header: "Birim", width: 14 },
    { header: "Cari kodu", width: 14 },
    { header: "Vergi no", width: 14 },
    { header: "Bakiye (TL)", width: 16, style: { numFmt: "#,##0.00" } },
    { header: "Önceki bakiye (TL)", width: 18, style: { numFmt: "#,##0.00" } },
    { header: "Vadesi geçen (TL)", width: 18, style: { numFmt: "#,##0.00" } },
    { header: "Vade tarihi", width: 13 },
    { header: "Gecikme (gün)", width: 13 },
    { header: "WhatsApp (cep)", width: 16 },
    { header: "Excel'deki telefon", width: 32 },
  ];
  sheet.getRow(1).font = { bold: true };
  for (const r of rows) {
    sheet.addRow([
      r.title,
      r.customerName ?? "",
      r.unit ?? "",
      r.code ?? "",
      r.taxNumber ?? "",
      r.balance,
      r.previousBalance ?? "",
      r.overdueAmount ?? "",
      r.dueDate ? formatDate(r.dueDate) : "",
      r.overdueDays ?? "",
      r.mobile ?? "",
      r.phoneRaw ?? "",
    ]);
  }
  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
