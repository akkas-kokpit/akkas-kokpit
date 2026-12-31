import { MONTH_NAMES, type TimesheetChart } from "@/lib/payroll";

/**
 * Aylık puantaj cetveli (Excel): firmanın PDKS cetveli düzeni. Satırda kişi, 1-31
 * sütunlarında ÇSYS'den gelen gün kodu, sağda formüllü toplamlar. Kodlar dosyada
 * elle değiştirilirse toplamlar ve renkler kendiliğinden güncellenir.
 */
const LEGEND =
  "Sayı = çalışılan net saat (ÇSYS, molalar düşülmüş) · İ = yıllık/ücretli izin · Ü = ücretsiz izin · R = raporlu · T = hafta tatili · RT = resmi tatil · D = devamsız";
const WEEKDAYS = ["Pz", "Pt", "Sa", "Ça", "Pe", "Cu", "Ct"];
const COLORS: Record<string, string> = { İ: "FFDDEBF7", Ü: "FFFCE4D6", R: "FFFFF2CC", T: "FFEDEDED", RT: "FFE2D9F3", D: "FFF8CBAD" };

const colName = (index: number) => {
  let n = index;
  let name = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    name = String.fromCharCode(65 + r) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
};

export async function downloadTimesheetChart(chart: TimesheetChart) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Akkaş Kokpit";
  const sheet = workbook.addWorksheet("Puantaj");
  const dayCol = (day: number) => 3 + day; // D = 1. gün
  const first = colName(dayCol(1));
  const last = colName(dayCol(31));
  const sumCols = ["Çalışılan", "Toplam saat", "İzin", "Rapor", "Tatil", "Devamsız", "Ücretli gün"];

  sheet.getColumn(1).width = 5;
  sheet.getColumn(2).width = 26;
  sheet.getColumn(3).width = 16;
  for (let day = 1; day <= 31; day += 1) sheet.getColumn(dayCol(day)).width = 3.6;
  for (let day = 1; day <= 31; day += 1) sheet.getColumn(dayCol(day)).width = 4.6;
  for (let i = 1; i <= sumCols.length; i += 1) sheet.getColumn(dayCol(31) + i).width = 11;

  sheet.getCell("A1").value = `AYLIK PUANTAJ CETVELİ — ${MONTH_NAMES[chart.month - 1]} ${chart.year}`;
  sheet.getCell("A1").font = { bold: true, size: 13 };
  sheet.getCell("A2").value = LEGEND;
  sheet.getCell("A2").font = { size: 9, color: { argb: "FF595959" } };
  const generated = new Date(chart.generatedAt).toLocaleString("tr-TR");
  sheet.getCell(`${colName(dayCol(31) + 1)}1`).value = `ÇSYS'den: ${generated}`;
  sheet.getCell(`${colName(dayCol(31) + 1)}1`).font = { size: 9, color: { argb: "FF7F7F7F" } };

  // 3. satır: haftanın günü (hafta sonu gri)
  const weekRow = sheet.getRow(3);
  const head = sheet.getRow(4);
  ["Sıra", "Ad Soyad", "Departman"].forEach((label, i) => (head.getCell(i + 1).value = label));
  for (let day = 1; day <= 31; day += 1) {
    const cell = head.getCell(dayCol(day));
    cell.value = String(day);
    if (day <= chart.daysInMonth) {
      const weekday = new Date(Date.UTC(chart.year, chart.month - 1, day)).getUTCDay();
      const w = weekRow.getCell(dayCol(day));
      w.value = WEEKDAYS[weekday];
      w.font = { size: 8, color: { argb: "FF7F7F7F" } };
      w.alignment = { horizontal: "center" };
      if (weekday === 0 || weekday === 6) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9D9D9" } };
    } else {
      cell.font = { color: { argb: "FFBFBFBF" } };
    }
  }
  sumCols.forEach((label, i) => (head.getCell(dayCol(31) + 1 + i).value = label));
  head.eachCell((cell) => {
    cell.font = { ...(cell.font ?? {}), bold: true };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = { bottom: { style: "thin", color: { argb: "FF7F7F7F" } } };
  });

  chart.rows.forEach((row, index) => {
    const r = 5 + index;
    const line = sheet.getRow(r);
    line.getCell(1).value = index + 1;
    line.getCell(2).value = row.name;
    line.getCell(3).value = row.department ?? "";
    row.codes.forEach((code, i) => {
      const cell = line.getCell(dayCol(i + 1));
      cell.value = code === "" ? null : code;
      cell.alignment = { horizontal: "center" };
    });
    const range = `${first}${r}:${last}${r}`;
    const [w, saat, iz, rap, tat, dev, ucr] = sumCols.map((_, i) => colName(dayCol(31) + 1 + i));
    // Çalışılan gün: saat yazan günler (ÇSYS dışı kişide X)
    line.getCell(`${w}`).value = { formula: `COUNT(${range})+COUNTIF(${range},"X")` };
    line.getCell(`${saat}`).value = { formula: `SUM(${range})` };
    line.getCell(`${iz}`).value = { formula: `COUNTIF(${range},"İ")+COUNTIF(${range},"Ü")` };
    line.getCell(`${rap}`).value = { formula: `COUNTIF(${range},"R")` };
    line.getCell(`${tat}`).value = { formula: `COUNTIF(${range},"T")+COUNTIF(${range},"RT")` };
    line.getCell(`${dev}`).value = { formula: `COUNTIF(${range},"D")` };
    line.getCell(`${ucr}`).value = { formula: `${w}${r}+COUNTIF(${range},"İ")+COUNTIF(${range},"R")+${tat}${r}` };
  });

  // Kod renkleri: kod elle değiştirilince renk de değişir
  if (chart.rows.length > 0) {
    const ref = `${first}5:${last}${4 + chart.rows.length}`;
    sheet.addConditionalFormatting({
      ref,
      rules: Object.entries(COLORS).map(([code, argb], priority) => ({
        type: "cellIs" as const,
        operator: "equal" as const,
        formulae: [`"${code}"`],
        priority: priority + 1,
        style: { fill: { type: "pattern" as const, pattern: "solid" as const, bgColor: { argb } } },
      })),
    });
  }

  sheet.views = [{ state: "frozen", xSplit: 3, ySplit: 4 }];
  sheet.pageSetup = { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "4:4" };

  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `aylik-puantaj-cetveli-${chart.year}-${String(chart.month).padStart(2, "0")}.xlsx`;
  link.click();
  URL.revokeObjectURL(url);
}
