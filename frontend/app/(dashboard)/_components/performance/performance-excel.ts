import type { Workbook, Worksheet } from "exceljs";

import { saveBlob } from "@/app/(dashboard)/_components/visitors/visitor-day-data";
import {
  REVIEW_TYPE_SHORT,
  bandOf,
  fetchActivity,
  fetchEmployeeDetail,
  fetchGoals,
  type Activity,
  type Dashboard,
  type EmployeeDetail,
} from "@/lib/performance";

// ---------------------------------------------------------------
// Performans karnesi Excel çıktıları
// - Kişi karnesi: çalışan kendi karnesini, yönetici ekibindeki kişiyi indirir
// - Ekip listesi: yöneticinin gördüğü herkesin karnesi + ortak KPI puanları
// Veri ekrandakiyle aynı uçlardan gelir; kişi neyi görebiliyorsa o iner.
// ---------------------------------------------------------------

const C = {
  navy: "FF0B3F4C",
  navySoft: "FFE6F2F5",
  zebra: "FFF5F9FA",
  line: "FFD3DEE2",
  text: "FF1A2B30",
  muted: "FF5B6B70",
  white: "FFFFFFFF",
};

/** Puan bandının Excel renkleri (ekrandaki skala) */
const BAND_FILL: Record<string, { fg: string; bg: string }> = {
  Mükemmel: { fg: "FF047857", bg: "FFD1FAE5" },
  "Çok iyi": { fg: "FF0F766E", bg: "FFCCFBF1" },
  İyi: { fg: "FF0369A1", bg: "FFE0F2FE" },
  Geliştirilmeli: { fg: "FFB45309", bg: "FFFEF3C7" },
  Yetersiz: { fg: "FFB91C1C", bg: "FFFEE2E2" },
};

type Value = string | number | null;

const score = (value: number | null) => (value === null ? null : Math.round(value * 10) / 10);
const bandLabel = (value: number | null) => (value === null ? "Puan yok" : bandOf(value).label);

/** Dosya adında yalnızca harf, rakam, boşluk ve . _ - kalır */
const safeName = (text: string) =>
  text
    .replace(/[^\p{L}\p{N} ._-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

async function newWorkbook() {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Akkaş Kokpit";
  workbook.created = new Date();
  return workbook;
}

async function save(workbook: Workbook, fileName: string) {
  const buffer = await workbook.xlsx.writeBuffer();
  saveBlob(
    new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    `${safeName(fileName)}.xlsx`,
  );
}

/** Koyu başlık bandı: başlık ve alt satır */
function header(sheet: Worksheet, lastCol: string, title: string, subtitle: string) {
  sheet.mergeCells(`A1:${lastCol}1`);
  sheet.mergeCells(`A2:${lastCol}2`);
  const t = sheet.getCell("A1");
  t.value = title;
  t.font = { bold: true, size: 15, color: { argb: C.white } };
  const s = sheet.getCell("A2");
  s.value = subtitle;
  s.font = { size: 10, color: { argb: "FFCFE8EE" } };
  for (const row of [1, 2]) {
    sheet.getRow(row).height = row === 1 ? 28 : 18;
    for (let col = 1; col <= sheet.columnCount; col += 1) {
      sheet.getRow(row).getCell(col).fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.navy } };
    }
    sheet.getRow(row).getCell(1).alignment = { vertical: "middle", indent: 1 };
  }
}

/** Bölüm başlığı satırı; sonraki boş satırın numarasını döner */
function section(sheet: Worksheet, rowNumber: number, lastCol: string, text: string) {
  sheet.mergeCells(`A${rowNumber}:${lastCol}${rowNumber}`);
  const cell = sheet.getCell(`A${rowNumber}`);
  cell.value = text;
  cell.font = { bold: true, size: 12, color: { argb: C.navy } };
  cell.border = { bottom: { style: "medium", color: { argb: C.navy } } };
  sheet.getRow(rowNumber).height = 22;
  return rowNumber + 1;
}

/** Tablo: başlık satırı + zebra satırlar. Puan sütunlarına bant rengi verilir. */
function table(
  sheet: Worksheet,
  startRow: number,
  headers: string[],
  rows: Value[][],
  options: { bandCols?: number[]; numberCols?: number[]; wrapCols?: number[] } = {},
) {
  const head = sheet.getRow(startRow);
  headers.forEach((text, i) => {
    const cell = head.getCell(i + 1);
    cell.value = text;
    cell.font = { bold: true, size: 10, color: { argb: C.navy } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.navySoft } };
    cell.border = { bottom: { style: "thin", color: { argb: C.line } } };
    cell.alignment = { vertical: "middle", wrapText: true };
  });
  head.height = 20;

  rows.forEach((values, index) => {
    const row = sheet.getRow(startRow + 1 + index);
    values.forEach((value, i) => {
      const cell = row.getCell(i + 1);
      cell.value = value ?? "—";
      cell.font = { size: 10, color: { argb: value === null ? C.muted : C.text } };
      cell.border = { bottom: { style: "hair", color: { argb: C.line } } };
      cell.alignment = { vertical: "top", wrapText: options.wrapCols?.includes(i) ?? false };
      if (index % 2 === 1) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.zebra } };
      }
      if (options.numberCols?.includes(i) && typeof value === "number") {
        cell.numFmt = "0.0";
        cell.alignment = { ...cell.alignment, horizontal: "right" };
      }
      if (options.bandCols?.includes(i) && typeof value === "number") {
        const fill = BAND_FILL[bandOf(value).label];
        cell.font = { size: 10, bold: true, color: { argb: fill.fg } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill.bg } };
      }
    });
  });
  return startRow + rows.length + 2;
}

// ---------------------------------------------------------------
// Kişi karnesi
// ---------------------------------------------------------------

export async function downloadPersonExcel(detail: EmployeeDetail) {
  const workbook = await newWorkbook();
  const { person, period, scorecard: card, settings: s } = detail;

  // --- Karne ---
  const sheet = workbook.addWorksheet("Karne", {
    views: [{ showGridLines: false }],
    pageSetup: { orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  sheet.columns = [{ width: 34 }, { width: 12 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 40 }];
  header(
    sheet,
    "F",
    `Performans Karnesi · ${person.name}`,
    [period.name, person.department ?? "Departmansız", person.jobTitle].filter(Boolean).join(" · "),
  );

  let row = 4;
  row = section(sheet, row, "F", "Genel puan");
  row = table(
    sheet,
    row,
    ["Genel puan", "Bant", "Hedef", "Değerlendirme skalası"],
    [[score(card.overall), bandLabel(card.overall), s.targetScore, card.overall === null ? null : bandOf(card.overall).meaning]],
    { bandCols: [0], numberCols: [0] },
  );

  row = section(sheet, row, "F", "Puanın bileşenleri");
  row = table(
    sheet,
    row,
    ["Bileşen", "Ağırlık (%)", "Puan (0-100)", "Durum"],
    [
      [
        "İş hedefleri (rapor, ziyaret, teklif)",
        s.kpiWeight,
        score(card.kpiScore),
        card.kpiScore === null ? "Veri yok" : card.work ? "Sistem kayıtlarından" : card.kpiFinalized ? "Kesin" : "Taslak",
      ],
      ["Ortak KPI'lar (yönetici puanı)", s.managerWeight, score(card.managerScore), `${card.progress.manager.submitted}/${card.progress.manager.total} form`],
      [
        "Departmanlar arası",
        s.peerWeight,
        score(card.peerScore),
        detail.peerVisible ? `${card.peerCount} değerlendirme` : `En az ${s.peerMinCount} değerlendirme gerekir`,
      ],
      ["Öz değerlendirme", s.selfWeight, score(card.selfScore), s.selfWeight ? "" : "Puana katılmaz"],
      [
        "Dakiklik",
        s.punctualityWeight,
        score(card.punctualityScore),
        card.punctualityScore === null
          ? "ÇSYS kaydı yok"
          : `${card.lateDays} gün geç (${card.lateMinutes} dk) · gün başına −${s.latePenaltyPerDay}`,
      ],
    ],
    { bandCols: [2], numberCols: [2] },
  );

  if (card.work) {
    const work = card.work;
    const rows: Value[][] = [];
    if (work.reports) rows.push(["Günlük rapor (gün)", work.reports.actual, work.reports.expected, work.reports.score]);
    if (work.visits) rows.push(["Müşteri ziyareti", work.visits.actual, work.visits.expected, work.visits.score]);
    if (work.offers) rows.push(["Teklif", work.offers.actual, work.offers.expected, work.offers.score]);
    row = section(sheet, row, "F", "İş hedefleri");
    row = table(sheet, row, ["Ölçü", "Gerçekleşen", "Beklenen", "Puan (0-100)"], rows, {
      bandCols: [3],
      numberCols: [3],
    });
  }

  const criteria = detail.competencies.filter((item) => item.weight > 0);
  if (criteria.length) {
    row = section(
      sheet,
      row,
      "F",
      criteria.some((item) => item.leader) ? "Yönetici KPI'ları" : "Ortak KPI'lar",
    );
    row = table(
      sheet,
      row,
      ["Kriter", "Ağırlık (%)", "Yönetici puanı", "Öz puanı", "Genel puana katkı"],
      criteria.map((item) => [
        item.name,
        item.weight,
        score(item.manager),
        score(item.self),
        item.manager === null ? null : score((item.manager * item.weight) / 100),
      ]),
      { bandCols: [2], numberCols: [2, 3, 4] },
    );
  }

  const peerCriteria = detail.competencies.filter((item) => item.weight === 0 && item.peer !== null);
  if (peerCriteria.length) {
    row = section(sheet, row, "F", "Departmanlar arası değerlendirme (isimsiz)");
    row = table(
      sheet,
      row,
      ["Madde", "Puan (0-100)"],
      peerCriteria.map((item) => [item.name, score(item.peer)]),
      { bandCols: [1], numberCols: [1] },
    );
  }

  if (detail.punctuality && detail.punctuality.lateDays > 0) {
    row = section(sheet, row, "F", `Geç kalınan günler (${detail.punctuality.lateDays}/${detail.punctuality.checkedDays} gün)`);
    row = table(
      sheet,
      row,
      ["Tarih", "Mesai başı", "İlk giriş", "Gecikme (dk)"],
      detail.punctuality.days.map((day) => [day.date.split("-").reverse().join("."), day.shiftStart, day.clockIn, day.minutes]),
    );
  }

  const goals = await fetchGoals(period.id, person.id).catch(() => null);
  if (goals?.goals.length) {
    row = section(sheet, row, "F", "Kişisel gelişim hedefi");
    row = table(
      sheet,
      row,
      ["Hedef", "Puan", "Ölçüm", "Çalışanın notu", "Yönetici yorumu"],
      goals.goals.map((goal) => [goal.title, goal.score, goal.description, goal.employeeNote, goal.managerComment]),
      { bandCols: [1], numberCols: [1], wrapCols: [0, 2, 3, 4] },
    );
  }

  if (detail.feedback.length) {
    row = section(sheet, row, "F", "Geri bildirimler");
    row = table(
      sheet,
      row,
      ["Kimden", "Tür", "Güçlü yönler", "Gelişim alanları", "Not", "Kriter açıklamaları"],
      detail.feedback.map((item) => [
        item.author,
        REVIEW_TYPE_SHORT[item.type],
        item.strengths,
        item.improvements,
        item.comment,
        item.answerComments.map((answer) => `${answer.competency} (${answer.score}): ${answer.comment}`).join("\n") || null,
      ]),
      { wrapCols: [2, 3, 4, 5] },
    );
  }

  if (detail.trend.some((point) => point.overall !== null)) {
    row = section(sheet, row, "F", "Son dönemler");
    table(
      sheet,
      row,
      ["Dönem", "Genel puan", "Ortak KPI (yönetici)", "Departmanlar arası", "İş hedefleri", "Dakiklik"],
      detail.trend.map((point) => [
        point.name,
        score(point.overall),
        score(point.managerScore),
        score(point.peerScore),
        score(point.kpiScore),
        score(point.punctualityScore),
      ]),
      { bandCols: [1], numberCols: [1, 2, 3, 4, 5] },
    );
  }

  // --- Çalışma hareketleri ---
  const [weekly, monthly] = await Promise.all([
    fetchActivity("week", person.id).catch(() => null),
    fetchActivity("month", person.id).catch(() => null),
  ]);
  if (weekly && monthly) addActivitySheet(workbook, person.name, weekly, monthly);

  await save(workbook, `Performans Karnesi - ${person.name} - ${period.name}`);
}

function addActivitySheet(workbook: Workbook, name: string, weekly: Activity, monthly: Activity) {
  const sheet = workbook.addWorksheet("Çalışma hareketleri", { views: [{ showGridLines: false }] });
  sheet.columns = [{ width: 22 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 18 }];
  header(sheet, "E", `Çalışma hareketleri · ${name}`, "ÇSYS, günlük rapor, müşteri ziyareti ve teklif kayıtlarından");
  const headers = ["Dönem", "Çalışılan saat", "Günlük rapor (gün)", "Müşteri görüşmesi", "Teklif"];
  const rows = (activity: Activity) =>
    activity.buckets.map((bucket) => [
      activity.range === "week"
        ? `${bucket.start.split("-").reverse().join(".")} – ${bucket.end.split("-").reverse().join(".")}`
        : bucket.label,
      Math.round((bucket.workedMinutes / 60) * 10) / 10,
      bucket.reportDays,
      bucket.visits,
      bucket.offers,
    ]);
  let row = section(sheet, 4, "E", "Haftalık (son 12 hafta; son satır bu hafta, sürüyor)");
  row = table(sheet, row, headers, rows(weekly), { numberCols: [1] });
  row = section(sheet, row, "E", "Aylık (son 6 ay; son satır bu ay, sürüyor)");
  table(sheet, row, headers, rows(monthly), { numberCols: [1] });
}

// ---------------------------------------------------------------
// Ekip listesi (yönetici)
// ---------------------------------------------------------------

export async function downloadTeamExcel(data: Dashboard) {
  if (!data.team || !data.period) return;
  const { team, period, settings: s } = data;
  const workbook = await newWorkbook();

  // --- Ekip karneleri ---
  const sheet = workbook.addWorksheet("Ekip karneleri", {
    views: [{ showGridLines: false, state: "frozen", ySplit: 5 }],
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  sheet.columns = [
    { width: 26 }, { width: 18 }, { width: 22 }, { width: 11 }, { width: 13 },
    { width: 13 }, { width: 11 }, { width: 11 }, { width: 10 }, { width: 12 }, { width: 15 }, { width: 22 },
  ];
  header(
    sheet,
    "L",
    `${team.scope === "ALL" ? "Personel" : "Ekip"} performans karneleri · ${period.name}`,
    `Ağırlıklar: İş hedefi %${s.kpiWeight} · Ortak KPI (yönetici) %${s.managerWeight} · Departmanlar arası %${s.peerWeight} · Öz %${s.selfWeight} · Dakiklik %${s.punctualityWeight} · Hedef ${s.targetScore}`,
  );
  const lastRow = table(
    sheet,
    5,
    ["Personel", "Departman", "Unvan", "İş hedefi", "Ortak KPI (yön.)", "Dep. arası", "Öz", "Dakiklik", "Geç gün", "Genel puan", "Bant", "Formlar"],
    team.rows.map((item) => {
      const pending =
        item.progress.manager.total - item.progress.manager.submitted +
        (item.progress.peer.total - item.progress.peer.submitted);
      return [
        item.name,
        item.department,
        item.jobTitle,
        score(item.kpiScore),
        score(item.managerScore),
        score(item.peerScore),
        score(item.selfScore),
        score(item.punctualityScore),
        item.punctualityScore === null ? null : item.lateDays,
        score(item.overall),
        bandLabel(item.overall),
        pending > 0 ? `${pending} bekliyor` : item.progress.manager.total ? "Tamam" : "Form yok",
      ];
    }),
    { bandCols: [9], numberCols: [3, 4, 5, 6, 7, 9] },
  );
  sheet.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5, column: 12 } };
  const summary = sheet.getRow(lastRow - 1);
  summary.getCell(1).value = `Ortalama genel puan: ${
    team.stats.average === null ? "—" : team.stats.average.toLocaleString("tr-TR", { maximumFractionDigits: 1 })
  } · Hedefe ulaşan: ${team.stats.reachedTarget}/${team.stats.scored}`;
  summary.getCell(1).font = { italic: true, size: 10, color: { argb: C.muted } };

  // --- Ortak KPI puanları (kişi × kriter) ---
  const details = await mapLimit(team.rows, 4, (item) =>
    fetchEmployeeDetail(period.id, item.userId).catch(() => null),
  );
  const criteria = new Map<number, { name: string; weight: number }>();
  for (const detail of details) {
    for (const item of detail?.competencies ?? []) {
      if (item.weight > 0) criteria.set(item.competencyId, { name: item.name, weight: item.weight });
    }
  }
  if (criteria.size) {
    const kpiSheet = workbook.addWorksheet("Ortak KPI puanları", {
      views: [{ showGridLines: false, state: "frozen", ySplit: 5, xSplit: 1 }],
    });
    const ids = [...criteria.keys()];
    kpiSheet.columns = [{ width: 26 }, { width: 18 }, ...ids.map(() => ({ width: 15 })), { width: 14 }];
    const lastCol = kpiSheet.getColumn(ids.length + 3).letter;
    header(kpiSheet, lastCol, `Ortak KPI puanları (yönetici) · ${period.name}`, "Her kriter 0-100; ağırlıklı toplam karnede yönetici puanıdır");
    table(
      kpiSheet,
      5,
      ["Personel", "Departman", ...ids.map((id) => `${criteria.get(id)!.name} (%${criteria.get(id)!.weight})`), "Ağırlıklı"],
      team.rows.map((item, index) => {
        const byId = new Map((details[index]?.competencies ?? []).map((c) => [c.competencyId, c.manager]));
        return [item.name, item.department, ...ids.map((id) => score(byId.get(id) ?? null)), score(item.managerScore)];
      }),
      {
        bandCols: [...ids.map((_, i) => i + 2), ids.length + 2],
        numberCols: [...ids.map((_, i) => i + 2), ids.length + 2],
      },
    );
    kpiSheet.getRow(5).height = 42;
  }

  // --- Departmanlar ---
  if (team.departments.length > 1) {
    const deptSheet = workbook.addWorksheet("Departmanlar", { views: [{ showGridLines: false }] });
    deptSheet.columns = [{ width: 24 }, { width: 12 }, { width: 12 }, { width: 13 }, { width: 13 }, { width: 13 }, { width: 13 }, { width: 12 }, { width: 10 }];
    header(deptSheet, "I", `Departman ortalamaları · ${period.name}`, "Puanı oluşan kişilerin ortalaması");
    table(
      deptSheet,
      5,
      ["Departman", "Kişi", "Puanlanan", "Genel puan", "İş hedefi", "Ortak KPI (yön.)", "Dep. arası", "Dakiklik", "Geç gün"],
      team.departments.map((item) => [
        item.name,
        item.people,
        item.scored,
        score(item.overall),
        score(item.kpiScore),
        score(item.managerScore),
        score(item.peerScore),
        score(item.punctualityScore),
        item.lateDays,
      ]),
      { bandCols: [3], numberCols: [3, 4, 5, 6, 7] },
    );
  }

  await save(workbook, `${team.scope === "ALL" ? "Personel" : "Ekip"} Performans - ${period.name}`);
}

/** Aynı anda en fazla `limit` istek */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}
