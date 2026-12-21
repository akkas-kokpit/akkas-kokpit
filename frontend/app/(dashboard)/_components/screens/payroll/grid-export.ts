import { formatAmount } from "@/lib/payroll";

import type { GridColumn } from "./data-grid";

/** Tablo sütunlarını yazdırma ve Excel için metne / sayıya çevirir */

function cell<T>(column: GridColumn<T>, row: T): string {
  const value = column.value(row);
  if (value === null || value === undefined) return "";
  if (typeof value === "number" && column.numeric === "money") return value === 0 ? "" : formatAmount(String(value));
  return String(value);
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/** Yatay A4'te yazdırılacak sayfayı yeni pencerede açar */
export function printGrid<T>(title: string, columns: GridColumn<T>[], rows: T[]) {
  const head = columns.map((c) => `<th>${escapeHtml(c.label)}</th>`).join("");
  const body = rows
    .map((row) => `<tr>${columns.map((c) => `<td class="${c.align === "right" ? "r" : ""}">${escapeHtml(cell(c, row))}</td>`).join("")}</tr>`)
    .join("");
  const html = `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>@page{size:A4 landscape;margin:8mm}body{font:8px/1.3 system-ui,Segoe UI,Arial,sans-serif;color:#111}
h1{font-size:12px;margin:0 0 6px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:2px 3px;white-space:nowrap}
th{background:#eef5f6;text-align:left}.r{text-align:right;font-variant-numeric:tabular-nums}</style></head><body>
<h1>${escapeHtml(title)}</h1>
<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
<script>window.onload=function(){window.print()}</script></body></html>`;
  const win = window.open("", "_blank", "width=1200,height=800");
  if (!win) return;
  win.document.write(html);
  win.document.close();
}

/** Excel dosyası indirir; tutarlar sayı olarak, #.##0,00 biçiminde */
export async function downloadGridExcel<T>(fileName: string, sheetName: string, columns: GridColumn<T>[], rows: T[], frozenColumns = 2) {
  // Kütüphane büyük; yalnızca Excel'e aktar'a basılınca yüklenir
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName.slice(0, 31), { views: [{ state: "frozen", ySplit: 1, xSplit: frozenColumns }] });
  sheet.columns = columns.map((column) => ({ header: column.label, width: Math.max(10, Math.min(30, column.label.length + 4)) }));
  sheet.getRow(1).font = { bold: true };
  for (const row of rows) sheet.addRow(columns.map((column) => column.value(row)));
  columns.forEach((column, index) => {
    if (column.numeric === "money") sheet.getColumn(index + 1).numFmt = "#,##0.00";
  });
  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
