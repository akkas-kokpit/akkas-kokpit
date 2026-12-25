import { saveBlob } from "@/app/(dashboard)/_components/visitors/visitor-day-data";
import {
  OFFER_STATUS_LABELS,
  priceUnitLabel,
  typeNameWithPeriod,
  type OfferListItem,
} from "@/lib/offers";

// ---------------------------------------------------------------
// Teklif listesi (Excel): ay sonu kontrolü için. Ekranda süzülen teklifler,
// ekrandaki sırayla; her teklif bir satır, başlık satırı sabit ve süzgeçli.
// ---------------------------------------------------------------

const C = {
  navy: "FF0B3F4C",
  zebra: "FFF5F9FA",
  line: "FFD3DEE2",
  muted: "FF5B6B70",
  white: "FFFFFFFF",
};

/** Durum hücresi renkleri (ekrandaki rozetlerle aynı anlam) */
const STATUS_FILL: Record<OfferListItem["status"], string> = {
  PREPARED: "FFE2E8F0",
  SENT: "FFE0F2FE",
  CONTRACTED: "FFD1FAE5",
};

const COLUMNS: { header: string; width: number }[] = [
  { header: "Teklif no", width: 17 },
  { header: "Tarih", width: 12 },
  { header: "Firma", width: 62 },
  { header: "İlgili kişi", width: 24 },
  { header: "Telefon", width: 17 },
  { header: "E-posta", width: 30 },
  { header: "Alan", width: 14 },
  { header: "Teklif türü", width: 30 },
  { header: "Tutar (KDV hariç, TL)", width: 25 },
  { header: "Dönem", width: 13 },
  { header: "Hazırlayan", width: 25 },
  { header: "Durum", width: 17 },
  { header: "Sözleşme", width: 22 },
];
const PRICE_COLUMN = 9;
const STATUS_COLUMN = 12;
/** Ortalanan kısa sütunlar: Tarih, Alan, Dönem, Durum */
const CENTER_COLUMNS = new Set([2, 7, 10, 12]);

/** Hücre hizası: kenardan bir boşluk içeride, tutar sağda, kısa sütunlar ortada */
function align(column: number) {
  if (column === PRICE_COLUMN) return { vertical: "middle" as const, horizontal: "right" as const, indent: 1 };
  if (CENTER_COLUMNS.has(column)) return { vertical: "middle" as const, horizontal: "center" as const };
  return { vertical: "middle" as const, horizontal: "left" as const, indent: 1 };
}

/** "2026-12-18" → Excel tarihi (saat dilimi kaymasın diye UTC öğlen) */
function excelDate(value: string): Date {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12));
}

/**
 * Teklifleri Excel (.xlsx) olarak indirir.
 * title: sayfanın başlığı ve dosya adı ("Teklifler – Aralık 2026 – Çınar Recep").
 */
export async function downloadOffersExcel(offers: OfferListItem[], title: string) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Akkaş Kokpit";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Teklifler", {
    views: [{ state: "frozen", ySplit: 3, showGridLines: false }],
    pageSetup: {
      orientation: "landscape",
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: "3:3",
    },
  });
  sheet.columns = COLUMNS.map((column) => ({ width: column.width }));

  // 1. satır: başlık, 2. satır: özet
  sheet.mergeCells(1, 1, 1, COLUMNS.length);
  const titleCell = sheet.getCell(1, 1);
  titleCell.value = title;
  titleCell.font = { bold: true, size: 13, color: { argb: C.navy } };
  sheet.getRow(1).height = 22;

  const counts = (status: OfferListItem["status"]) => offers.filter((item) => item.status === status).length;
  sheet.mergeCells(2, 1, 2, COLUMNS.length);
  const summary = sheet.getCell(2, 1);
  summary.value =
    `${offers.length} teklif · ${counts("PREPARED")} hazırlandı · ${counts("SENT")} gönderildi · ` +
    `${counts("CONTRACTED")} sözleşme yapıldı · Oluşturma: ${new Date().toLocaleString("tr-TR")}`;
  summary.font = { size: 9, color: { argb: C.muted } };

  // 3. satır: sütun başlıkları
  const header = sheet.getRow(3);
  COLUMNS.forEach((column, index) => {
    const cell = header.getCell(index + 1);
    cell.value = column.header;
    cell.font = { bold: true, color: { argb: C.white } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.navy } };
    cell.alignment = align(index + 1);
    cell.border = { left: { style: "thin", color: { argb: C.white } } };
  });
  header.height = 22;

  offers.forEach((item, index) => {
    const row = sheet.addRow([
      item.usesNumber ? item.number : "–",
      excelDate(item.offerDate),
      item.customerName,
      item.contactName ?? "",
      item.contactPhone ?? "",
      item.contactEmail ?? "",
      item.areaName,
      typeNameWithPeriod(item.typeName, item.paymentPeriod),
      item.totalPrice ?? item.price,
      priceUnitLabel(item.priceUnit, item.paymentPeriod),
      item.createdBy.name,
      OFFER_STATUS_LABELS[item.status],
      item.contractLabel ?? "",
    ]);
    row.getCell(2).numFmt = "dd.mm.yyyy";
    row.getCell(PRICE_COLUMN).numFmt = "#,##0";
    row.height = 19;
    row.eachCell({ includeEmpty: true }, (cell, column) => {
      // Sütunlar birbirine karışmasın: ince dikey çizgi ve kenar boşluğu
      const line = { style: "thin" as const, color: { argb: C.line } };
      cell.border = { top: line, bottom: line, left: line, right: line };
      cell.alignment = align(column);
      if (index % 2 === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.zebra } };
    });
    row.getCell(STATUS_COLUMN).fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: STATUS_FILL[item.status] },
    };
  });

  sheet.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: COLUMNS.length } };

  const buffer = await workbook.xlsx.writeBuffer();
  saveBlob(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `${title.replace(/[\\/:*?"<>|]/g, "-")}.xlsx`,
  );
}
