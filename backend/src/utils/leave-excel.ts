import ExcelJS from "exceljs";

/** İzin durumu raporunun bir satırı (bir çalışan) */
export type LeaveReportRow = {
  name: string;
  email: string;
  teams: string;
  startDate: string | null;
  serviceYears: number | null;
  openingDate: string | null;
  openingDays: number | null;
  entitled: number | null;
  used: number;
  planned: number;
  pending: number;
  remaining: number | null;
  available: number | null;
  nextAnniversary: string | null;
  /** Mazeret nedeni → kalan hak (gün) */
  excuses: Record<string, number>;
};

const EXCUSE_COLUMNS: { key: string; header: string }[] = [
  { key: "MARRIAGE", header: "Evlilik (kalan)" },
  { key: "DEATH", header: "Yakın vefatı (kalan)" },
  { key: "PATERNITY", header: "Babalık (kalan)" },
  { key: "ADOPTION", header: "Evlat edinme (kalan)" },
  { key: "CHILD_CARE", header: "Engelli / süreğen hast. çocuk (bu yıl kalan)" },
];

/** "2026-11-19" → "19.11.2026" */
function trDate(value: string | null): string {
  if (!value) return "";
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}.${month}.${year}`;
}

/**
 * İzin durumu raporu (.xlsx): her çalışan için yıllık izin bakiyesi ve
 * kanuni mazeret hakları. İkinci sayfada sütunların açıklaması var.
 */
export async function buildLeaveExcel(
  rows: LeaveReportRow[],
  today: string,
  /** false → mazeret sütunları rapora eklenmez (hassas bilgi yetkisi yok) */
  includeExcuses = true,
): Promise<Buffer> {
  const excuseColumns = includeExcuses ? EXCUSE_COLUMNS : [];
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Akkaş Kokpit";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("İzin durumu", {
    views: [{ state: "frozen", xSplit: 1, ySplit: 1 }],
  });

  sheet.columns = [
    { header: "Ad Soyad", key: "name", width: 26 },
    { header: "E-posta", key: "email", width: 28 },
    { header: "Ekip", key: "teams", width: 22 },
    { header: "İşe başlama", key: "startDate", width: 13 },
    { header: "Kıdem (yıl)", key: "serviceYears", width: 11 },
    { header: "Devir tarihi", key: "openingDate", width: 13 },
    { header: "Devir (gün)", key: "openingDays", width: 11 },
    { header: "Eklenen hak", key: "entitled", width: 12 },
    { header: "Kullanılan", key: "used", width: 11 },
    { header: "Planlanan", key: "planned", width: 11 },
    { header: "Onay bekleyen", key: "pending", width: 13 },
    { header: "Kalan", key: "remaining", width: 10 },
    { header: "Kullanılabilir", key: "available", width: 13 },
    { header: "Sonraki yıldönümü", key: "nextAnniversary", width: 17 },
    ...excuseColumns.map((column) => ({ header: column.header, key: column.key, width: 16 })),
  ];

  for (const row of rows) {
    sheet.addRow({
      name: row.name,
      email: row.email,
      teams: row.teams,
      startDate: trDate(row.startDate),
      serviceYears: row.serviceYears ?? "",
      openingDate: row.openingDate ? trDate(row.openingDate) : "Girilmedi",
      openingDays: row.openingDays ?? "",
      entitled: row.entitled ?? "",
      used: row.used,
      planned: row.planned,
      pending: row.pending,
      remaining: row.remaining ?? "",
      available: row.available ?? "",
      nextAnniversary: trDate(row.nextAnniversary),
      ...Object.fromEntries(excuseColumns.map((column) => [column.key, row.excuses[column.key] ?? ""])),
    });
  }

  // Başlık satırı
  const header = sheet.getRow(1);
  header.height = 30;
  header.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
    cell.alignment = { vertical: "middle", wrapText: true };
  });
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columnCount } };

  // Sayılar: yarım gün görünsün; eksi kalan kırmızı
  for (let index = 2; index <= sheet.rowCount; index++) {
    const row = sheet.getRow(index);
    row.eachCell((cell) => {
      if (typeof cell.value === "number") cell.numFmt = "0.##";
    });
    const remaining = row.getCell("remaining");
    if (typeof remaining.value === "number" && remaining.value < 0) {
      remaining.font = { bold: true, color: { argb: "FFDC2626" } };
    }
    const opening = row.getCell("openingDate");
    if (opening.value === "Girilmedi") {
      opening.font = { italic: true, color: { argb: "FFB45309" } };
    }
  }

  // Açıklama sayfası
  const notes = workbook.addWorksheet("Açıklama");
  notes.columns = [
    { header: "Sütun", key: "column", width: 26 },
    { header: "Anlamı", key: "meaning", width: 100 },
  ];
  const meanings: [string, string][] = [
    ["Rapor tarihi", trDate(today)],
    ["Devir tarihi / Devir (gün)", "İK'nın girdiği kalan izin ve hangi tarih itibarıyla girildiği. \"Girilmedi\" ise kalan izin hesaplanmaz."],
    ["Eklenen hak", "Devir tarihinden sonraki işe giriş yıldönümlerinde eklenen kanuni hak (İş Kanunu md. 53)."],
    ["Kullanılan", "Günü geçmiş ve gün sonu PDKS kontrolünden geçmiş, yıllık izinden düşülen izinler."],
    ["Planlanan", "Onaylı ama günü henüz gelmemiş yıllık izinler."],
    ["Onay bekleyen", "Yıllık izinden düşülecek, henüz onaylanmamış talepler."],
    ["Kalan", "Devir + eklenen hak − kullanılan."],
    ["Kullanılabilir", "Kalan − planlanan. Yeni talepte bu sayıya bakılır."],
    [
      "Mazeret sütunları",
      includeExcuses
        ? "Kanuni ücretli mazeret izinlerinde bugün itibarıyla kalan hak (İş Kanunu Ek Madde 2). Yıllık izinden düşmez."
        : "Mazeret hakları hassas bilgi olduğu için bu raporda yok (kişi kartı hassas bilgi yetkisi gerekir).",
    ],
  ];
  meanings.forEach(([column, meaning]) => notes.addRow({ column, meaning }));
  notes.getRow(1).font = { bold: true };
  notes.getColumn("meaning").alignment = { wrapText: true, vertical: "top" };

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer as ArrayBuffer);
}
