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
 *   - Tarih elle yazılmış olabilir ("07 ARALIK PAZARTESİ", "3.12.2026(DR.MUSTAFA)")
 *     ya da geçen aydan kalmış olabilir; gün adına bakılarak düzeltilir.
 *   - Hekim günün başlığıdır, ziyaret değildir ("DR ALİ", "CÜNEYT HOCA").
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
  [/^(mukerrer|tekrarlayan|tekrarli yaz)/, "MUKERRER"],
  [/^op olan burada olma|^oper\w* bulunan takvime yazilmayan|^oper\w* (gozukup|olup) yaz/, "OP_OLAN_BURADA_OLMAYAN"],
  [/^op farkli uzmanda|^op olmayan atamasi baskasinda|^oper\w* (.* )?baska/, "OP_FARKLI_UZMANDA"],
  [/^op bulunamayan|^oper\w* (.* )?(gorunmeyen|gozukmeyen)/, "OP_BULUNAMAYAN"],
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

/** Başlıkta hekim adından hemen sonra gelebilen yerler: "DR ALİ KÖSE KARTAL-MALTEPE" */
const PLACES = new Set(
  `adalar arnavutkoy atasehir avcilar bagcilar bahcelievler bakirkoy basaksehir bayrampasa besiktas beykoz beylikduzu
  beyoglu buyukcekmece catalca cekmekoy cayirova darica dilovasi dudullu esenler esenyurt eyup eyupsultan fatih
  ferhatpasa gaziosmanpasa gebze gungoren hadimkoy ikitelli imes izmit kadikoy kagithane karakoy kartal kocaeli
  kucukcekmece kurtkoy levent maltepe maslak mecidiyekoy merter nisantasi pendik perpa sancaktepe sanayi sariyer sile
  silivri sisli sultanbeyli sultangazi topkapi tuzla umraniye uskudar zeytinburnu kemerburgaz pend malt karl kad usk ats`.split(/\s+/),
);

type HeaderInfo = { companion: string | null; region: string; doctor: boolean };

/**
 * Günün başlığı: gün adı atılır, hekim ve "BİREYSEL" kiminle, kalanı bölgedir.
 *   "PAZARTESİ -DR MUST - PENDİK" → Dr. Must, PENDİK
 *   "KADRİ HOCA İLE TUZLA-MALTEPE" → Dr. Kadri, TUZLA-MALTEPE
 *   "BİREYSEL-ŞİŞLİ/SARIYER" → Bireysel, ŞİŞLİ/SARIYER
 */
function readHeader(value: string, title: string): HeaderInfo {
  let rest = value.replace(/[()]/g, " - ");
  const weekday = new RegExp(`^\\s*${WEEKDAY_SOURCE}(?![a-z])`).exec(foldLetters(rest));
  if (weekday) rest = rest.slice(weekday[0].length);
  // "DRMUST" bitişik yazılmış hekimdir ("DRAGOS" değil)
  rest = rest.replace(/(^|[\s–-])dr(?=[bcdfghjklmnpqrstvyz][a-zçğıöşü])/iu, "$1DR ");

  const people: string[] = [];
  const nameOf = (words: string[]) => words.map(titleWord).join(" ");
  const TITLES = new Set(["bey", "hanim", "hoca", "ile"]);
  const take = (from: number, to: number) => {
    rest = `${rest.slice(0, from)} - ${rest.slice(to)}`;
  };

  let doctor = false;
  const dr = /(^|[^\p{L}])dr(?!\p{L})[.\s-]*/iu.exec(rest);
  if (dr) {
    doctor = true;
    const start = dr.index + dr[0].length;
    const words: string[] = [];
    let end = start;
    for (const word of rest.slice(start).matchAll(/(\s*)([^\s–/&+,-]+)|[–/&+,-]/gu)) {
      if (!word[2] || word.index !== end - start) break;
      const key = normalizeSearch(word[2]);
      // İlk kelime her zaman addır ("DR FATİH"); sonrakiler yer adında biter
      if (words.length && (PLACES.has(key) || words.length === 3)) break;
      if (!key) break;
      end = start + word.index + word[0].length;
      if (TITLES.has(key)) {
        if (/^\s+ile(?!\p{L})/iu.test(foldLetters(rest.slice(end)))) end += /^\s+\S+/.exec(rest.slice(end))![0].length;
        break;
      }
      words.push(word[2]);
    }
    people.push(words.length ? `Dr. ${nameOf(words)}` : "Dr.");
    take(dr.index + dr[1].length, end);
  } else {
    const hoca = /(?:^|[^\p{L}])((?:\p{L}+\s+)?\p{L}+)\s+hoca(?!\p{L})(\s+ile(?!\p{L}))?/iu.exec(rest.replace(/[İı]/g, (ch) => (ch === "İ" ? "I" : "i")));
    if (hoca) {
      doctor = true;
      const from = hoca.index + hoca[0].indexOf(hoca[1]);
      const words = rest.slice(from, from + hoca[1].length).split(/\s+/);
      const first = words.length > 1 && PLACES.has(normalizeSearch(words[0])) ? 1 : 0;
      const offset = first ? words[0].length + 1 : 0;
      people.push(`Dr. ${nameOf(words.slice(first))}`);
      take(from + offset, hoca.index + hoca[0].length);
    }
  }

  // "UZ ÇETİN TÜRK": başka uzmanla gidiliyorsa kiminleye eklenir, kendi adıysa atlanır
  const expert = /(^|[^\p{L}])uzm?(?!\p{L})[.\s]*([^–/&+,-]+)/iu.exec(rest);
  if (expert && doctor) {
    const name = clean(expert[2]);
    const own = normalizeSearch(name).split(" ")[0];
    if (own && !` ${normalizeSearch(title)} `.includes(` ${own} `)) people.push(`Uz. ${nameOf(name.split(" "))}`);
    take(expert.index + expert[1].length, expert.index + expert[0].length);
  }

  const solo = /(^|[^\p{L}])b[iİ]reysel(?!\p{L})/iu.exec(rest);
  if (solo) {
    take(solo.index + solo[1].length, solo.index + solo[0].length);
    if (!people.length) people.push("Bireysel");
    rest = rest.replace(/(^|[^\p{L}])osgb(?!\p{L})/iu, "$1");
  }
  const region = clean(rest)
    .replace(/\s*[–-](\s*[–-])+\s*/g, " - ")
    .replace(/^[\s–/&+,.-]+|[\s–/&+,.-]+$/g, "");
  return {
    companion: people.length ? people.join(" & ") : null,
    region: ["bos", "osgb"].includes(normalizeSearch(region)) ? "" : region,
    doctor,
  };
}

/** İkinci sütundaki açıklama: "GİDİLMİYOR", "ZİYARET YOK HOMEOFİS" */
const isRemark = (text: string) =>
  /gidilm|ihtiyac|ziyaret (yok|yapilm)|evrak|yapildi|musavir/.test(normalizeSearch(text));

/** İkinci sütunda firma olmayan yazılar: çalışan sayısı, hekim, süre, açıklama */
const isSideNote = (text: string) => {
  const key = normalizeSearch(text);
  return (
    !/[a-z]{2}/.test(key) ||
    /^(dr|doktor|bireysel|firmalar|ofis|kvkk?|calisan|hizmet|\d+ (apt|kisi|sicil|saat|ay))\b/.test(key) ||
    /\b(ay(da)?|hafta(da)?|saat(i)?|sayisi?|goturuyorum)\b/.test(key) ||
    isRemark(text) ||
    weekdayOf(text) !== null
  );
};

/** Yalnız hekim yazan satır: "DR ALİ", "CÜNEYT HOCA". "DR. MUSTAFA ÖZGÜROĞLU" firma olabilir */
const isDoctorOnly = (text: string) => {
  const key = normalizeSearch(text);
  return /^(\w+ ){1,2}hoca$/.test(key) || /^dr( \w+)?( bey| hanim| hoca)?$/.test(key);
};

/** Firma olmayan gün işleri: "OFİS KIŞ LASTİK DEĞİŞİMİ" → Ofis, not: "KIŞ LASTİK DEĞİŞİMİ" */
const DAY_WORK: [RegExp, Exclude<ExcelItemKind, "VISIT">][] = [
  [/^home[\s-]*off?[iİıI]([sc]e?)?(?=\s|$)/iu, "HOME_OFFICE"],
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
  if (/^lastik degisimi$/.test(normalizeSearch(text))) return { ...base, kind: "OTHER", note: text };
  if (/\bofis calismasi$/.test(normalizeSearch(text))) return { ...base, kind: "OFFICE", note: text };
  if (/\bplanlama(lari|si)?$/.test(normalizeSearch(text))) return { ...base, kind: "OTHER", note: text };
  // "MİS SÜT DR", "BLG KİMYA (DOKTOR)": firmaya hekimle gidiliyor
  const visit = /^(.*?[^\s(*–-])[\s(*–-]+(?:dr|dokt[oO]r)(?:\s+z[iİ]yaret[iİ])?[\s.)*]*$/iu.exec(text);
  if (visit && normalizeSearch(visit[1]).length > 1) return { ...base, kind: "VISIT", name: visit[1], withPhysician: true };
  return { ...base, kind: "VISIT", name: text };
}

/* ---------- Tarih ---------- */

const LETTERS: Record<string, string> = {
  ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u",
  Ç: "c", Ğ: "g", İ: "i", I: "i", Ö: "o", Ş: "s", Ü: "u", Â: "a", Î: "i", Û: "u",
};
/** Küçük ve Türkçe karaktersiz; uzunluğu değişmez, bulunan yer asıl yazıda da aynıdır */
const foldLetters = (text: string) => text.replace(/[^\x00-\x7f]|[A-Z]/g, (ch) => LETTERS[ch] ?? ch.toLowerCase().charAt(0));

const MONTH_NAMES = ["oca", "sub", "mar", "nis", "may", "haz", "tem", "agu", "eyl", "eki", "kas", "ara"];
const MONTH_SOURCE = "ocak|subat|mart|nisan|mayis|haziran|temmuz|agustos|eylul|ekim|kasim|aralik|oca|sub|mar|nis|may|haz|tem|agu|eyl|eki|kas|ara";
const WEEKDAY_SOURCE =
  "(?:pazartesi|p\\.?\\s?tesi|pzt|sali|carsamba|carsama|cars|persembe|pers|cumartesi|c\\.?\\s?tesi|cmt|cuma|pazar)";

/** Gün adı ya da kısaltması → 0 (pazar) … 6 (cumartesi); değilse null */
function weekdayOf(text: string): number | null {
  const key = foldLetters(text).replace(/[^a-z]/g, "");
  if (!new RegExp(`^${WEEKDAY_SOURCE}$`).test(key)) return null;
  if (key === "pazar") return 0;
  if (/^p(azartesi|tesi|zt)$/.test(key)) return 1;
  if (key === "sali") return 2;
  if (key.startsWith("cars")) return 3;
  if (key.startsWith("pers")) return 4;
  return key === "cuma" ? 5 : 6;
}

/** Tarih hücresinde yazanlar; yazılmayan parça null */
type DateText = { day: number | null; month: number | null; year: number | null; weekday: number | null; rest: string };

/**
 * "01.12.2026 SALI", "18.12..2026 Cuma", "04-12-2026", "07 ARALIK PAZARTESİ",
 * "Carsamba 2 Aralık 2026", "3.12.2026(DR.MUSTAFA HÜR)", "PAZARTESİ". Tarihten
 * sonra başlık (hekim, bireysel) dışında bir şey yazıyorsa tarih değildir:
 * "19 Mayıs Apt" firmadır.
 */
function dateText(raw: string): DateText | null {
  const text = foldLetters(raw);
  const separator = "[\\s.,/–-]";
  const weekday = `(?:${separator}*(${WEEKDAY_SOURCE})(?![a-z])\\.?)?`;
  const numeric = new RegExp(`^\\s*(?:(${WEEKDAY_SOURCE})${separator}+)?(\\d{1,2})${separator}+(\\d{1,2})${separator}+(20\\d{2})(?!\\d)${weekday}`).exec(text);
  const named = new RegExp(
    `^\\s*(?:(${WEEKDAY_SOURCE})${separator}+)?(?:(\\d{1,2})${separator}*)?(${MONTH_SOURCE})(?![a-z])(?:${separator}*(\\d{2,4})\\.*(?!\\d))?${weekday}`,
  ).exec(text);
  const bare = new RegExp(`^\\s*(?:(20\\d{2})${separator}+)?(${WEEKDAY_SOURCE})\\s*$`).exec(text);
  let found: DateText | null = null;
  const day = (value: string | undefined) => (value && Number(value) >= 1 && Number(value) <= 31 ? Number(value) : null);
  if (numeric) {
    const month = Number(numeric[3]);
    if (month < 1 || month > 12 || !day(numeric[2])) return null;
    found = {
      day: day(numeric[2]),
      month: month - 1,
      year: Number(numeric[4]),
      weekday: weekdayOf(numeric[1] ?? numeric[5] ?? ""),
      rest: raw.slice(numeric[0].length),
    };
  } else if (named) {
    found = {
      day: day(named[2]),
      month: MONTH_NAMES.indexOf(named[3].slice(0, 3)),
      year: /^20\d{2}$/.test(named[4] ?? "") ? Number(named[4]) : null,
      weekday: weekdayOf(named[1] ?? named[5] ?? ""),
      rest: raw.slice(named[0].length),
    };
    // "KASIM AYI", "ARALIK 2026": gün yazmıyorsa gün adı olmalı
    if (!found.day && found.weekday === null) return null;
  } else if (bare) {
    found = { day: null, month: null, year: null, weekday: weekdayOf(bare[2]), rest: "" };
  }
  if (!found) return null;
  found.rest = clean(found.rest.replace(/^[\s.,–-]+(?=[\s.,–-]*$)/, ""));
  return !found.rest || /^[\s–-]*(\(|(dr|uzm?|bireysel)(?![a-z]))/.test(foldLetters(found.rest)) ? found : null;
}

const DAY_MS = 86_400_000;
const isoDate = (time: number) => new Date(time).toISOString().slice(0, 10);
const weekdayOfDate = (date: string) => new Date(date).getUTCDay();
const validDate = (year: number, month: number, day: number): string | null => {
  const date = new Date(Date.UTC(year, month, day));
  return date.getUTCDate() === day ? isoDate(date.getTime()) : null;
};
/** "7 Aralık" */
const dayMonth = (date: string) =>
  new Date(date).toLocaleDateString("tr-TR", { day: "numeric", month: "long", timeZone: "UTC" });

type CheckHead = { row: number; col: number; category: ExcelCheckCategory };
type DateCell = { row: number; col: number; date: string; head: string };
type RawDate = { row: number; col: number; written: string; date: string | null; text: DateText | null };

/**
 * Hücrelerdeki tarihleri kesinleştirir. Uzman geçen ayın dosyasını kopyalayınca
 * ay ya da yıl eski kalabiliyor (7 Aralık Pazartesi yerine 07.10.2026). Açık
 * ayda aynı gün, yazan gün adına ya da sütunun gününe uyuyorsa o gün sayılır.
 */
function resolveDates(sheet: ExcelJS.Worksheet, month: string, warnings: string[]): DateCell[] {
  const cells: RawDate[] = [];
  sheet.eachRow((row, rowNumber) =>
    row.eachCell((cell, col) => {
      if (cell.isMerged && cell.master.address !== cell.address) return;
      const value = cell.value && typeof cell.value === "object" && "result" in cell.value ? cell.value.result : cell.value;
      if (value instanceof Date) {
        // Yanlış yazılmış tarih (ör. 23102026 sayısı) binlerce yıl sonrasını gösterir
        const year = value.getUTCFullYear();
        if (year < 2000 || year >= 2100) return;
        const date = isoDate(value.getTime());
        cells.push({ row: rowNumber, col, date, text: null, written: date.split("-").reverse().join(".") });
        return;
      }
      const written = cellText(cell);
      const text = written ? dateText(written) : null;
      if (!text) return;
      const date = text.day && text.month !== null && text.year ? validDate(text.year, text.month, text.day) : null;
      cells.push({ row: rowNumber, col, date, text, written });
    }),
  );

  const [targetYear, targetMonth] = [Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1];
  const first = Date.UTC(targetYear, targetMonth, 1);
  const last = Date.UTC(targetYear, targetMonth + 1, 0);
  /** Açık ay ve onu tamamlayan haftalar */
  const near = (date: string) => Date.parse(date) >= first - 6 * DAY_MS && Date.parse(date) <= last + 6 * DAY_MS;

  // Yılı yazılmamış tarih: aya en yakın yıl
  for (const cell of cells) {
    const text = cell.text;
    if (cell.date || !text?.day || text.month === null) continue;
    const years = [targetYear - 1, targetYear, targetYear + 1]
      .map((year) => validDate(year, text.month!, text.day!))
      .filter((date): date is string => date !== null)
      .sort((a, b) => Math.abs(Date.parse(a) - first) - Math.abs(Date.parse(b) - first));
    cell.date = years[0] ?? null;
  }
  // Gün adı da yılı da yoksa ("29.Ara") aynı satırda o haftadan bir tarih olmalı
  const isShort = (cell: RawDate) => cell.text !== null && cell.text.year === null && cell.text.weekday === null;
  const dated = cells.filter(
    (cell) =>
      // Aynı tarih hem yazıyla hem yanında tarih olarak yazılmışsa ikincisi alınır
      !(cell.text && cells.some((other) => !other.text && other.row === cell.row && Math.abs(other.col - cell.col) === 1 && other.date === cell.date)) &&
      (!isShort(cell) ||
      cells.some(
        (other) =>
          other.row === cell.row && !isShort(other) && other.date && cell.date &&
          Math.abs(Date.parse(other.date) - Date.parse(cell.date)) <= 6 * DAY_MS,
      )),
  );

  // Sütunun günü: açık aydaki tarihlerin çoğu aynı güne düşüyorsa
  const columnDay = new Map<number, number>();
  for (const col of new Set(dated.map((cell) => cell.col))) {
    const days = dated.filter((cell) => cell.col === col && cell.date && near(cell.date)).map((cell) => weekdayOfDate(cell.date!));
    const top = days.find((day) => days.filter((other) => other === day).length > days.length / 2);
    if (top !== undefined) columnDay.set(col, top);
  }
  /** Yanında yazan gün adı: hücrenin içinde ya da bir üst / alt satırda */
  const writtenDay = (cell: RawDate): number | null => {
    if (cell.text && cell.text.weekday !== null) return cell.text.weekday;
    for (const row of [cell.row + 1, cell.row - 1]) {
      if (row < 1) continue;
      const word = new RegExp(`^\\s*(${WEEKDAY_SOURCE})(?![a-z])`).exec(foldLetters(cellText(sheet.getCell(row, cell.col))));
      if (word) return weekdayOf(word[1]);
    }
    return null;
  };
  const expected = (cell: RawDate) => writtenDay(cell) ?? columnDay.get(cell.col) ?? null;

  const sure = new Map<RawDate, string>();
  const doubtful: RawDate[] = [];
  for (const cell of dated) {
    const day = expected(cell);
    const fits = cell.date !== null && (day === null || weekdayOfDate(cell.date) === day);
    if (cell.date && near(cell.date) && fits) sure.set(cell, cell.date);
    else doubtful.push(cell);
  }

  const moved = new Map<string, string[]>();
  for (const cell of doubtful) {
    const day = expected(cell);
    const used = (date: string) => [...sure.values()].includes(date);
    let date: string | null = null;
    if (cell.date && !near(cell.date) && day !== null) {
      const same = validDate(targetYear, targetMonth, Number(cell.date.slice(8)));
      if (same && weekdayOfDate(same) === day && !used(same)) date = same;
    }
    // Aynı haftanın kesin bir tarihinden sayılır: pazartesi, salının bir gün öncesidir
    if (!date && day !== null) {
      const beside = [...sure].find(([other]) => other.row === cell.row && columnDay.get(other.col) === weekdayOfDate(sure.get(other)!));
      if (beside) {
        const order = (weekday: number) => (weekday + 6) % 7;
        date = isoDate(Date.parse(beside[1]) + (order(day) - order(weekdayOfDate(beside[1]))) * DAY_MS);
      }
      // Yazan tarih bu aydaysa ve başka yerde yoksa uzmanın yazdığı geçerlidir
      if (cell.date && near(cell.date) && !used(cell.date)) date = cell.date;
      else if (date && used(date)) continue;
    }
    date ??= cell.date;
    if (!date || (cell.date === date && used(date) && near(date) && day !== null && weekdayOfDate(date) !== day)) continue;
    if (cell.date && cell.date !== date && near(date)) {
      const from = `${cell.date.slice(5, 7)}.${cell.date.slice(0, 4)}`;
      if (date.startsWith(month) && cell.date.slice(8) === date.slice(8)) moved.set(from, [...(moved.get(from) ?? []), date]);
      else if (date.startsWith(month)) {
        warnings.push(`${sheet.getCell(cell.row, cell.col).address} hücresinde "${cell.written}" yazıyor, ${dayMonth(date)} sayıldı.`);
      }
    }
    sure.set(cell, date);
  }
  for (const [from, dates] of moved) {
    const days = dates.sort().map((date) => Number(date.slice(8)));
    warnings.push(`Excel'de ${from} yazan günler ${dayMonth(dates[0]).split(" ")[1]} sayıldı: ${days.join(", ")}.`);
  }
  return [...sure].map(([cell, date]) => ({ row: cell.row, col: cell.col, date, head: cell.text?.rest ?? "" }));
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

/** month: takvimde açık olan ay ("2026-12"); yanlış yazılmış tarihler ona göre düzeltilir */
export async function readIsgCalendarExcel(buffer: Buffer, month: string): Promise<ExcelCalendar | null> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  // Açık ayın tarihleri en çok olan sayfa takvimdir
  let best: { sheet: ExcelJS.Worksheet; dates: DateCell[]; warnings: string[]; score: number } | null = null;
  for (const sheet of workbook.worksheets) {
    const warnings: string[] = [];
    const dates = resolveDates(sheet, month, warnings);
    const score = dates.length + 1000 * Math.min(8, dates.filter((cell) => cell.date.startsWith(month)).length);
    if (dates.length >= 5 && score > (best?.score ?? 0)) best = { sheet, dates, warnings, score };
  }
  return best && readSheet(best.sheet, best.dates, themeColors(workbook), best.warnings);
}

function readSheet(sheet: ExcelJS.Worksheet, dates: DateCell[], theme: (string | undefined)[], warnings: string[]): ExcelCalendar {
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
  const lastWeekRow = weeks[weeks.length - 1][0].row;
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
    checkRow <= lastWeekRow &&
    rowTexts(checkRow).every((cell) => !checkCategory(cell.text) || cell.col > lastDateCol);

  const heads: CheckHead[] = [];
  const isHead = (row: number, cell: { col: number; text: string }) => {
    // "OLKİM | iptal": firmanın yanındaki açıklama başlık değildir
    const left = cell.col > 1 ? text(row, cell.col - 1) : "";
    return checkCategory(cell.text) !== null && (!left || checkCategory(left) !== null);
  };
  if (checkRow <= sheet.rowCount) {
    for (const cell of rowTexts(checkRow)) {
      const category = checkCategory(cell.text);
      if (category) heads.push({ row: checkRow, col: cell.col, category });
    }
  }
  // Başlıklar farklı satırlarda da olabilir: takvimin altında tek tek aranır
  if (!beside) {
    for (let row = Math.min(checkRow, lastWeekRow + 2); row <= sheet.rowCount; row += 1) {
      for (const cell of rowTexts(row)) {
        if (cell.col > lastDateCol + 1 || row === checkRow || !isHead(row, cell)) continue;
        // Açıklama sütununda ("iptal") alt alta yazılanlar başlık değildir
        if (heads.some((head) => head.col === cell.col - 1 && head.row < row)) continue;
        const category = checkCategory(cell.text)!;
        if (category === "IPTAL" && !/^iptal(ler)?( (olan )?firmalar)?$/.test(normalizeSearch(cell.text))) continue;
        heads.push({ row, col: cell.col, category });
      }
    }
  }
  // Uzun liste iki sütun sağda başlıksız sürebilir ("yazmadıkları" → A ve C)
  for (const head of beside ? [] : [...heads]) {
    const col = head.col + 2;
    if (col > lastDateCol || heads.some((other) => other.col === col || other.col === head.col + 1)) continue;
    if (text(head.row, col) || !text(head.row + 1, col) || !isEmptyNote(text(head.row + 1, col + 1) || "-")) continue;
    heads.push({ ...head, col });
  }
  const calendarEnd = beside || !heads.length ? sheet.rowCount + 1 : Math.min(...heads.map((head) => head.row));
  /** Tablonun satırları: aynı sütundaki bir sonraki başlığa kadar */
  const headRows = (head: CheckHead) => {
    const next = heads.filter((other) => other.col === head.col && other.row > head.row).map((other) => other.row);
    return { from: head.row + 1, to: Math.min(sheet.rowCount + 1, ...next) };
  };

  // Takvimin altında hangi tabloya ait olduğu yazmayan kayıtlar tahmin edilmez, söylenir
  const loose: string[] = [];
  for (let row = calendarEnd; !beside && row <= sheet.rowCount; row += 1) {
    for (const col of new Set(dates.map((cell) => cell.col))) {
      const value = text(row, col);
      const inTable = heads.some((head) => (head.col === col || head.col === col - 1) && row >= head.row && row < headRows(head).to);
      if (value && !inTable && !/^firmalar\b/.test(normalizeSearch(value))) loose.push(value);
    }
  }
  if (loose.length) {
    warnings.push(`Takvimin altında başlığı yazılmamış ${loose.length} kayıt atlandı: ${loose.join(", ")}.`);
  }

  // Renklerin anlamı: kontrol tablolarının başlık ve satır renkleri
  const legend: { hue: number; category: ExcelCheckCategory }[] = [];
  for (const head of heads) {
    for (let row = head.row; row < headRows(head).to; row += 1) {
      const hue = text(row, head.col) ? fillHue(sheet.getCell(row, head.col), theme) : null;
      if (hue !== null && !legend.some((item) => item.hue === hue)) legend.push({ hue, category: head.category });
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

  const title = rowTexts(1)[0]?.text ?? sheet.name;
  // Dosyada bir yerde "DR CÜNEYT" yazıyorsa "CÜNEYT BEY" de hekimdir
  const doctors = new Set<string>();
  for (let row = 1; row < calendarEnd; row += 1) {
    for (const cell of rowTexts(row)) {
      const name = isDoctorOnly(cell.text) ? readHeader(cell.text, title).companion : null;
      if (name && name.length > 4) doctors.add(normalizeSearch(name.slice(4)));
    }
  }
  const header = (value: string): HeaderInfo => {
    const known = /^(\S+)\s+(bey|han[ıiIİ]m)$/iu.exec(value);
    return readHeader(known && doctors.has(normalizeSearch(known[1])) ? `DR ${known[1]}` : value, title);
  };
  const byDate = new Map<string, ExcelDay>();
  const list = readFirmList(sheet, weeks[0], calendarEnd, rowTexts);

  // Tarih, firmaların sağındaki sütunda mı: "GÜLŞAH (BİREYSEL) | 09.12.2026"
  const titled = dates.filter((cell) => {
    const left = cell.col > 1 ? text(cell.row, cell.col - 1) : "";
    return left && !dateText(left) && normalizeSearch(left) !== "bolge";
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
      // "FİRMALAR" altında üç satır boşsa hafta boştur; aşağıdakiler ayrı bir nottur
      if (listStart && gap >= listStart + 3) gap = listStart;
      while (gap < end && filled(gap)) gap += 1;
      const rest = week.flatMap((day) =>
        Array.from({ length: Math.max(0, end - gap) }, (_, i) => text(gap + i, day.col)).filter(
          (value) => value && !/^firmalar\b/.test(normalizeSearch(value)),
        ),
      );
      if (rest.length) {
        warnings.push(`Son haftanın altında tarihi ya da başlığı olmayan ${rest.length} kayıt atlandı: ${rest.join(", ")}.`);
        end = gap;
      }
    }

    // Günler gibi "FİRMALAR" ile başlayan ama tarihi olmayan sütun: hangi gün
    // olduğu tahmin edilmez, içindekilerin atlandığı söylenir
    for (const head of listStart ? rowTexts(listStart - 1) : []) {
      if (normalizeSearch(head.text) !== "firmalar" || head.col > saturday || week.some((day) => day.col === head.col)) continue;
      const names: string[] = [];
      for (let row = listStart; row < end; row += 1) {
        const name = text(row, head.col);
        if (name && normalizeSearch(name) !== "firmalar") names.push(name);
      }
      if (!names.length) continue;
      const at = sheet.getCell(listStart - 1, head.col).address;
      warnings.push(`${at} sütununda tarih yazmıyor, ${names.length} firma atlandı: ${names.join(", ")}.`);
    }

    for (const { row: dateRow, col: dateCol, date, head: dateHead } of week) {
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
      const sideTitles = [dateRow, Math.max(listStart - 1, dateRow)].map((row) => normalizeSearch(text(row, dateCol + 1)));
      const sides = Array.from({ length: Math.max(0, last - start) }, (_, i) => text(start + i, dateCol + 1)).filter(Boolean);
      const regional =
        sideTitles.some((value) => /^bolge(si)?$/.test(value)) ||
        (width > 1 && sides.length > 1 && sides.every((value) => PLACES.has(normalizeSearch(value))));
      if (regional) {
        const regions = new Map<string, string>();
        for (let row = start; row < last; row += 1) {
          const value = text(row, dateCol + 1);
          if (value && text(row, col)) regions.set(normalizeSearch(value), value.toLocaleUpperCase("tr-TR"));
        }
        day.region = [...regions.values()].join(", ");
      }

      // Başlık: gün adı, kiminle, bölge. "FİRMALAR" yazmayan düzende başlık,
      // tarihin hemen altında onunla aynı renkteki satırlardır
      const dateFill = fillKey(sheet.getCell(dateRow, dateCol));
      let dayHeadEnd = headEnd;
      if (!listStart && !shifted && dateFill) {
        dayHeadEnd = dateRow + 1;
        while (dayHeadEnd < Math.min(last, dateRow + 4) && fillKey(sheet.getCell(dayHeadEnd, col)) === dateFill) dayHeadEnd += 1;
        start = dayHeadEnd;
      }
      const setHeader = (value: string) => {
        const info = header(value);
        // Hekim ya da bireysel yoksa "EĞİTİM", "OFİS" bölge değil gün işidir
        const item = info.companion ? null : toItem(info.region);
        if (item && info.region && item.kind !== "VISIT") add(item);
        else if (info.region && !normalizeSearch(day.region).includes(normalizeSearch(info.region))) {
          day.region = [day.region, info.region].filter(Boolean).join(" ");
        }
        if (info.companion && (info.doctor || !day.companion)) day.companion = info.companion;
      };
      if (dateHead) setHeader(dateHead);
      for (let row = dateRow + 1; !shifted && row < dayHeadEnd; row += 1) {
        const value = text(row, col);
        if (value && !/^firmalar\b/.test(normalizeSearch(value))) setHeader(value);
      }

      // Firmalar
      const unknown = new Set<ExcelItem>();
      const visitCount = () => day.items.filter((item) => item.kind === "VISIT").length;
      // Liste uzayınca firmalar ikinci sütuna da yazılabiliyor; sayı, hekim ve açıklama değilse firmadır
      const extra: ExcelItem[] = [];
      const sideFirm = (row: number) => {
        const cell = sheet.getCell(row, col + 1);
        const value = cellText(cell);
        if (!value || regional || isSideNote(value)) return;
        const mark = markOf(fillHue(cell, theme), legend);
        extra.push({ ...toItem(value), mark });
      };
      for (let row = start; row < last; row += 1) {
        const [first = "", ...lines] = cellLines(sheet.getCell(row, col));
        const solo = /\s*\(b[iİ]reysel\)$/iu;
        const value = first.replace(solo, "");
        if (solo.test(first)) day.companion ??= "Bireysel";
        const key = normalizeSearch(value);
        if (width > 1 && !shifted) sideFirm(row);
        if (!value || WEEKDAYS.has(key) || /^firmalar\b/.test(key)) continue;
        // "DR ALİ", "CÜNEYT HOCA", "BİREYSEL" ziyaret değil, günün kiminlesidir.
        // Listenin başında tarihle aynı renkteki satır da başlıktır
        const heading = dateFill !== null && fillKey(sheet.getCell(row, col)) === dateFill && readHeader(value, title).doctor;
        if (isDoctorOnly(value) || isSolo(value) || (!visitCount() && (heading || (!listStart && doctorName(value))))) {
          const info = readHeader(value, title);
          if (!day.companion || (!visitCount() && info.doctor)) day.companion = info.companion;
          if (info.region) day.region = [day.region, info.region].filter(Boolean).join(" ");
          continue;
        }
        if (key.length < 2) {
          warnings.push(`${sheet.getCell(row, col).address} hücresindeki "${value}" firma adı değil, atlandı.`);
          continue;
        }
        // "(2 ŞUBE)", "ATAMA YAPTIRILAMIYOR": üstteki firmanın açıklaması
        const above = day.items.at(-1);
        if (above && (/^\(.*\)$/.test(value) || /yaptirilamiyor/.test(key))) {
          above.note = [above.note, value.replace(/^\(|\)$/g, "")].filter(Boolean).join(", ");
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
            // "DR GÖTÜRÜYORUM": hekimin adı değil
            item.physicianName = doctor && !/^dr goturuyorum/.test(normalizeSearch(text(row, col + 1))) ? `Dr. ${doctor}` : (list.get(compactKey(value))?.physician ?? null);
          } else if (!day.companion && !isSolo(text(row, col + 1))) {
            // Kiminle gidildiği yazılmamış: günün başlığına da güvenilmez
            unknown.add(item);
          }
        }
        // Hücreye eklenmiş Excel notu: "uzman şeyma"
        const comment = sheet.getCell(row, col).note as string | { texts?: { text: string }[] } | undefined;
        const remark = typeof comment === "string" ? comment : (comment?.texts ?? []).map((part) => part.text).join("");
        if (item.kind === "VISIT" && clean(remark)) {
          item.note = [item.note, clean(remark.replace(/^\s*[^\n:]{1,40}:\s*\n/, ""))].filter(Boolean).join(", ");
        }
        if (item.kind === "VISIT" && width > 1 && !shifted) {
          const side = text(row, col + 1);
          if (side && isRemark(side)) item.note = [item.note, side].filter(Boolean).join(", ");
        }
        add(item);
      }
      for (const item of extra) add(item);

      // "Sürekli ziyaret gerekmeyen", "ARADA GİDİLECEK FİRMALAR": o günün ziyareti değil, hatırlatma listesidir
      const listTitle = `${day.region} ${listStart ? text(listStart - 1, col) : ""}`;
      if (/ziyaret gerekmeyen|arada gidil/.test(normalizeSearch(listTitle))) {
        const skipped = day.items.filter((item) => item.kind === "VISIT").map((item) => item.name);
        if (skipped.length) {
          warnings.push(
            `${dayMonth(date)} gününün altında "arada gidilecek / sürekli ziyaret gerekmeyen" firmalar yazıyor, ${skipped.length} firma ziyaret sayılmadı: ${skipped.join(", ")}.`,
          );
        }
        day.items = day.items.filter((item) => item.kind !== "VISIT");
        if (/ziyaret gerekmeyen/.test(normalizeSearch(day.region))) day.region = "";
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
  // "GÜRSU  2", "ETAP 5": adların üçte birinden çoğu sayıyla bitiyorsa çalışan sayısıdır
  const spaced = /\s+\d+$/;
  const names = new Set(visits.map((item) => item.name));
  const stripSpaced = [...names].filter((name) => spaced.test(name)).length > Math.max(5, names.size / 3);
  for (const item of visits) {
    if (strip) item.name = item.name.replace(counted, "");
    if (stripSpaced) item.name = item.name.replace(spaced, "");
    item.name = item.name.replace(/^[\s-]+|[\s-]+$/g, "").toLocaleUpperCase("tr-TR") || item.name;
  }

  return {
    title,
    days: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
    checks: heads.flatMap((head) => readChecks(head, headRows(head), heads, text)),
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

/** "yazmamış", "iptal", "2 kere yazılmış": tablonun başlığını yineleyen açıklama not sayılmaz */
const isEmptyNote = (note: string) =>
  /^((yaz(il)?ma?m\w*|(firma )?iptal( edilmis)?|(\d+ (kere|kez)|tekrarli) yaz\w*)\s*)?$/.test(normalizeSearch(note));

function readChecks(
  head: CheckHead,
  rows: { from: number; to: number },
  heads: CheckHead[],
  text: (row: number, col: number) => string,
): ExcelCheck[] {
  const checks: ExcelCheck[] = [];
  for (let row = rows.from; row < rows.to; row += 1) {
    const cell = text(row, head.col);
    if (!cell) continue;
    // "ELİF MAK. /KAYAEREN": firma ve açıklaması aynı hücrede
    const parts = /^(.+?)\s+\/\s*([^/]+)$/.exec(cell);
    const value = parts ? parts[1] : cell;
    // Yandaki sütunun başlığı yoksa orası bu tablonun açıklamasıdır
    const noteCol = head.col + 1;
    const beside = heads.some((other) => other.col === noteCol) ? "" : text(row, noteCol);
    const note = [parts?.[2] ?? "", beside].filter((part) => !isEmptyNote(part)).join(", ");
    checks.push({ category: head.category, text: value.slice(0, 300), note: note.slice(0, 300) || null });
  }
  return checks;
}
