import ExcelJS from "exceljs";

import { normalizeSearch } from "./customer-search.js";

/**
 * Uzmanların elle hazırladığı aylık OSGB ziyaret programı Excel'ini okur.
 *
 * Her uzmanın düzeni biraz farklıdır; ortak olan şey, haftaların alt alta,
 * günlerin yan yana olması ve her gün sütununun bir tarih hücresiyle başlaması:
 *   - Tarihin altında gün adı, kiminle ("DR.BETÜL" / "BİREYSEL"), bölge ve
 *     "FİRMALAR" başlığı olabilir; altında firmalar gelir.
 *   - Gün tek ya da iki sütundur; ikinci sütunda "BİREYSEL" / "DR" yazabilir.
 *   - Takvimin altında ya da sağında kontrol tabloları (mükerrer, op.
 *     bulunamayan …) vardır.
 *   - Tarih firmaların üstünde değil, bir sağındaki sütunda olabilir.
 *   - Yandaki sütun her firmanın bölgesi olabilir ("Bölge" başlığıyla).
 *   - Uzman firmayı renkle de işaretler (sarı mükerrer, mavi başka uzmanda …).
 *     Renklerin anlamı uzmandan uzmana değişir; anlam, dosyanın kendi kontrol
 *     tablolarındaki renklerden okunur.
 */

export type ExcelItemKind = "VISIT" | "OFFICE" | "HOME_OFFICE" | "TRAINING" | "LEAVE" | "OTHER";

export type ExcelItem = {
  kind: ExcelItemKind;
  /** VISIT: Excel'de yazan firma adı */
  name: string;
  note: string | null;
  withPhysician: boolean;
  physicianName: string | null;
  /** VISIT: hücrenin rengi hangi kontrol tablosunu gösteriyor */
  mark: ExcelCheckCategory | null;
};

export type ExcelDay = {
  date: string;
  companion: string | null;
  region: string;
  items: ExcelItem[];
};

export type ExcelCheckCategory =
  | "MUKERRER"
  | "OP_OLAN_BURADA_OLMAYAN"
  | "OP_BULUNAMAYAN"
  | "OP_FARKLI_UZMANDA"
  | "GIDEN_VE_ATALI"
  | "IPTAL";

export type ExcelCheck = { category: ExcelCheckCategory; text: string; note: string | null };

export type ExcelCalendar = {
  title: string;
  days: ExcelDay[];
  checks: ExcelCheck[];
  /** Takvimin yanındaki "FİRMA LİSTEM" adları: günlerdeki yazım hatalarını düzeltmek için */
  firmList: string[];
  /** Okunamayan ya da atlanan hücreler */
  warnings: string[];
};

/** Karşılaştırma anahtarı: küçük harf, Türkçe karaktersiz, boşluksuz */
export const compactKey = (text: string) => normalizeSearch(text).replace(/ /g, "");

const WEEKDAYS = new Set(["pazartesi", "sali", "carsamba", "persembe", "cuma", "cumartesi", "pazar"]);

const CHECK_HEADINGS: [RegExp, ExcelCheckCategory][] = [
  [/^(mukerrer|tekrarlayan)/, "MUKERRER"],
  [/^op olan burada olmayan|^operasyonda bulunan takvime yazilmayan/, "OP_OLAN_BURADA_OLMAYAN"],
  [/^op bulunamayan/, "OP_BULUNAMAYAN"],
  [/^op farkli uzmanda|^op olmayan atamasi baskasinda/, "OP_FARKLI_UZMANDA"],
  [/^giden ve atali/, "GIDEN_VE_ATALI"],
  [/^iptal/, "IPTAL"],
];

const checkCategory = (text: string) => {
  const key = normalizeSearch(text);
  return CHECK_HEADINGS.find(([pattern]) => pattern.test(key))?.[1] ?? null;
};

/** "DR.BETÜL" → "Betül"; "DR" → ""; hekim değilse null */
function doctorName(text: string): string | null {
  const match = /^dr(?:[.\s]+(.*))?$/i.exec(text.trim());
  if (!match) return null;
  return (match[1] ?? "").trim().split(/\s+/).filter(Boolean).map(titleWord).join(" ");
}

const titleWord = (word: string) =>
  word.charAt(0).toLocaleUpperCase("tr-TR") + word.slice(1).toLocaleLowerCase("tr-TR");

const isSolo = (text: string) => normalizeSearch(text) === "bireysel";

/** Firma olmayan gün işleri: "OFİS KIŞ LASTİK DEĞİŞİMİ" → Ofis, not: "KIŞ LASTİK DEĞİŞİMİ" */
const DAY_WORK: [RegExp, Exclude<ExcelItemKind, "VISIT">][] = [
  [/^home\s*off?[iİıI]([sc]e?)?(?=\s|$)/iu, "HOME_OFFICE"],
  [/^of[iİıI]s(?=[\s+]|$)/iu, "OFFICE"],
  [/^e[ğgĞG][iİıI]t[iİıI]m(?=\s|$)/iu, "TRAINING"],
  [/^((resm[iİıI]|y[ıIiİ]ll[ıIiİ]k|y[ıIiİ]lba[şŞ][ıIiİ])\s+)?(tat[iİıI]l|[iİıI]z[iİıI]n)(l?[iİıI])?(?=\s|$)/iu, "LEAVE"],
];

function toItem(text: string): ExcelItem {
  const base = { name: "", note: null, withPhysician: false, physicianName: null, mark: null };
  for (const [pattern, kind] of DAY_WORK) {
    const match = pattern.exec(text);
    if (match) {
      const rest = text.slice(match[0].length).replace(/^[\s:+–-]+/, "").trim();
      return { ...base, kind, note: rest || null };
    }
  }
  // "KALAN FİRMA": firma adı değil, uzmanın kendine notu
  if (/^kalan firma(lar)?$/.test(normalizeSearch(text))) return { ...base, kind: "OTHER", note: text };
  return { ...base, kind: "VISIT", name: text };
}

/** Hücredeki tarih: "2026-12-08"; tarih değilse null */
function cellDate(value: ExcelJS.CellValue): string | null {
  const raw = value && typeof value === "object" && "result" in value ? value.result : value;
  if (raw instanceof Date) {
    // Yanlış yazılmış tarih (ör. 23102026 sayısı) binlerce yıl sonrasını gösterir
    const year = raw.getUTCFullYear();
    return year >= 2000 && year < 2100 ? raw.toISOString().slice(0, 10) : null;
  }
  if (typeof raw !== "string") return null;
  // Gün adı aynı hücrede olabilir: "01.12.2026 SALI"
  const match = /^\s*(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?:[\s,–-]+(\S+))?\s*$/.exec(raw);
  if (!match || (match[4] && !WEEKDAYS.has(normalizeSearch(match[4])))) return null;
  const date = new Date(Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1])));
  return date.getUTCDate() === Number(match[1]) ? date.toISOString().slice(0, 10) : null;
}

const MONTH_NAMES = ["oca", "sub", "mar", "nis", "may", "haz", "tem", "agu", "eyl", "eki", "kas", "ara"];

/**
 * Yılı yazılmamış tarih: "29.Ara", "29 Aralık". Yalnız aynı satırda gerçek bir
 * tarih varsa gün sayılır; yıl ona en yakın olandır.
 */
function shortDate(text: string, near: string): string | null {
  const match = /^(\d{1,2})\s([a-z]{3,})$/.exec(normalizeSearch(text));
  const month = match ? MONTH_NAMES.indexOf(match[2].slice(0, 3)) : -1;
  if (!match || month < 0) return null;
  const target = Date.parse(near);
  const year = Number(near.slice(0, 4));
  const [best] = [year - 1, year, year + 1]
    .map((value) => Date.UTC(value, month, Number(match[1])))
    .sort((a, b) => Math.abs(a - target) - Math.abs(b - target));
  // Aynı haftanın günü değilse firma adı ya da başka bir yazıdır
  return Math.abs(best - target) <= 6 * 86_400_000 ? new Date(best).toISOString().slice(0, 10) : null;
}

function cellText(cell: ExcelJS.Cell): string {
  // Birleştirilmiş hücrede değer yalnız ilk hücrededir
  if (cell.isMerged && cell.master.address !== cell.address) return "";
  const value = cell.value;
  if (value === null || value === undefined || value instanceof Date) return "";
  if (typeof value === "object") {
    if ("richText" in value) return clean(value.richText.map((part) => part.text).join(""));
    if ("text" in value) return clean(String(value.text));
    if ("result" in value) return typeof value.result === "string" ? clean(value.result) : "";
    return "";
  }
  return clean(String(value));
}

/** Hücrenin satırları: ilk satır firma adı, altındakiler açıklamadır */
function cellLines(cell: ExcelJS.Cell): string[] {
  const value = cell.value;
  if (typeof value !== "string" || !value.includes("\n")) return [cellText(cell)].filter(Boolean);
  if (cell.isMerged && cell.master.address !== cell.address) return [];
  return value.split("\n").map(clean).filter(Boolean);
}

/** Dolgu rengi karşılaştırma anahtarı; dolgu yoksa null */
function fillKey(cell: ExcelJS.Cell): string | null {
  const fill = cell.fill;
  return fill?.type === "pattern" && fill.pattern === "solid" ? JSON.stringify(fill.fgColor ?? {}) : null;
}

const clean = (text: string) => text.replace(/\s+/g, " ").trim();

/* ---------- Hücre rengi ---------- */

/** Tema renkleri (1F497D gibi); sıra Excel'in tema numarasıdır */
function themeColors(workbook: ExcelJS.Workbook): (string | undefined)[] {
  const themes = (workbook.model as unknown as { themes?: Record<string, string> }).themes;
  const xml = themes ? Object.values(themes)[0] : undefined;
  if (typeof xml !== "string") return [];
  return ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6"].map(
    (name) => new RegExp(`<a:${name}>\\s*<a:srgbClr val="([0-9A-Fa-f]{6})"`).exec(xml)?.[1],
  );
}

/**
 * Dolgu renginin tonu (0–359); dolgu yoksa ya da gri/beyazsa null. Tema renginin
 * açık/koyu hâli (tint) tonu değiştirmez, bu yüzden hesaba katılmaz.
 */
function fillHue(cell: ExcelJS.Cell, theme: (string | undefined)[]): number | null {
  const fill = cell.fill;
  if (!fill || fill.type !== "pattern" || fill.pattern !== "solid") return null;
  const color = fill.fgColor as { argb?: string; theme?: number } | undefined;
  const rgb = color?.argb ? color.argb.slice(-6) : color?.theme !== undefined ? theme[color.theme] : undefined;
  if (!rgb || !/^[0-9a-f]{6}$/i.test(rgb)) return null;
  const [r, g, b] = [0, 2, 4].map((at) => parseInt(rgb.slice(at, at + 2), 16));
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  if (range < 30) return null;
  const hue = max === r ? ((g - b) / range) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return Math.round(hue * 60 + 360) % 360;
}

/** Hücredeki tona en yakın tablo rengi; 20 dereceden uzaksa işaret sayılmaz (pembe normal ziyarettir) */
function markOf(hue: number | null, legend: { hue: number; category: ExcelCheckCategory }[]): ExcelCheckCategory | null {
  if (hue === null) return null;
  const distance = (other: number) => Math.min(Math.abs(hue - other), 360 - Math.abs(hue - other));
  const [best] = [...legend].sort((a, b) => distance(a.hue) - distance(b.hue));
  return best && distance(best.hue) <= 20 ? best.category : null;
}

type DateCell = { row: number; col: number; date: string };

export async function readIsgCalendarExcel(buffer: Buffer): Promise<ExcelCalendar | null> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  // Tarih hücresi en çok olan sayfa takvimdir
  let best: { sheet: ExcelJS.Worksheet; dates: DateCell[] } | null = null;
  for (const sheet of workbook.worksheets) {
    const dates: DateCell[] = [];
    sheet.eachRow((row, rowNumber) =>
      row.eachCell((cell, col) => {
        if (cell.isMerged && cell.master.address !== cell.address) return;
        const date = cellDate(cell.value);
        if (date) dates.push({ row: rowNumber, col, date });
      }),
    );
    for (const row of new Set(dates.map((cell) => cell.row))) {
      const near = dates.find((cell) => cell.row === row)!.date;
      sheet.getRow(row).eachCell((cell, col) => {
        const date = shortDate(cellText(cell), near);
        if (date && !dates.some((other) => other.row === row && other.col === col)) dates.push({ row, col, date });
      });
    }
    if (dates.length > (best?.dates.length ?? 0)) best = { sheet, dates };
  }
  if (!best || best.dates.length < 5) return null;
  return readSheet(best.sheet, best.dates, themeColors(workbook));
}

function readSheet(sheet: ExcelJS.Worksheet, dates: DateCell[], theme: (string | undefined)[]): ExcelCalendar {
  const warnings: string[] = [];
  const text = (row: number, col: number) => cellText(sheet.getCell(row, col));
  const rowTexts = (row: number) => {
    const found: { col: number; text: string }[] = [];
    sheet.getRow(row).eachCell((cell, col) => {
      const value = cellText(cell);
      if (value) found.push({ col, text: value });
    });
    return found;
  };

  // Hafta: tarihleri aynı satırda (biri bir-iki satır kaymış olabilir) günler
  const weeks: DateCell[][] = [];
  for (const cell of [...dates].sort((a, b) => a.row - b.row || a.col - b.col)) {
    const week = weeks.at(-1);
    if (week && cell.row - week[0].row <= 2 && !week.some((other) => other.col === cell.col)) week.push(cell);
    else weeks.push([cell]);
  }

  // Kontrol tablolarının başlık satırı: en az üç bilinen başlık
  let checkRow = sheet.rowCount + 1;
  for (let row = weeks[0][0].row; row <= sheet.rowCount; row += 1) {
    if (rowTexts(row).filter((cell) => checkCategory(cell.text)).length >= 3) {
      checkRow = row;
      break;
    }
  }

  // Tablolar takvimin sağındaysa haftalar onların satırlarıyla kesilmez
  const lastDateCol = Math.max(...dates.map((cell) => cell.col));
  const beside =
    checkRow <= weeks[weeks.length - 1][0].row &&
    rowTexts(checkRow).every((cell) => !checkCategory(cell.text) || cell.col > lastDateCol);
  const calendarEnd = beside ? sheet.rowCount + 1 : checkRow;

  // Renklerin anlamı: kontrol tablolarının başlık ve satır renkleri
  const legend: { hue: number; category: ExcelCheckCategory }[] = [];
  for (const head of checkRow <= sheet.rowCount ? rowTexts(checkRow) : []) {
    const category = checkCategory(head.text);
    for (let row = checkRow; category && row <= sheet.rowCount; row += 1) {
      const hue = text(row, head.col) ? fillHue(sheet.getCell(row, head.col), theme) : null;
      if (hue !== null && !legend.some((item) => item.hue === hue)) legend.push({ hue, category });
    }
  }

  // Cumartesinin sütunu: sağındaki firma listeleri gün sayılmaz
  const step = Math.min(
    ...weeks.flatMap((week) => {
      const cols = week.map((cell) => cell.col).sort((a, b) => a - b);
      return cols.slice(1).map((col, i) => col - cols[i]);
    }),
  );
  const saturday = Math.max(
    ...dates.map((cell) => cell.col + (6 - new Date(cell.date).getUTCDay()) * (Number.isFinite(step) ? step : 1)),
  );

  const byDate = new Map<string, ExcelDay>();
  const list = readFirmList(sheet, weeks[0], calendarEnd, rowTexts);

  // Tarih, firmaların sağındaki sütunda mı: "GÜLŞAH (BİREYSEL) | 09.12.2026"
  const titled = dates.filter((cell) => {
    const left = cell.col > 1 ? text(cell.row, cell.col - 1) : "";
    return left && !cellDate(left) && normalizeSearch(left) !== "bolge";
  });
  const shifted = titled.length > dates.length / 2;

  weeks.forEach((week, index) => {
    const top = week[0].row;
    week.sort((a, b) => a.col - b.col);
    // Son haftanın altındaki, tarihi yazılmamış boş hafta taslağı okunmaz
    let end = Math.min(weeks[index + 1]?.[0].row ?? calendarEnd, calendarEnd);
    for (let row = top + 3; row < end; row += 1) {
      if (rowTexts(row).filter((cell) => WEEKDAYS.has(normalizeSearch(cell.text))).length >= 3) end = row;
    }
    const gaps = week.slice(1).map((cell, i) => cell.col - week[i].col);
    const width = gaps.length ? Math.min(...gaps) : 1;

    // "FİRMALAR" satırı günlerden birinde yazmayabilir; haftanın ortak satırı alınır
    let listStart = 0;
    for (let row = top + 1; row < end && !listStart; row += 1) {
      if (week.some((day) => /^firmalar\b/.test(normalizeSearch(text(row, day.col))))) listStart = row + 1;
    }

    // Başlıkta "FİRMALAR" yazmayan düzen: gün adı, altında renkli bölge satırı
    let headEnd = listStart - 1;
    if (!listStart) {
      const weekdayRow = [top + 1, top + 2].find(
        (row) => week.filter((day) => WEEKDAYS.has(normalizeSearch(text(row, day.col)))).length >= 3,
      );
      if (weekdayRow) {
        const keys = week.map((day) => fillKey(sheet.getCell(weekdayRow + 1, day.col)));
        const below = week.map((day) => fillKey(sheet.getCell(weekdayRow + 2, day.col)));
        const banded = keys.filter((key, i) => key && key !== below[i] && keys.filter((k) => k === key).length >= 3);
        listStart = weekdayRow + (banded.length >= 3 ? 2 : 1);
        headEnd = listStart;
      }
    }

    // Son haftanın altında, boş satırdan sonra gelenler: tarihi yazılmamış hafta
    if (index === weeks.length - 1 && !shifted) {
      const filled = (row: number) => week.some((day) => text(row, day.col));
      // Tarihin altındaki "kiminle" satırı boş olabilir: ilk dolu satırdan başlanır
      let gap = Math.max(listStart, top + 1);
      while (gap < end && !filled(gap)) gap += 1;
      while (gap < end && filled(gap)) gap += 1;
      const rest = week.flatMap((day) =>
        Array.from({ length: Math.max(0, end - gap) }, (_, i) => text(gap + i, day.col)).filter(Boolean),
      );
      if (rest.length) {
        warnings.push(`Son haftanın altında tarih yazmıyor, ${rest.length} kayıt atlandı: ${rest.join(", ")}.`);
        end = gap;
      }
    }

    // Günler gibi "FİRMALAR" ile başlayan ama tarihi olmayan sütun: hangi gün
    // olduğu tahmin edilmez, içindekilerin atlandığı söylenir
    for (const head of listStart ? rowTexts(listStart - 1) : []) {
      if (normalizeSearch(head.text) !== "firmalar" || head.col > saturday || week.some((day) => day.col === head.col)) continue;
      const names: string[] = [];
      for (let row = listStart; row < end; row += 1) if (text(row, head.col)) names.push(text(row, head.col));
      if (!names.length) continue;
      const at = sheet.getCell(listStart - 1, head.col).address;
      warnings.push(`${at} sütununda tarih yazmıyor, ${names.length} firma atlandı: ${names.join(", ")}.`);
    }

    for (const { row: dateRow, col: dateCol, date } of week) {
      const col = shifted ? dateCol - 1 : dateCol;
      const day: ExcelDay = byDate.get(date) ?? { date, companion: null, region: "", items: [] };
      const add = (item: ExcelItem) => {
        // "OFİS" hem bölge satırına hem altına yazılmış olabilir
        if (item.kind !== "VISIT" && day.items.some((other) => other.kind === item.kind && other.note === item.note)) return;
        day.items.push(item);
      };

      let start = Math.max(listStart, dateRow + 1);
      let last = end;
      if (shifted) {
        // Başlık: "GÜLŞAH SARIÇAM (DR. HİCRET HANIM İLE)", altında "GİDİLEN BÖLGE: …"
        const who = /\(([^)]+)\)/.exec(text(dateRow, col))?.[1] ?? "";
        const doctor = doctorName(who.replace(/\s+[iİ]le$/iu, "").replace(/\s+(han[ıI]m|bey)$/iu, ""));
        if (isSolo(who)) day.companion = "Bireysel";
        else if (doctor) day.companion = `Dr. ${doctor}`;
        for (const head of [text(dateRow + 1, col), text(dateRow + 1, dateCol)]) {
          const [label, ...value] = head.split(":");
          if (!value.length) continue;
          start = dateRow + 2;
          if (normalizeSearch(label) === "gidilen bolge") day.region = value.join(":").trim();
        }
        // Gün kendi sütunundaki bir sonraki tarihe kadar sürer
        last = Math.min(calendarEnd, ...dates.filter((d) => d.col === dateCol && d.row > dateRow).map((d) => d.row));
      }
      // Yandaki sütun firmaların bölgesi: günün bölgesi hepsinin toplamıdır
      if (normalizeSearch(text(dateRow, dateCol + 1)) === "bolge") {
        const regions = new Map<string, string>();
        for (let row = start; row < last; row += 1) {
          const value = text(row, dateCol + 1);
          if (value && text(row, col)) regions.set(normalizeSearch(value), value.toLocaleUpperCase("tr-TR"));
        }
        day.region = [...regions.values()].join(", ");
      }

      // Başlık: gün adı, kiminle, bölge
      for (let row = dateRow + 1; !shifted && row < headEnd; row += 1) {
        const value = text(row, col);
        if (!value || WEEKDAYS.has(normalizeSearch(value))) continue;
        // Bölge ve hekim aynı hücrede olabilir: "PENDİK- DR.MUSTAFA HÜR"
        const both = /^(.+?)[\s–/-]+(dr[.\s].+)$/i.exec(value);
        const together = both && doctorName(both[2]);
        if (both && together) {
          day.region = [day.region, both[1].trim()].filter(Boolean).join(" ");
          day.companion = `Dr. ${together}`;
          continue;
        }
        const doctor = doctorName(value);
        if (isSolo(value)) day.companion = "Bireysel";
        else if (doctor !== null) day.companion = doctor ? `Dr. ${doctor}` : "Dr.";
        else {
          // Cumartesi "EĞİTİM" bölge satırına yazılıyor; bölge değil gün işidir
          const item = toItem(value);
          if (item.kind === "VISIT") day.region = [day.region, value].filter(Boolean).join(" ");
          else add(item);
        }
      }

      // Firmalar
      const unknown = new Set<ExcelItem>();
      for (let row = start; row < last; row += 1) {
        const [first = "", ...lines] = cellLines(sheet.getCell(row, col));
        const solo = /\s*\(b[iİ]reysel\)$/iu;
        const value = first.replace(solo, "");
        if (solo.test(first)) day.companion ??= "Bireysel";
        const key = normalizeSearch(value);
        if (!value || WEEKDAYS.has(key) || /^firmalar\b/.test(key)) continue;
        // Başlıksız düzende ilk satır "DR ALİ" / "BİREYSEL" ise günün kiminlesidir
        const who = doctorName(value);
        if (!listStart && !day.items.length && (isSolo(value) || who)) {
          day.companion = who ? `Dr. ${who}` : "Bireysel";
          continue;
        }
        if (key.length < 2) {
          warnings.push(`${sheet.getCell(row, col).address} hücresindeki "${value}" firma adı değil, atlandı.`);
          continue;
        }
        const item = toItem(value);
        if (lines.length) item.note = [item.note, ...lines].filter(Boolean).join(", ");
        if (shifted && item.kind === "VISIT") {
          // "Her ay", "2-3 ay" sıklıktır; başka bir şey yazıyorsa nottur
          const side = text(row, dateCol);
          if (side && !/\bay(da)?\b|\bhafta/.test(normalizeSearch(side))) item.note = side;
        }
        if (item.kind === "VISIT") item.mark = markOf(fillHue(sheet.getCell(row, col), theme), legend);
        if (item.kind === "VISIT" && width > 1) {
          const doctor = doctorName(text(row, col + 1));
          if (doctor !== null) {
            item.withPhysician = true;
            item.physicianName = doctor ? `Dr. ${doctor}` : (list.get(compactKey(value))?.physician ?? null);
          } else if (!day.companion && !isSolo(text(row, col + 1))) {
            // Kiminle gidildiği yazılmamış: günün başlığına da güvenilmez
            unknown.add(item);
          }
        }
        add(item);
      }

      // Kiminle satırı olmayan düzende bütün ziyaretler aynıysa gün başlığına yazılır
      const visits = day.items.filter((item) => item.kind === "VISIT");
      if (width > 1 && !day.companion && visits.length && visits.every((item) => !unknown.has(item))) {
        const who = new Set(visits.map((item) => (item.withPhysician ? (item.physicianName ?? "Dr.") : "Bireysel")));
        if (who.size === 1) [day.companion] = who;
      }

      if (day.items.length || day.region || day.companion) byDate.set(date, day);
    }
  });

  const visits = [...byDate.values()].flatMap((day) => day.items).filter((item) => item.kind === "VISIT");

  // Bütün firmalar aynı renkteyse o renk işaret değil, sayfanın zemin rengidir
  for (const category of new Set(visits.map((item) => item.mark))) {
    const same = visits.filter((item) => item.mark === category);
    if (category && same.length > visits.length / 2) for (const item of same) item.mark = null;
  }

  // "RAMEKS - 12", "SOMER YAT-2": sondaki sayı ada ait değil (çalışan sayısı).
  // Yalnız dosyada yaygınsa silinir; "PUNTAŞ-2" gibi şube numarası olabilir.
  const counted = /\s*-\s*\d+$/;
  const strip = new Set(visits.filter((item) => counted.test(item.name)).map((item) => item.name)).size >= 5;
  for (const item of visits) {
    if (strip) item.name = item.name.replace(counted, "");
    item.name = item.name.replace(/^[\s-]+|[\s-]+$/g, "").toLocaleUpperCase("tr-TR") || item.name;
  }

  const title = rowTexts(1)[0]?.text ?? sheet.name;
  return {
    title,
    days: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
    checks: readChecks(checkRow, sheet, rowTexts, text),
    firmList: [...list.values()].map((firm) => firm.name),
    warnings,
  };
}

/**
 * Takvimin sağındaki "FİRMA LİSTEM": "EKOPACK (PINAR + MEHTAP)" → işyeri hekimi
 * Mehtap. Günde yalnız "DR" yazınca hekimin adı buradan alınır.
 */
function readFirmList(
  sheet: ExcelJS.Worksheet,
  firstWeek: DateCell[],
  checkRow: number,
  rowTexts: (row: number) => { col: number; text: string }[],
): Map<string, { name: string; physician: string }> {
  const result = new Map<string, { name: string; physician: string }>();
  const lastDayCol = Math.max(...firstWeek.map((cell) => cell.col));
  for (let row = 1; row < Math.min(checkRow, sheet.rowCount + 1); row += 1) {
    for (const cell of rowTexts(row)) {
      if (cell.col <= lastDayCol) continue;
      const match = /^(.+?)\s*\(([^()+]+)\+([^()+]+)\)/.exec(cell.text);
      if (!match) continue;
      const name = clean(match[1]);
      const physician = `Dr. ${clean(match[3]).split(" ").map(titleWord).join(" ")}`;
      result.set(compactKey(name), { name, physician });
    }
  }
  return result;
}

function readChecks(
  headRow: number,
  sheet: ExcelJS.Worksheet,
  rowTexts: (row: number) => { col: number; text: string }[],
  text: (row: number, col: number) => string,
): ExcelCheck[] {
  if (headRow > sheet.rowCount) return [];
  const heads = rowTexts(headRow).flatMap((cell) => {
    const category = checkCategory(cell.text);
    return category ? [{ col: cell.col, category }] : [];
  });
  const checks: ExcelCheck[] = [];
  for (let row = headRow + 1; row <= sheet.rowCount; row += 1) {
    heads.forEach((head) => {
      const cell = text(row, head.col);
      if (!cell) return;
      // "ELİF MAK. /KAYAEREN": firma ve açıklaması aynı hücrede
      const parts = /^(.+?)\s+\/\s*([^/]+)$/.exec(cell);
      const value = parts ? parts[1] : cell;
      // Yandaki sütunun başlığı yoksa orası bu tablonun açıklamasıdır
      const noteCol = head.col + 1;
      const note = [parts?.[2] ?? "", heads.some((other) => other.col === noteCol) ? "" : text(row, noteCol)]
        .filter(Boolean)
        .join(", ");
      checks.push({ category: head.category, text: value.slice(0, 300), note: note.slice(0, 300) || null });
    });
  }
  return checks;
}
