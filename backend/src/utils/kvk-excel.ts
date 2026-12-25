import ExcelJS from "exceljs";

import type { KvkBilling, KvkDocument, KvkTracking } from "../generated/prisma/client.js";
import { normalizeSearch } from "./customer-search.js";

/**
 * "KVK YÖNETİM" Excel'ini okur (veritabanına dokunmaz).
 * - TABLO: uzmanlar yan yana, altlarında renkli firmalar, PROKVK ve S sütunları
 * - SÖZLEŞME: her satır bir firma; sütunlar başlık yazısından bulunur
 * VERBİS kullanıcı adı ve parolası OKUNUP TAŞINMAZ; yalnız dolu olup olmadığına bakılır.
 */

export type KvkExcelFirm = {
  row: string;
  name: string;
  shortName: string | null;
  expert: string | null;
  tracking: KvkTracking;
  billing: KvkBilling;
  notStarted: boolean;
  inAudit: boolean;
  mustVisitMonthly: boolean;
  startYear: number | null;
  returning: boolean;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  description: string | null;
  signedBy: string | null;
  consultingDocument: KvkDocument;
  consultingNo: string | null;
  contractDate: string | null;
  contractDateText: string | null;
  endDate: string | null;
  durationMonths: number | null;
  autoRenew: boolean | null;
  prokvkDocument: KvkDocument;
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
  currentFee: string | null;
  /** Sarı hücre: faturası kesildi */
  currentFeeInvoiced: boolean | null;
  auditFee: string | null;
  auditCount: number | null;
  expertHistory: string | null;
  verbisRegistered: boolean | null;
  years: { year: number; fee: string | null; training: string | null; feeInvoiced: boolean | null }[];
  notes: { text: string; date: string | null }[];
};

export type KvkExcelResult = { experts: string[]; firms: KvkExcelFirm[]; warnings: string[] };

export class KvkExcelError extends Error {}

/* ---------- Hücre yardımcıları ---------- */

type Color = "pink" | "sky" | "green" | "blue" | "red" | "gray" | "purple" | "orange" | "yellow" | null;

const ARGB: Record<string, Color> = {
  "76E3FF": "sky", "92D050": "green", "0070C0": "blue", FF0000: "red", "7030A0": "purple", FFFF00: "yellow",
};

/** Excel dolgu rengi. Pembe ve turuncu, temanın aynı renginin açık ve koyu tonudur. */
function colorOf(cell: ExcelJS.Cell): Color {
  const fill = cell.fill;
  if (!fill || fill.type !== "pattern" || fill.pattern !== "solid") return null;
  const fg = fill.fgColor as { argb?: string; theme?: number; tint?: number } | undefined;
  if (fg?.argb) return ARGB[fg.argb.slice(-6).toUpperCase()] ?? null;
  if (fg?.theme === 5) return (fg.tint ?? 0) > 0.2 ? "pink" : "orange";
  if (fg?.theme === 0) return (fg.tint ?? 0) < -0.2 ? "gray" : null;
  return null;
}

function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function textOf(cell: ExcelJS.Cell): string | null {
  const value = cell.value;
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return isoDate(value).split("-").reverse().join(".");
  const text = (cell.text ?? "").toString().replace(/\r/g, "").trim();
  return text || null;
}

function validDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && year >= 2000 && year < 2100 ? isoDate(date) : null;
}

const MONTHS = ["ocak", "subat", "mart", "nisan", "mayis", "haziran", "temmuz", "agustos", "eylul", "ekim", "kasim", "aralik"];

/** "02.01.2026-26.12.2019" → en geç tarih; "aralık'19" → 2019-12-01 */
export function parseKvkDate(value: string | null): string | null {
  if (!value) return null;
  const dates = [...value.matchAll(/(\d{1,2})\.(\d{1,2})\.(\d{4})/g)]
    .map((m) => validDate(Number(m[3]), Number(m[2]), Number(m[1])))
    .filter((d): d is string => d !== null)
    .sort();
  if (dates.length) return dates.at(-1)!;
  const named = normalizeSearch(value).match(/^([a-z]+) (\d{2}|\d{4})$/);
  const month = named ? MONTHS.indexOf(named[1]) + 1 : 0;
  return month ? validDate(Number(named![2]) % 2000 + 2000, month, 1) : null;
}

/** "2 YIL" → 24, "12 AY" → 12 */
export function parseKvkMonths(value: string | null): number | null {
  const match = normalizeSearch(value ?? "").match(/^(\d+) ?(yil|ay)/);
  return match ? Number(match[1]) * (match[2] === "yil" ? 12 : 1) : null;
}

/** "VAR…" / "YOK…"; ikisi de değilse bilinmiyor */
function yesNo(value: string | null): boolean | null {
  const key = normalizeSearch(value ?? "");
  return key.startsWith("var") ? true : key.startsWith("yok") ? false : null;
}

function documentOf(value: string | null): KvkDocument | null {
  const key = normalizeSearch(value ?? "");
  if (/fotokopi|taranmis/.test(key)) return "COPY";
  return key.startsWith("var") ? "ORIGINAL" : null;
}

const AMOUNT = /^(?:AYLIK|YILLIK)?\s*\d[\d.,]*\s*(?:TL|₺)?(?:\s*\+\s*KDV)?/i;

/** Uzun ücret hücresinde tutar ile yazışma karışık: tutar ayrılır, tamamı nota yazılır */
function feeOf(cell: ExcelJS.Cell): { fee: string | null; note: string | null } {
  if (typeof cell.value === "number") return { fee: `${cell.value.toLocaleString("tr-TR")} TL`, note: null };
  const text = textOf(cell);
  if (!text || text.length <= 60) return { fee: text, note: null };
  return { fee: text.match(AMOUNT)?.[0].trim() || null, note: text };
}

/* ---------- TABLO ---------- */

type BoardFirm = {
  raw: string;
  name: string;
  expert: string;
  color: Color;
  prokvk: KvkDocument;
  consulting: boolean;
  inAudit: boolean;
  star: boolean;
  startYear: number | null;
  returning: boolean;
};

/** Ad hücresine yazılmış açıklamayı atar: "ÖRNEK KALIP-İADE GÖNDERDİ 13.11.2026" → "ÖRNEK KALIP" */
function cleanBoardName(part: string): string {
  const text = part.replace(/\*\s*\d*\s*$/, "").replace(/-\s*(İADE|ULAŞIL|İPTAL|FATURA).*$/iu, "").replace(/-\s*$/, "");
  const list = text.replace(/\s+/g, " ").trim().split(" ");
  // Ad büyük harfle yazılır; küçük harfle başlayan yerden sonrası nottur
  const cut = list.findIndex((word, index) => index > 0 && /^\p{Ll}/u.test(word));
  return (cut > 0 ? list.slice(0, cut) : list).join(" ");
}

/** "*4 ÖRNEK METAL", "6T-ÖRNEK TEKSTİL", "ÖRNEK MODA &DENEME GİYİM *2" */
export function parseKvkBoardName(raw: string) {
  const match = raw.trim().match(/^(\*)?\s*(?:(\d)(T)?(?=[\s-])[\s-]*)?(.*)$/is)!;
  const names = match[4]
    .replace(/\([^)]*\)?/g, " ")
    .split("&")
    .map(cleanBoardName)
    .filter(Boolean);
  return {
    star: Boolean(match[1]),
    startYear: match[2] ? 2020 + Number(match[2]) : null,
    returning: Boolean(match[3]),
    names,
  };
}

function readBoard(sheet: ExcelJS.Worksheet) {
  const experts: string[] = [];
  const firms: BoardFirm[] = [];
  const header = sheet.getRow(1);
  for (let column = 2; column <= sheet.columnCount; column += 1) {
    if (normalizeSearch(textOf(header.getCell(column)) ?? "") !== "prokvk") continue;
    const expert = textOf(header.getCell(column - 1));
    if (!expert) continue;
    experts.push(expert);
    let inAudit = false;
    for (let row = 2; row <= sheet.rowCount; row += 1) {
      const cell = sheet.getRow(row).getCell(column - 1);
      const raw = textOf(cell);
      if (!raw) continue;
      if (normalizeSearch(raw) === "denetim surecinde") {
        inAudit = true;
        continue;
      }
      const color = colorOf(cell);
      const documentCell = sheet.getRow(row).getCell(column);
      const documentText = normalizeSearch(textOf(documentCell) ?? "");
      const prokvk: KvkDocument =
        colorOf(documentCell) === "orange" || documentText === "f"
          ? "COPY"
          : colorOf(documentCell) === "purple" || documentText.startsWith("a")
            ? "ORIGINAL"
            : "NONE";
      const consulting = normalizeSearch(textOf(sheet.getRow(row).getCell(column + 1)) ?? "") === "x";
      // Renksiz, işaretsiz hücre firma değil açıklamadır
      if (!color && prokvk === "NONE" && !consulting && raw.length > 60) continue;
      const parsed = parseKvkBoardName(raw);
      for (const name of parsed.names) {
        firms.push({ raw, name, expert, color, prokvk, consulting, inAudit, star: parsed.star, startYear: parsed.startYear, returning: parsed.returning });
      }
    }
  }
  return { experts, firms };
}

/* ---------- SÖZLEŞME ---------- */

type Column = "verbis" | "fee" | "training" | "note" | keyof KvkExcelFirm;

/** Başlık yazısı → alan. Sıra önemli: özel olan önce. */
const HEADERS: [RegExp, Column][] = [
  [/verbis/, "verbis"],
  [/^20\d\d.*egitim/, "training"],
  [/^20\d\d/, "fee"],
  [/^ozel not/, "note"],
  [/^prokvk sozlesme sira/, "prokvkNo"],
  [/^prokvk hesap/, "prokvkOpenedAt"],
  [/^prokvk ?otomatik/, "prokvkAutoRenew"],
  [/^prokvk tufe/, "prokvkCpi"],
  [/^prokvk ?sozlesme ?suresi/, "prokvkMonths"],
  [/^prokvk ?sozlesme/, "prokvkNote"],
  [/sozlesme sira no/, "consultingNo"],
  [/^sozlesme imzalanan/, "signedBy"],
  [/^firma adi/, "name"],
  [/^yetkili/, "contactName"],
  [/^iletisim/, "phone"],
  [/^mail/, "email"],
  [/^aciklama/, "description"],
  [/^adres/, "address"],
  [/^randevuya alan/, "meetingBy"],
  [/^randevuya giden/, "visitedBy"],
  [/^teklif verilen/, "offerText"],
  [/^sozlesme tarihi/, "contractDate"],
  [/^bitis tarihi/, "endDate"],
  [/^satisci/, "salesperson"],
  [/^otomatik uzama/, "autoRenew"],
  [/^sozlesme var/, "consultingDocument"],
  [/^sozlesme suresi/, "durationMonths"],
  [/^guncel danismanlik/, "currentFee"],
  [/^denetim ucreti/, "auditFee"],
  [/^denetim sayisi/, "auditCount"],
  [/^kvkk uzmani/, "expertHistory"],
];

const SIGNERS: Record<string, string> = { at: "Akkaş Teknoloji", ea: "Erkan Akkaş", "at ea": "Akkaş Teknoloji ve Erkan Akkaş" };

function emptyFirm(name: string, row: string): KvkExcelFirm {
  return {
    row, name, shortName: null, expert: null, tracking: "MONTHLY", billing: "OK", notStarted: false, inAudit: false,
    mustVisitMonthly: false, startYear: null, returning: false, contactName: null, phone: null, email: null, address: null,
    description: null, signedBy: null, consultingDocument: "NONE", consultingNo: null, contractDate: null, contractDateText: null,
    endDate: null, durationMonths: null, autoRenew: null, prokvkDocument: "NONE", prokvkNo: null, prokvkOpenedAt: null,
    prokvkNote: null, prokvkMonths: null, prokvkAutoRenew: null, prokvkCpi: null, salesperson: null, meetingBy: null, visitedBy: null,
    offerText: null, currentFee: null, currentFeeInvoiced: null, auditFee: null, auditCount: null, expertHistory: null, verbisRegistered: null, years: [], notes: [],
  };
}

function noteOf(text: string) {
  return { text, date: parseKvkDate(text.match(/^\s*\d{1,2}\.\d{1,2}\.\d{4}/)?.[0] ?? null) };
}

function readContracts(sheet: ExcelJS.Worksheet): KvkExcelFirm[] {
  const columns: { index: number; column: Column; year: number | null }[] = [];
  sheet.getRow(1).eachCell((cell, index) => {
    const key = normalizeSearch(textOf(cell) ?? "");
    const found = HEADERS.find(([pattern]) => pattern.test(key));
    if (found) columns.push({ index, column: found[1], year: Number(key.match(/^20\d\d/)?.[0]) || null });
  });
  const nameColumn = columns.find((c) => c.column === "name")?.index;
  if (!nameColumn) throw new KvkExcelError('SÖZLEŞME sayfasında "FİRMA ADI" sütunu bulunamadı.');

  const firms: KvkExcelFirm[] = [];
  for (let rowNo = 2; rowNo <= sheet.rowCount; rowNo += 1) {
    const row = sheet.getRow(rowNo);
    const name = textOf(row.getCell(nameColumn))?.replace(/\s+/g, " ");
    // Alttaki renk açıklaması firma değildir: yalnız ad hücresi dolu ve cümle gibi
    const filled = columns.filter((c) => textOf(row.getCell(c.index))).length;
    if (!name || (filled <= 6 && /sozlesme uzamis|renk/.test(normalizeSearch(name)))) continue;

    const firm = emptyFirm(name, `SÖZLEŞME ${rowNo}`);
    const years = new Map<number, { fee: string | null; training: string | null; feeInvoiced: boolean | null }>();
    const yearOf = (year: number) => years.get(year) ?? years.set(year, { fee: null, training: null, feeInvoiced: null }).get(year)!;
    let verbis = false;
    for (const { index, column, year } of columns) {
      const cell = row.getCell(index);
      const text = textOf(cell);
      if (column === "verbis") {
        verbis ||= text !== null;
        continue;
      }
      if (text === null) continue;
      switch (column) {
        case "name": break;
        case "note": firm.notes.push(noteOf(text)); break;
        case "training": yearOf(year!).training = text; break;
        case "fee": {
          const { fee, note } = feeOf(cell);
          yearOf(year!).fee = fee;
          if (fee) yearOf(year!).feeInvoiced = colorOf(cell) === "yellow";
          if (note) firm.notes.push({ ...noteOf(note), text: `${year} ücreti: ${note}` });
          break;
        }
        case "currentFee": case "auditFee": {
          const { fee, note } = feeOf(cell);
          firm[column] = fee;
          if (fee && column === "currentFee") firm.currentFeeInvoiced = colorOf(cell) === "yellow";
          if (note) firm.notes.push({ ...noteOf(note), text: `${column === "currentFee" ? "Güncel ücret" : "Denetim ücreti"}: ${note}` });
          break;
        }
        case "contractDate":
          firm.contractDate = parseKvkDate(text);
          firm.contractDateText = /^\d{1,2}\.\d{1,2}\.\d{4}$/.test(text) ? null : text;
          break;
        case "endDate": firm.endDate = parseKvkDate(text); break;
        case "prokvkOpenedAt": firm.prokvkOpenedAt = parseKvkDate(text); break;
        case "durationMonths": case "prokvkMonths": firm[column] = parseKvkMonths(text); break;
        case "autoRenew": case "prokvkAutoRenew": case "prokvkCpi": firm[column] = yesNo(text); break;
        case "consultingDocument": firm.consultingDocument = documentOf(text) ?? "NONE"; break;
        case "prokvkNote":
          firm.prokvkDocument = documentOf(text) ?? "NONE";
          firm.prokvkNote = normalizeSearch(text) === "var" ? null : text;
          break;
        case "auditCount": firm.auditCount = Number.isInteger(Number(text)) ? Number(text) : null; break;
        case "signedBy": firm.signedBy = SIGNERS[normalizeSearch(text)] ?? text; break;
        case "consultingNo": case "prokvkNo": case "contactName": case "phone": case "email": case "address": case "description":
        case "salesperson": case "meetingBy": case "visitedBy": case "offerText": case "expertHistory":
          firm[column] = text; break;
        default: break;
      }
    }
    firm.verbisRegistered = verbis;
    if (colorOf(row.getCell(nameColumn)) === "blue") firm.billing = "WAITING";
    if (colorOf(row.getCell(nameColumn)) === "red") firm.billing = "PROBLEM";
    firm.tracking = /aylik/.test(normalizeSearch(firm.currentFee ?? "aylik")) ? "MONTHLY" : "YEARLY";
    firm.years = [...years].filter(([, y]) => y.fee || y.training).map(([year, y]) => ({ year, ...y }));
    firms.push(firm);
  }
  return firms;
}

/* ---------- İki sayfayı birleştirme ---------- */

const words = (name: string) => normalizeSearch(name).split(" ").filter(Boolean);

/** TABLO'daki kısa adın SÖZLEŞME'deki satırı: ilk kelime aynı, ortak kelimesi en çok olan */
function findContract(name: string, contracts: KvkExcelFirm[], used: Set<KvkExcelFirm>) {
  const target = words(name);
  const scored = contracts
    .filter((firm) => !used.has(firm) && words(firm.name)[0] === target[0])
    .map((firm) => ({ firm, score: target.filter((word) => words(firm.name).includes(word)).length }))
    .sort((a, b) => b.score - a.score);
  if (!scored.length || (scored[1] && scored[1].score === scored[0].score)) return null;
  return scored[0].firm;
}

function applyBoard(firm: KvkExcelFirm, board: BoardFirm, warnings: string[]) {
  firm.shortName = board.name;
  firm.expert = board.expert;
  firm.inAudit = board.inAudit;
  firm.mustVisitMonthly = board.star;
  firm.startYear = board.startYear;
  firm.returning = board.returning;
  if (board.prokvk !== "NONE") firm.prokvkDocument = board.prokvk;
  if (board.consulting && firm.consultingDocument === "NONE") firm.consultingDocument = "ORIGINAL";
  switch (board.color) {
    case "pink": firm.tracking = "MONTHLY"; break;
    case "sky": firm.tracking = "PERIODIC"; break;
    case "green": firm.tracking = "YEARLY"; break;
    case "blue": firm.tracking = "YEARLY"; firm.billing = "WAITING"; break;
    case "red": firm.billing = "PROBLEM"; break;
    case "gray": firm.notStarted = true; break;
    default: firm.tracking = "YEARLY_NEW";
  }
  if (board.color === "green" && firm.billing === "WAITING") {
    warnings.push(`${board.name}: TABLO'da yeşil, SÖZLEŞME'de koyu mavi. "Fatura bekliyor" alındı.`);
  }
  if (board.raw.length > 35 || /ULAŞIL|İADE|İPTAL/iu.test(board.raw)) firm.notes.push({ text: `TABLO'daki ad: ${board.raw}`, date: null });
  const first = words(board.expert)[0];
  const current = words(firm.expertHistory ?? "")[0];
  if (current && first && current !== first) {
    warnings.push(`${board.name}: uzman TABLO'da ${board.expert}, SÖZLEŞME'de "${firm.expertHistory}". TABLO alındı.`);
  }
}

export async function readKvkExcel(buffer: Buffer): Promise<KvkExcelResult> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  } catch {
    throw new KvkExcelError("Dosya okunamadı. Excel (.xlsx) dosyası seçin.");
  }
  const sheets = workbook.worksheets.map((sheet) => ({ sheet, key: normalizeSearch(sheet.name) }));
  const boardSheet = sheets.find((s) => s.key.startsWith("tablo"))?.sheet;
  const contractSheet = sheets.find((s) => s.key.startsWith("sozlesme"))?.sheet;
  if (!boardSheet && !contractSheet) {
    throw new KvkExcelError('Dosyada "TABLO" ya da "SÖZLEŞME" sayfası bulunamadı.');
  }

  const warnings: string[] = [];
  const contracts = contractSheet ? readContracts(contractSheet) : [];
  const board = boardSheet ? readBoard(boardSheet) : { experts: [], firms: [] };
  const used = new Set<KvkExcelFirm>();
  const extra: KvkExcelFirm[] = [];
  for (const item of board.firms) {
    let firm = findContract(item.name, contracts, used);
    if (!firm) {
      firm = emptyFirm(item.name, `TABLO: ${item.expert}`);
      extra.push(firm);
      if (contractSheet) warnings.push(`${item.name}: SÖZLEŞME sayfasında bulunamadı, yalnız TABLO bilgileri alındı.`);
    }
    used.add(firm);
    applyBoard(firm, item, warnings);
  }
  if (boardSheet) {
    for (const firm of contracts) if (!used.has(firm)) warnings.push(`${firm.name}: TABLO'da yok, uzman atanmadan eklenir.`);
  }
  return { experts: board.experts, firms: [...contracts, ...extra], warnings };
}
