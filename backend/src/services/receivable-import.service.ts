/**
 * Cari borçlar: muhasebenin DİA'dan aldığı bakiye Excel'i.
 *
 * Kurallar
 * - Her yükleme o günün fotoğrafıdır (ReceivableImport + ReceivableBalance).
 *   Ekranda en son yükleme görünür; eskiler silinmez, firma geçmişi için kalır.
 *   Firma kaydına (Customer) hiçbir şey yazılmaz.
 * - Sütunlar başlık adından bulunur; sıra önemli değil. DİA raporları başlıktan
 *   önce açıklama satırı içerebildiği için başlık satırı ilk 15 satırda aranır.
 *   Zorunlu: ünvan + (bakiye ya da borç). Diğerleri (birim, cari kodu, vergi no,
 *   telefon, vade, gecikme) varsa okunur.
 * - "Firma Adı" sütunu, Cari Aktarımı'ndaki gibi birimdir (AKER, OSGB…). Ünvan
 *   sütunu yoksa ünvan olarak kullanılır.
 * - Bakiye: artı = firma bize borçlu, eksi = alacaklı. "B/A" sütunu ya da
 *   tutarın yanındaki "(A)" alacaklı demektir. Bakiye sütunu yoksa borç - alacak.
 * - Telefon: önce cep telefonu sütunu, sonra diğer telefon sütunları. İlk Türkiye
 *   cep numarası (5XX…) 905XXXXXXXXX olarak saklanır; sabit hatta WhatsApp gitmez.
 * - Kokpit firmasıyla eşleşme: aynı vergi no / TC (birden fazlaysa ünvanı benzeyen),
 *   numara yoksa ya da tutmazsa şirket ekleri hariç aynı ünvan (tek firma).
 * - TC kimlik no saklanmaz, yalnızca eşleştirmede kullanılır.
 */
import { createHash } from "node:crypto";

import ExcelJS from "exceljs";

import { AppError } from "../errors/app-error.js";
import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
import { coreTokens, similar } from "../utils/customer-dedupe.js";
import { codeIndexKey, codeKeyOf, collectorKey } from "../utils/cari-code.js";
import { normalizeSearch } from "../utils/customer-search.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { todayInIstanbul } from "../utils/istanbul-date.js";
import { companyKey, type Db } from "./customer-registry.js";
import { kapsoStatus } from "./receivable-message.service.js";
import { relinkFirmRefs } from "./receivable-relink.service.js";
import { resolveUnitsByCode } from "./cari-code-units.js";
import {
  applyInferences,
  decide,
  effectiveBalance,
  paymentsRecent,
  paymentsThisMonth,
  DEFAULT_FIRM_STATE,
  firmRefOf,
  getRuleSettings,
  type RuleSettings,
  inferFromImport,
  loadFirmStates,
  summarizeFirm,
  summarizeInferences,
} from "./receivable-collection.service.js";

/* =================================================================
 * Excel okuma
 * ================================================================= */

type Field =
  | "title"
  | "unit"
  | "code"
  | "taxNumber"
  | "tcNo"
  | "mobile"
  | "phone"
  | "balance"
  | "debit"
  | "credit"
  | "side"
  | "dueDate"
  | "overdueDays"
  | "overdueAmount"
  // DİA'daki diğer sütunlar: yalnız gösterilir
  | "collector"
  | "customerStatus"
  | "workStatus"
  | "callStatus"
  | "yearCollected"
  | "nearDue";

/** Excel başlığı (normalizeSearch ile sadeleştirilmiş) -> alan */
const HEADER_ALIASES: Record<Field, string[]> = {
  title: [
    "unvan", "unvani", "cari unvan", "cari unvani", "cari hesap unvani", "firma unvani",
    "musteri unvani", "cari adi", "cari hesap adi", "musteri", "musteri adi",
  ],
  unit: [
    "grup sirketleri", "grup sirketi", "grup sirket", "grup sirketi adi", "grup sirket adi", "grup sirketleri adi",
    "firma adi", "birim", "birim adi", "sube", "sube adi", "sirket", "sirket adi", "firma", "firma kodu",
    "sirket kodu", "isletme", "isletme adi", "isletme kodu", "alt cari", "cari grubu", "grup", "kurum",
  ],
  code: ["cari kodu", "cari kart kodu", "cari hesap kodu", "cari kod", "kod", "kodu"],
  taxNumber: ["vergi numarasi", "vergi no", "vkn", "vergi kimlik no", "vergi kimlik numarasi"],
  tcNo: ["tc kimlik no", "tc no", "tckn", "tc kimlik numarasi", "tc"],
  mobile: [
    "cep telefonu", "cep tel", "cep", "cep no", "gsm", "gsm no", "mobil", "mobil telefon",
    "whatsapp", "cep telefon", "yetkili cep", "yetkili cep telefonu",
  ],
  phone: [
    "telefon", "telefon 1", "telefon1", "telefon 2", "telefon2", "tel", "tel 1", "tel 2",
    "is telefonu", "yetkili telefonu", "yetkili telefon",
  ],
  balance: [
    "bakiye", "bakiye tl", "net bakiye", "genel bakiye", "toplam bakiye", "kalan",
    "kalan bakiye", "bakiye tutari", "bakiye tutar", "borc bakiyesi", "bakiye try",
  ],
  debit: ["borc", "borc toplami", "toplam borc", "borc tl", "borc try"],
  credit: ["alacak", "alacak toplami", "toplam alacak", "alacak tl", "alacak try"],
  side: ["b a", "ba", "bakiye turu", "bakiye tipi", "borc alacak", "bakiye durumu"],
  dueDate: [
    "vade", "vade tarihi", "son vade", "son vade tarihi", "ortalama vade", "ort vade",
    "ortalama vade tarihi", "vadesi", "vade tarih",
  ],
  overdueDays: [
    "gecikme", "gecikme gunu", "gecikme gun", "geciken gun", "vade gecen gun",
    "vadesi gecen gun", "gecikme suresi", "gun",
  ],
  overdueAmount: [
    "vadesi gecen", "vadesi gecen tutar", "vadesi gecen bakiye", "geciken tutar",
    "geciken bakiye", "vade gecen tutar", "vadesi gelmis", "vadesi gecmis",
  ],
  collector: ["tahsilat takibi", "tahsilat takip", "tahsilat sorumlusu", "takip eden", "tahsilatci"],
  customerStatus: ["musteri durumu"],
  workStatus: ["calisma durumu"],
  callStatus: ["arama durumu"],
  yearCollected: ["yil ici tahsil", "yil ici tahsilat", "yil ici tahsilati"],
  nearDue: ["yakin vadeli", "yakin vadelib", "yakin vadeli bakiye", "yakin vade"],
};

/** Önizlemede gösterilen alan adları */
export const FIELD_LABELS: Record<Field, string> = {
  title: "Ünvan",
  unit: "Grup şirketi",
  code: "Cari kodu",
  taxNumber: "Vergi no",
  tcNo: "TC kimlik no",
  mobile: "Cep telefonu",
  phone: "Telefon",
  balance: "Bakiye",
  debit: "Borç",
  credit: "Alacak",
  side: "B/A",
  dueDate: "Vade tarihi",
  overdueDays: "Gecikme günü",
  overdueAmount: "Vadesi geçen tutar",
  collector: "Tahsilat takibi",
  customerStatus: "Müşteri durumu",
  workStatus: "Çalışma durumu",
  callStatus: "Arama durumu",
  yearCollected: "Yıl içi tahsil",
  nearDue: "Yakın vadeli",
};

const ALIAS_TO_FIELD = new Map<string, Field>();
for (const [field, aliases] of Object.entries(HEADER_ALIASES) as [Field, string[]][]) {
  for (const alias of aliases) ALIAS_TO_FIELD.set(alias, field);
}
// Boşluksuz yazılmış başlıklar da tanınsın ("ToplamBakiye", "CariKartKodu", "VadesiGeçmiş")
for (const [alias, field] of [...ALIAS_TO_FIELD.entries()]) {
  const joined = alias.replace(/ /g, "");
  if (!ALIAS_TO_FIELD.has(joined)) ALIAS_TO_FIELD.set(joined, field);
}

/** Birden fazla sütunu birlikte okunabilen alanlar (Telefon 1, Telefon 2…) */
const MULTI_FIELDS = new Set<Field>(["mobile", "phone"]);

export type ReceivableRow = {
  /** Excel satır numarası */
  row: number;
  title: string;
  unit: string | null;
  code: string | null;
  taxNumber: string | null;
  tcNo: string | null;
  phoneRaw: string | null;
  /** 905XXXXXXXXX */
  mobile: string | null;
  /** Excel'de telefon var ama cep değil (sabit hat / hatalı) */
  hasOtherPhone: boolean;
  balance: number;
  overdueAmount: number | null;
  /** YYYY-MM-DD */
  dueDate: string | null;
  overdueDays: number | null;
  /** Firma satırının altındaki vadesi geçmiş faturalardan (DİA ayrıntılı liste) */
  oldestUnpaid?: string | null;
  openInvoices?: number | null;
  invoiceMonthly?: number | null;
  carryOver?: boolean;
  /** Ay ay açık faturalar (AF hariç): ödeme takvimi */
  invoiceMonths?: InvoiceMonth[] | null;
  /** Açık faturalar tek tek (firma ekranı) */
  invoices?: OpenInvoice[] | null;
  /** DİA'daki diğer sütunlar (yalnız gösterilir) */
  dia?: DiaInfo | null;
};

/** DİA ayrıntılı listesindeki açık fatura (Tür "AF" = devreden / açılış) */
export type OpenInvoice = {
  type: string;
  date: string | null;
  no: string | null;
  amount: number | null;
  paid: number | null;
  left: number;
};

/** DİA'daki diğer sütunlar: yalnız gösterilir, kurala bağlı değil */
export type DiaInfo = {
  collector?: string | null;
  customerStatus?: string | null;
  workStatus?: string | null;
  callStatus?: string | null;
  yearCollected?: number | null;
  nearDue?: number | null;
  /** Fatura Durumu (birden çok sütunsa " / " ile) */
  invoiceStatus?: string | null;
};

/** Bir aydaki açık faturalar: kesilen ve kalan (kısmi ödemede kalan < tutar) */
export type InvoiceMonth = { month: string; amount: number; left: number };

export type ParsedReceivableSheet = {
  sheetName: string;
  headerRow: number;
  /** Bulunan alanlar ve Excel'deki başlıkları */
  columns: { field: Field; label: string; headers: string[] }[];
  rows: ReceivableRow[];
  excelRows: number;
  emptyRows: number;
  /** Ünvanı boş ya da "Toplam" satırı */
  noTitleRows: number[];
  /** Ünvanı var ama tutarı okunamayan satırlar */
  noAmountRows: number[];
  /** Cari Kart Kodu boş firma satırları: yüklenmez (firma cari koduyla tanınır) */
  noCodeRows: { row: number; title: string; balance: number | null }[];
  /** Firma satırının altındaki ayrıntı satırları (DİA "Vadesi Geçmiş Bakiye" fatura listesi): okunmaz */
  detailRows?: number;
};

export const invalidFile = (message: string) =>
  new AppError(message, {
    statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
    code: "INVALID_RECEIVABLE_FILE",
  });

const MAX_ROWS = 50_000;
const HEADER_SCAN_ROWS = 15;

export const digits = (value: string | null | undefined) => (value ?? "").replace(/\D/g, "");
export const clean = (value: string) => value.replace(/\s+/g, " ").trim();

/** Hücrenin değeri: formül sonucu ve zengin metin açılır */
export function cellValue(cell: ExcelJS.Cell): unknown {
  const value = cell.value as unknown;
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const v = value as { result?: unknown; richText?: { text: string }[]; text?: string };
    if ("result" in v) return v.result;
    if (v.richText) return v.richText.map((part) => part.text).join("");
    if (typeof v.text === "string") return v.text;
  }
  return value;
}

/**
 * Tutar: 12450.5 · "12.450,50" · "12,450.50" · "(1.200,00)" · "1.200,00 A" · "₺ 3.200"
 * Dönüş: { amount, side } — side tutarın yanındaki B/A işareti.
 */
export function parseAmount(raw: unknown): { amount: number; side: "B" | "A" | null } | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? { amount: raw, side: null } : null;
  if (typeof raw !== "string") return null;
  let text = raw.trim().toLocaleUpperCase("tr-TR");
  if (!text) return null;

  let side: "B" | "A" | null = null;
  const sideMatch = text.match(/[\s(]*\(?\s*([BA])\s*\)?\s*$/);
  if (sideMatch && /\d/.test(text.slice(0, sideMatch.index))) {
    side = sideMatch[1] as "B" | "A";
    text = text.slice(0, sideMatch.index);
  }

  let negative = false;
  text = text.replace(/TL|TRY|₺/g, "").trim();
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (text.startsWith("-") || text.endsWith("-")) {
    negative = true;
    text = text.replace(/-/g, "");
  }
  text = text.replace(/\s/g, "");
  if (!/^[\d.,]+$/.test(text) || !/\d/.test(text)) return null;

  const lastDot = text.lastIndexOf(".");
  const lastComma = text.lastIndexOf(",");
  let normalized: string;
  if (lastDot >= 0 && lastComma >= 0) {
    // İkisi de var: sondaki ondalık ayırıcı
    normalized =
      lastComma > lastDot ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, "");
  } else if (lastComma >= 0) {
    // Yalnız virgül: "1,5" / "12,50" ondalık; "1,234,567" binlik
    normalized = /^\d+,\d{1,2}$/.test(text) ? text.replace(",", ".") : text.replace(/,/g, "");
  } else if (lastDot >= 0) {
    // Yalnız nokta: "1.234" / "1.234.567" binlik (Türkçe), "12.5" ondalık
    normalized = /^\d{1,3}(\.\d{3})+$/.test(text) ? text.replace(/\./g, "") : text;
  } else {
    normalized = text;
  }
  const amount = Number(normalized);
  if (!Number.isFinite(amount)) return null;
  return { amount: negative ? -amount : amount, side };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Tarih: Excel tarihi · seri numarası · "15.10.2026" · "15/10/2026" · "2026-10-15" -> "2026-10-15" */
export function parseDate(raw: unknown): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    // exceljs tarihleri UTC gece yarısı olarak verir
    return `${raw.getUTCFullYear()}-${pad(raw.getUTCMonth() + 1)}-${pad(raw.getUTCDate())}`;
  }
  if (typeof raw === "number" && raw > 20_000 && raw < 80_000) {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.round(raw) * 86_400_000);
    return parseDate(date);
  }
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  let m = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (m) return validDate(Number(m[3]), Number(m[2]), Number(m[1]));
  m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return validDate(Number(m[1]), Number(m[2]), Number(m[3]));
  return null;
}

function validDate(y: number, mo: number, d: number): string | null {
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  if (y < 2000 || y > 2100) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}

/**
 * Telefon metinlerinden ilk Türkiye cep numarası: "0 532 123 45 67 / 0212 …" -> "905321234567".
 * Cep yoksa null.
 */
export function pickMobile(texts: string[]): string | null {
  for (const text of texts) {
    for (const part of text.split(/[\/,;|\n]+|\s-\s/)) {
      let d = digits(part);
      if (d.startsWith("00")) d = d.slice(2);
      if (d.length === 12 && d.startsWith("90")) d = d.slice(2);
      else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
      if (/^5\d{9}$/.test(d)) return `90${d}`;
    }
  }
  return null;
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** "Toplam", "Genel Toplam" gibi özet satırları */
/** Toplam / alt bilgi satırları firma sayılmaz ("Genel Toplam", "Listelenen: 61 kayıt"…) */
export const isTotalRow = (title: string) =>
  /^(genel )?toplam\b|^ara toplam\b|^yekun\b|^listelenen\b|^kayit sayisi\b/.test(normalizeSearch(title));

type HeaderMap = Map<Field, number[]>;

function readHeader(row: ExcelJS.Row): { map: HeaderMap; headers: Map<number, string> } {
  const map: HeaderMap = new Map();
  const headers = new Map<number, string>();
  row.eachCell((cell, col) => {
    const text = clean(cell.text ?? "");
    if (!text) return;
    headers.set(col, text);
    const field = ALIAS_TO_FIELD.get(normalizeSearch(text));
    if (!field) return;
    const list = map.get(field) ?? [];
    if (list.length && !MULTI_FIELDS.has(field)) return; // ilk sütun kullanılır
    list.push(col);
    map.set(field, list);
  });
  // Ünvan sütunu yoksa "Firma Adı" ünvandır
  if (!map.has("title") && map.has("unit")) {
    map.set("title", map.get("unit")!);
    map.delete("unit");
  }
  return { map, headers };
}

const hasRequired = (map: HeaderMap) => map.has("title") && (map.has("balance") || map.has("debit"));

/**
 * Excel'i okur. Ünvan ve bakiye (ya da borç) sütunu bulunamazsa hiçbir şey
 * yapmadan hata verir.
 */
export async function readReceivableWorkbook(
  source: Buffer | string,
  today: string = todayInIstanbul(),
): Promise<ParsedReceivableSheet> {
  const workbook = new ExcelJS.Workbook();
  try {
    if (typeof source === "string") await workbook.xlsx.readFile(source);
    else await workbook.xlsx.load(source as unknown as ExcelJS.Buffer);
  } catch {
    throw invalidFile("Dosya okunamadı. Excel (.xlsx) dosyası olduğundan emin olun.");
  }
  if (workbook.worksheets.length === 0) throw invalidFile("Excel dosyasında sayfa bulunamadı.");

  // Başlık satırı: ünvan + bakiye/borç sütunu olan ilk satır (her sayfada aranır)
  let found: { sheet: ExcelJS.Worksheet; rowNumber: number; map: HeaderMap; headers: Map<number, string> } | null =
    null;
  for (const sheet of workbook.worksheets) {
    for (let r = 1; r <= Math.min(HEADER_SCAN_ROWS, sheet.rowCount); r++) {
      const { map, headers } = readHeader(sheet.getRow(r));
      if (hasRequired(map)) {
        found = { sheet, rowNumber: r, map, headers };
        break;
      }
    }
    if (found) break;
  }

  if (!found) {
    const first = workbook.worksheets[0];
    const { map } = readHeader(first.getRow(1));
    const missing = [
      !map.has("title") && "Ünvan",
      !map.has("balance") && !map.has("debit") && "Bakiye (ya da Borç)",
    ].filter(Boolean);
    throw invalidFile(
      `Başlık satırında şu sütunlar bulunamadı: ${missing.join(", ")}. ` +
        "DİA'dan alınan bakiye listesinde en az \"Ünvan\" ve \"Bakiye\" sütunları olmalı.",
    );
  }

  const { sheet, rowNumber: headerRow, map, headers } = found;
  // Firma cari koduyla tanınır: sütun yoksa dosya yüklenmez
  if (!map.has("code")) {
    throw invalidFile(
      `"Cari Kart Kodu" sütunu bulunamadı. Firmalar cari koduyla eşleştiği için DİA listesinde bu sütun olmalı.`,
    );
  }
  // Fatura Durumu: yalnız gösterilir (iletişim sütunları okunmaz)
  const normHeaders = [...headers].map(([col, h]) => [col, normalizeSearch(h)] as const);
  const colsNamed = (...names: string[]) => normHeaders.filter(([, v]) => names.includes(v)).map(([c]) => c);
  const invoiceStatusCols = colsNamed("fatura durumu");

  const columns = [...map.entries()].map(([field, cols]) => ({
    field,
    label: FIELD_LABELS[field],
    headers: cols.map((c) => headers.get(c) ?? ""),
  }));

  const text = (excelRow: ExcelJS.Row, field: Field): string | null => {
    const col = map.get(field)?.[0];
    if (!col) return null;
    const value = clean(excelRow.getCell(col).text ?? "");
    return value || null;
  };
  const raw = (excelRow: ExcelJS.Row, field: Field): unknown => {
    const col = map.get(field)?.[0];
    return col ? cellValue(excelRow.getCell(col)) : null;
  };
  const amountOf = (excelRow: ExcelJS.Row, field: Field) => {
    const value = raw(excelRow, field);
    return value === null || value === undefined || value === "" ? null : parseAmount(value);
  };

  const rows: ReceivableRow[] = [];
  const noTitleRows: number[] = [];
  const noAmountRows: number[] = [];
  const noCodeRows: { row: number; title: string; balance: number | null }[] = [];
  let emptyRows = 0;
  let excelRows = 0;
  let detailRows = 0;
  // Ayrıntı (fatura) satırları: başlıkları firma satırının altındaki "Tür / Tarih / … / Kalan"
  // satırından okunur; faturalar son okunan firmaya yazılır
  let invoiceCols: { type?: number; date?: number; no?: number; amount?: number; paid?: number; left?: number } | null = null;
  const invoices = new Map<
    ReceivableRow,
    { type: string; typeText: string; date: string | null; no: string | null; amount: number | null; paid: number | null; left: number }[]
  >();
  let lastFirm: ReceivableRow | null = null;

  sheet.eachRow({ includeEmpty: false }, (excelRow, rowNumber) => {
    if (rowNumber <= headerRow) return;
    excelRows++;
    const values = [...map.values()].flat().map((col) => clean(excelRow.getCell(col).text ?? ""));
    if (values.every((v) => !v)) {
      emptyRows++;
      return;
    }

    // DİA'nın ayrıntılı listesi: firma satırının altında "Vadesi Geçmiş Bakiye" başlığı ve
    // fatura satırları (Tür / Tarih / Fatura No / Kalan). Bunlarda cari kodu ve bakiye boştur;
    // firma sanılmasın (yoksa "2", "AF" adlı firmalar oluşur)
    if (map.has("code") && !text(excelRow, "code") && (!map.has("balance") || !text(excelRow, "balance"))) {
      detailRows++;
      const cells = new Map<number, string>();
      excelRow.eachCell((cell, col) => {
        const v = normalizeSearch(clean(cell.text ?? ""));
        if (v) cells.set(col, v);
      });
      const values = [...cells.values()];
      if (values.includes("tarih") && values.includes("kalan")) {
        const colOf = (...names: string[]) => [...cells].find(([, v]) => names.includes(v))?.[0];
        invoiceCols = {
          type: colOf("tur", "tip", "belge turu"),
          date: colOf("tarih", "fatura tarihi"),
          no: colOf("fatura no", "belge no", "evrak no", "fatura numarasi"),
          amount: colOf("fatura tutari", "tutar"),
          paid: colOf("tahsil edilen", "odenen"),
          left: colOf("kalan", "kalan tutar"),
        };
        return;
      }
      if (invoiceCols?.left && lastFirm) {
        const num = (col?: number) => {
          if (!col) return null;
          const v = cellValue(excelRow.getCell(col));
          if (v === null || v === undefined || v === "") return null;
          return parseAmount(v)?.amount ?? null;
        };
        const left = num(invoiceCols.left);
        if (left !== null && left > 0) {
          const list = invoices.get(lastFirm) ?? [];
          const typeText = invoiceCols.type ? clean(excelRow.getCell(invoiceCols.type).text ?? "") : "";
          list.push({
            type: normalizeSearch(typeText),
            typeText,
            date: invoiceCols.date ? parseDate(cellValue(excelRow.getCell(invoiceCols.date))) : null,
            no: invoiceCols.no ? clean(excelRow.getCell(invoiceCols.no).text ?? "") || null : null,
            amount: num(invoiceCols.amount),
            paid: num(invoiceCols.paid),
            left,
          });
          invoices.set(lastFirm, list);
        }
      }
      return;
    }

    const title = text(excelRow, "title");
    if (!title || isTotalRow(title)) {
      noTitleRows.push(rowNumber);
      return;
    }

    // Bakiye
    // Boş tutar hücresi 0 sayılır; dolu ama okunamayan hücre satırı atlatır.
    let balance: number | null = null;
    const isBlank = (field: Field) => !map.has(field) || !text(excelRow, field);
    if (map.has("balance") && !isBlank("balance")) {
      const bal = amountOf(excelRow, "balance");
      if (bal) {
        const sideText = normalizeSearch(text(excelRow, "side") ?? "");
        const side = bal.side ?? (sideText.startsWith("a") ? "A" : sideText.startsWith("b") ? "B" : null);
        balance = side === "A" ? -Math.abs(bal.amount) : side === "B" ? Math.abs(bal.amount) : bal.amount;
      }
    } else if (map.has("debit") || map.has("credit")) {
      const debit = isBlank("debit") ? { amount: 0 } : amountOf(excelRow, "debit");
      const credit = isBlank("credit") ? { amount: 0 } : amountOf(excelRow, "credit");
      if (debit && credit) balance = debit.amount - credit.amount;
    } else {
      balance = 0;
    }
    if (balance === null) {
      noAmountRows.push(rowNumber);
      return;
    }
    balance = Math.round(balance * 100) / 100;

    // Cari Kart Kodu boş: firma tanınamaz, yüklenmez (altındaki fatura satırları da)
    if (!text(excelRow, "code")) {
      noCodeRows.push({ row: rowNumber, title, balance });
      lastFirm = null;
      return;
    }

    // Telefon: önce cep sütunları, sonra diğerleri
    const phoneTexts = [...(map.get("mobile") ?? []), ...(map.get("phone") ?? [])]
      .map((col) => clean(excelRow.getCell(col).text ?? ""))
      .filter(Boolean);
    const mobile = pickMobile(phoneTexts);
    const phoneRaw = phoneTexts.length ? [...new Set(phoneTexts)].join(" / ").slice(0, 200) : null;

    const dueDate = parseDate(raw(excelRow, "dueDate"));
    const daysText = raw(excelRow, "overdueDays");
    const days = daysText === null || daysText === undefined || daysText === "" ? null : parseAmount(daysText);
    const overdueDays = days ? Math.round(days.amount) : dueDate ? daysBetween(dueDate, today) : null;
    const overdue = amountOf(excelRow, "overdueAmount");

    const taxNumber = text(excelRow, "taxNumber");
    const money = (field: Field) => (map.has(field) && !isBlank(field) ? (amountOf(excelRow, field)?.amount ?? null) : null);
    const diaInfo: DiaInfo = {
      collector: text(excelRow, "collector")?.slice(0, 100) ?? null,
      customerStatus: text(excelRow, "customerStatus")?.slice(0, 100) ?? null,
      workStatus: text(excelRow, "workStatus")?.slice(0, 100) ?? null,
      callStatus: text(excelRow, "callStatus")?.slice(0, 100) ?? null,
      yearCollected: money("yearCollected"),
      nearDue: money("nearDue"),
    };
    const cellText = (col: number) => clean(excelRow.getCell(col).text ?? "");
    const invoiceStatus = [...new Set(invoiceStatusCols.map(cellText).filter(Boolean))].join(" / ");
    diaInfo.invoiceStatus = invoiceStatus ? invoiceStatus.slice(0, 200) : null;
    const hasDia = Object.values(diaInfo).some((v) => v !== null);
    lastFirm = {
      row: rowNumber,
      title,
      unit: text(excelRow, "unit"),
      code: text(excelRow, "code"),
      taxNumber: taxNumber ? digits(taxNumber) || taxNumber : null,
      tcNo: digits(text(excelRow, "tcNo")) || null,
      phoneRaw,
      mobile,
      hasOtherPhone: !mobile && phoneTexts.length > 0,
      balance,
      overdueAmount: overdue ? Math.round(Math.abs(overdue.amount) * 100) / 100 : null,
      dueDate,
      overdueDays,
      dia: hasDia ? diaInfo : null,
    };
    rows.push(lastFirm);
  });

  // Faturalardan: en eski ödenmemiş, açık fatura sayısı, aylık tutar (en az 2 kez tekrar eden tutar)
  for (const [row, all] of invoices) {
    // Aynı fatura dosyada iki kez geçerse (DİA dökümünde tekrar eden satır) bir kez sayılır
    const seen = new Set<string>();
    const list = all.filter((i) => {
      if (!i.no) return true;
      const key = [i.typeText, i.date ?? "", i.no, i.amount ?? "", i.left].join("|");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const dated = list.map((i) => i.date).filter((d): d is string => !!d).sort();
    const regular = list.filter((i) => i.type !== "af" && i.amount);
    const counts = new Map<number, number>();
    for (const i of regular) counts.set(Math.round(i.amount! * 100) / 100, (counts.get(Math.round(i.amount! * 100) / 100) ?? 0) + 1);
    const top = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
    row.oldestUnpaid = dated[0] ?? null;
    row.openInvoices = list.filter((i) => i.type !== "af").length;
    row.invoiceMonthly = top && top[1] >= 2 ? top[0] : null;
    row.carryOver = list.some((i) => i.type === "af");
    const byMonth = new Map<string, InvoiceMonth>();
    for (const i of list) {
      if (i.type === "af" || !i.date) continue;
      const m = i.date.slice(0, 7);
      const v = byMonth.get(m) ?? { month: m, amount: 0, left: 0 };
      v.amount = Math.round((v.amount + (i.amount ?? i.left)) * 100) / 100;
      v.left = Math.round((v.left + i.left) * 100) / 100;
      byMonth.set(m, v);
    }
    row.invoiceMonths = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
    row.invoices = list.map((i) => ({
      type: i.typeText.slice(0, 40),
      date: i.date,
      no: i.no?.slice(0, 60) ?? null,
      amount: i.amount,
      paid: i.paid,
      left: i.left,
    }));
  }

  if (rows.length > MAX_ROWS) {
    throw invalidFile(`Dosyada ${rows.length} satır var; en fazla ${MAX_ROWS} satır yüklenebilir.`);
  }
  if (rows.length === 0) {
    throw invalidFile("Dosyada yüklenecek bakiye satırı bulunamadı (ünvan ya da tutar boş).");
  }

  return { sheetName: sheet.name, headerRow, columns, rows, excelRows, emptyRows, noTitleRows, noAmountRows, noCodeRows, detailRows };
}

/* =================================================================
 * Kokpit firmalarıyla eşleştirme
 * ================================================================= */

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 24);

export { codeKeyOf };

/**
 * Firma anahtarı (firmRef) cari koduyla: "k:<grup şirketi>:<cari kodu>".
 * DİA'da her grup şirketinin cari kodları ayrı sıradır (OSGB'deki 120.01.00079 ile AKER'deki
 * aynı kod farklı firma olabilir); bu yüzden grup şirketi de anahtarda.
 * Cari kodu sabit olduğu için firma ünvanı / vergi no / Kokpit kaydı değişse de aynı firma kalır.
 */
export function codeRefOf(unit: string | null | undefined, code: string): string {
  return `k:${normalizeSearch(unit ?? "")}:${codeKeyOf(code)}`;
}

/**
 * Cari kodu geçişi yapılmış mı: son yüklemede cari kodu olup eski anahtarla (c:/n:/t:) duran
 * satır varsa yeni Excel yüklenmez; yoksa aynı firma ikiye bölünür.
 * Geçiş: npx tsx src/scripts/cari-kodu-gecisi.ts --uygula
 */
export async function assertCodeKeysMigrated(db: Db) {
  const last = await db.receivableImport.findFirst({ orderBy: { id: "desc" }, select: { id: true } });
  if (!last) return;
  const legacy = await db.receivableBalance.count({
    where: { importId: last.id, code: { not: null }, NOT: { firmKey: { startsWith: "k:" } } },
  });
  if (legacy > 0) {
    throw new AppError(
      `Firmalar cari koduna göre eşleşecek şekilde güncellendi, ancak kayıtlı ${legacy} satır henüz eski anahtarla duruyor. ` +
        `Excel yüklemeden önce sunucuda cari kodu geçişi çalıştırılmalı (yöneticinize haber verin).`,
      { statusCode: HTTP_STATUS.CONFLICT, code: "CODE_KEY_MIGRATION_REQUIRED" },
    );
  }
}

/** Vergi no (10 hane) ya da TC (11 hane) */
function idNumberOf(row: { taxNumber: string | null; tcNo: string | null }): string | null {
  const tax = digits(row.taxNumber);
  if (tax.length === 10 || tax.length === 11) return tax;
  const tc = digits(row.tcNo);
  return tc.length === 11 ? tc : null;
}

export type MatchedRow = ReceivableRow & {
  customerId: number | null;
  customerName: string | null;
  firmKey: string;
};

export async function matchReceivables(db: Db, rows: ReceivableRow[]): Promise<MatchedRow[]> {
  const [firms, codes] = await Promise.all([
    db.customer.findMany({
      where: { mergedIntoId: null },
      select: { id: true, name: true, taxNumber: true, tcNo: true, source: true },
    }),
    db.customerCode.findMany({ select: { unitKey: true, code: true, customerId: true } }),
  ]);
  const firmById = new Map(firms.map((f) => [f.id, f]));
  // Kişiler'deki firma: önce grup şirketi + cari kodu (Cari Aktarımı'nda kaydedilen)
  const byCode = new Map(codes.map((c) => [`${c.unitKey}|${c.code}`, c.customerId]));
  // Cari firmalar önce: aynı numarada kullanıcı firması da varsa cari seçilsin
  firms.sort((a, b) => (a.source === b.source ? a.id - b.id : a.source === "CARI" ? -1 : 1));

  const byNumber = new Map<string, typeof firms>();
  const byName = new Map<string, typeof firms>();
  const push = (map: Map<string, typeof firms>, key: string, firm: (typeof firms)[number]) =>
    map.set(key, [...(map.get(key) ?? []), firm]);
  for (const firm of firms) {
    const id = idNumberOf(firm);
    if (id) push(byNumber, id, firm);
    const key = companyKey(firm.name);
    if (key) push(byName, key, firm);
  }

  return rows.map((row) => {
    const id = idNumberOf(row);
    let match: (typeof firms)[number] | undefined;
    if (row.code?.trim()) match = firmById.get(byCode.get(codeIndexKey(row.unit, row.code)) ?? -1);
    if (!match && id) {
      const list = byNumber.get(id) ?? [];
      const tokens = coreTokens(row.title);
      match = list.length === 1 ? list[0] : list.find((f) => similar(tokens, coreTokens(f.name)));
    }
    if (!match) {
      const list = byName.get(companyKey(row.title)) ?? [];
      // Numarası tutmayan aynı adlı firmaya bağlanmaz
      const usable = list.filter((f) => !id || !idNumberOf(f) || idNumberOf(f) === id);
      if (usable.length === 1) match = usable[0];
    }

    const unitKey = normalizeSearch(row.unit ?? "");
    // Firma kimliği: cari kodu (varsa). Kokpit firma eşleşmesi yalnız bilgi için (customerId).
    // Cari kodu yoksa eski yol: Kokpit firması > vergi no / TC > ünvan
    const firmPart = row.code?.trim()
      ? codeRefOf(row.unit, row.code)
      : match
        ? `c:${match.id}`
        : id
          ? `n:${hash(id)}`
          : `t:${hash(companyKey(row.title) || normalizeSearch(row.title))}`;
    return {
      ...row,
      customerId: match?.id ?? null,
      customerName: match?.name ?? null,
      firmKey: `${firmPart}|${unitKey}`,
    };
  });
}

/* =================================================================
 * Önizleme
 * ================================================================= */

const LIST_LIMIT = 300;
const round2 = (n: number) => Math.round(n * 100) / 100;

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

const previewRow = (r: MatchedRow): ReceivablePreviewRow => ({
  row: r.row,
  title: r.title,
  customerName: r.customerName,
  unit: r.unit,
  balance: r.balance,
  phoneRaw: r.phoneRaw,
  mobile: r.mobile,
  dueDate: r.dueDate,
  overdueDays: r.overdueDays,
});

export function buildReceivablePreview(
  sheet: ParsedReceivableSheet,
  rows: MatchedRow[],
  previous: { id: number; createdAt: Date; totalDebt: number; debtorCount: number } | null,
  /** Açık hatırlatmalar için yeni bakiyeden çıkan sonuçlar */
  inferences: ReturnType<typeof summarizeInferences> = { paid: 0, broken: 0, items: [] },
) {
  const debtors = rows.filter((r) => r.balance > 0);
  const byBalance = (a: MatchedRow, b: MatchedRow) => b.balance - a.balance;

  const units = new Map<string, { name: string; count: number; total: number }>();
  for (const r of debtors) {
    const name = r.unit ?? "Grup şirketi yok";
    const unit = units.get(name) ?? { name, count: 0, total: 0 };
    unit.count++;
    unit.total = round2(unit.total + r.balance);
    units.set(name, unit);
  }

  const keyCount = new Map<string, number>();
  for (const r of rows) keyCount.set(r.firmKey, (keyCount.get(r.firmKey) ?? 0) + 1);
  const duplicates = rows.filter((r) => (keyCount.get(r.firmKey) ?? 0) > 1);

  const found = new Set(sheet.columns.map((c) => c.field));
  const warnings: string[] = [];
  if (!found.has("mobile") && !found.has("phone")) {
    warnings.push(
      "Telefon sütunu yok: firmaların numaraları son yüklemeden taşınır (İletişim'deki kişiler aynen kalır). Yeni firmaların numarası yok.",
    );
  }
  if (!found.has("unit")) {
    warnings.push(
      "Grup şirketi sütunu yok: kayıtlı firmalar cari kodundan grup şirketine bağlanır. Yeni firmaların grup şirketi boş kalır (yüklerken grup şirketini seçebilirsiniz).",
    );
  }
  if (!found.has("dueDate") && !found.has("overdueDays")) {
    warnings.push("Vade tarihi ya da gecikme günü sütunu yok: gecikmeye göre filtrelenemez.");
  }
  if (duplicates.length) {
    warnings.push(
      `Aynı firma ve grup şirketi ${duplicates.length} satırda tekrar ediyor (ör. Excel satırı ${duplicates
        .slice(0, 3)
        .map((r) => r.row)
        .join(", ")}). Satırlar ayrı ayrı kaydedilir.`,
    );
  }

  const unmatched = debtors.filter((r) => !r.customerId).sort(byBalance);
  const noMobile = debtors.filter((r) => !r.mobile).sort(byBalance);

  return {
    sheetName: sheet.sheetName,
    headerRow: sheet.headerRow,
    columns: sheet.columns.map(({ label, headers }) => ({ label, headers })),
    // Birbirinin yerine geçen sütunlardan biri varsa diğeri eksik sayılmaz
    missingColumns: [
      !found.has("unit") && FIELD_LABELS.unit,
      !found.has("taxNumber") && !found.has("tcNo") && FIELD_LABELS.taxNumber,
      !found.has("mobile") && FIELD_LABELS.mobile,
      !found.has("dueDate") && !found.has("overdueDays") && FIELD_LABELS.dueDate,
    ].filter((label): label is string => !!label),
    warnings,
    counts: {
      excelRows: sheet.excelRows,
      rows: rows.length,
      debtors: debtors.length,
      creditors: rows.filter((r) => r.balance < 0).length,
      zero: rows.filter((r) => r.balance === 0).length,
      matched: debtors.length - unmatched.length,
      unmatched: unmatched.length,
      withMobile: debtors.length - noMobile.length,
      landlineOnly: noMobile.filter((r) => r.hasOtherPhone).length,
      noPhone: noMobile.filter((r) => !r.hasOtherPhone).length,
      skippedNoTitle: sheet.noTitleRows.length,
      skippedNoAmount: sheet.noAmountRows.length,
      skippedNoCode: sheet.noCodeRows?.length ?? 0,
      emptyRows: sheet.emptyRows,
    },
    totalDebt: round2(debtors.reduce((sum, r) => sum + r.balance, 0)),
    units: [...units.values()].sort((a, b) => b.total - a.total),
    top: [...debtors].sort(byBalance).slice(0, 20).map(previewRow),
    unmatched: unmatched.slice(0, LIST_LIMIT).map(previewRow),
    noMobile: noMobile.slice(0, LIST_LIMIT).map(previewRow),
    skippedRows: [...sheet.noAmountRows].slice(0, LIST_LIMIT),
    noCodeRows: (sheet.noCodeRows ?? []).slice(0, LIST_LIMIT),
    listLimit: LIST_LIMIT,
    inferences,
    previous: previous
      ? {
          id: previous.id,
          createdAt: previous.createdAt.toISOString(),
          totalDebt: previous.totalDebt,
          debtorCount: previous.debtorCount,
        }
      : null,
  };
}

export type ReceivablePreview = ReturnType<typeof buildReceivablePreview>;

/* =================================================================
 * Yazma
 * ================================================================= */

/** Aynı anda iki yükleme yazılmasın */
const IMPORT_LOCK_ID = 7_301_202_612;
const BATCH_SIZE = 1000;

async function latestImport(db: Db) {
  const last = await db.receivableImport.findFirst({
    orderBy: { id: "desc" },
    select: { id: true, createdAt: true, totalDebt: true, debtorCount: true },
  });
  return last ? { ...last, totalDebt: Number(last.totalDebt) } : null;
}

/* -----------------------------------------------------------------
 * Yükleme kapsamı ve güncellik
 * -----------------------------------------------------------------
 * Bakiye dosyası iki türlü gelebilir: tek grup şirketinin dosyası (yüklerken
 * "Bu dosya OSGB'ye ait" seçilir) ya da grup şirketi sütunlu tek dosya.
 * - Dosyanın kapsamı: seçilen grup şirketi ya da dosyada geçen grup şirketleri.
 *   (Grup şirketi yoksa ve seçilmediyse kapsam hepsidir.)
 * - Kapsam DIŞINDAKİ grup şirketlerinin satırları son yüklemeden olduğu gibi
 *   taşınır (okunduğu tarihleriyle): ekranda her şirketin en son hâli görünür.
 * - Kapsam İÇİNDE olup bu dosyada OLMAYAN borçlu firma listeden düşmez:
 *   eski bakiyesiyle "son yüklemede yok" (missing) olarak taşınır. Kullanıcı
 *   "borç devam ediyor" demedikçe mesaj gitmez; "ödedi" denince bakiyesi 0 olur.
 *   Firma (satır) hiçbir yüklemede silinmez: dosyada olmayan satırlar son bilinen bakiyesiyle kalır.
 * - Dosyadaki her satıra önceki bakiyesi (değişim: ödeme geldi / yeni borç) ve
 *   firma ilk kez geldiyse "yeni" işareti yazılır.
 * Grup şirketi belirtilmemiş eski satırlar, kapsamda "belirtilmemiş" yoksa bakiyesi 0
 * olarak taşınır (aynı borç bu kez grup şirketiyle gelmiştir; iki kez sayılmasın; firma kalır).
 */

/** Dosyadaki satır + güncellik bilgisi (yazılacak hâli) */
export type ImportRow = MatchedRow & {
  /** Faturalar son ayrıntılı listeden taşındıysa o listenin tarihi (özet liste yüklendiğinde) */
  invoicesFrom?: Date | null;
  missing: boolean;
  /** Taşınan satırın okunduğu tarih; dosyadan gelende boş (yüklemenin tarihi yazılır) */
  seenAt: Date | null;
  prevBalance: number | null;
  isNew: boolean;
  confirmedAt: Date | null;
};

export type GroupUpload = {
  /** Uygulanan grup şirketi (dosyada sütun varsa boş) */
  unit: string | null;
  /** Dosyada grup şirketi sütunu vardı, seçim yok sayıldı */
  ignored: boolean;
  /** Bu dosyada olmayan, son hâliyle duran grup şirketleri (en eski okunma tarihiyle) */
  carried: { name: string; rows: number; total: number; seenAt: string | null }[];
  /**
   * Dosya yalnız bu Tahsilat Takibi'nin listesi: yalnız o tahsilatın firmaları güncellenir,
   * diğer tahsilatların firmalarına dokunulmaz. auto: dosyadaki sütundan bulundu.
   */
  collector?: { value: string; auto: boolean; outside: number } | null;
  /** Kodsuz eski kaydıyla (aynı ünvan) eşleşip cari koduna taşınan firma sayısı */
  relinked?: number;
  /** Özet liste: faturaları son ayrıntılı listeden taşınan firma sayısı ve o listenin (en eski) tarihi */
  invoicesCarried?: { firms: number; from: string | null } | null;
};

export type FreshnessRow = {
  title: string;
  unit: string | null;
  balance: number;
  prevBalance: number | null;
  /** Son yüklemede yok satırları için: en son hangi dosyada görüldü */
  seenAt: string | null;
};

export type Freshness = {
  /** Önceki yüklemede borçluydu, bu dosyada yok: eski bakiyesiyle kalır */
  missing: { count: number; total: number; newlyMissing: number; rows: FreshnessRow[] };
  /** İlk kez gelen borçlu firmalar */
  added: { count: number; total: number; rows: FreshnessRow[] };
  /** Bakiyesi düşenler (ödeme geldi) */
  paid: { count: number; total: number; rows: FreshnessRow[] };
  /** Bakiyesi artanlar (yeni fatura) */
  increased: { count: number; total: number };
  /** Önceki yüklemede bu kapsamdaki borçlu sayısı */
  previousDebtors: number;
  /** Dosya eksik olabilir: önceki borçluların çoğu yok */
  suspicious: boolean;
};

const unitNorm = (u: string | null) => (u ?? "").toLocaleUpperCase("tr-TR").trim();

type LatestRow = Awaited<ReturnType<typeof latestRows>>[number];

async function latestRows(db: Db) {
  const last = await db.receivableImport.findFirst({ orderBy: { id: "desc" }, select: { id: true, createdAt: true } });
  if (!last) return [];
  const rows = await db.receivableBalance.findMany({ where: { importId: last.id }, orderBy: { id: "asc" } });
  return rows.map((b) => ({ ...b, seenAt: b.seenAt ?? last.createdAt }));
}

const fromLatest = (b: LatestRow, missing: boolean): ImportRow => ({
  row: b.excelRow,
  title: b.title,
  unit: b.unit,
  code: b.code,
  taxNumber: b.taxNumber,
  tcNo: null,
  phoneRaw: b.phoneRaw,
  mobile: b.mobile,
  hasOtherPhone: !b.mobile && !!b.phoneRaw,
  balance: Number(b.balance),
  overdueAmount: b.overdueAmount === null ? null : Number(b.overdueAmount),
  dueDate: b.dueDate ? b.dueDate.toISOString().slice(0, 10) : null,
  overdueDays: b.overdueDays,
  customerId: b.customerId,
  customerName: null,
  firmKey: b.firmKey,
  missing,
  seenAt: b.seenAt,
  prevBalance: b.prevBalance === null ? null : Number(b.prevBalance),
  isNew: missing ? false : b.isNew,
  confirmedAt: b.confirmedAt,
  oldestUnpaid: b.oldestUnpaid ? b.oldestUnpaid.toISOString().slice(0, 10) : null,
  openInvoices: b.openInvoices,
  invoiceMonthly: b.invoiceMonthly === null ? null : Number(b.invoiceMonthly),
  carryOver: b.carryOver,
  invoiceMonths: (b.invoiceMonths as InvoiceMonth[] | null) ?? null,
  invoices: (b.invoices as OpenInvoice[] | null) ?? null,
  invoicesFrom: b.invoicesFrom,
  dia: (b.dia as DiaInfo | null) ?? null,
});

const freshnessRow = (r: ImportRow): FreshnessRow => ({
  title: r.title,
  unit: r.unit,
  balance: r.balance,
  prevBalance: r.prevBalance,
  seenAt: r.seenAt ? r.seenAt.toISOString() : null,
});

/** Grup şirketi seçimini uygular (dosyada sütun yoksa bütün satırlar o şirkete) */
function applyUnitChoice(sheet: ParsedReceivableSheet, unitInput: string | null | undefined) {
  const unit = unitInput?.trim() || null;
  const hasColumn = sheet.columns.some((c) => c.field === "unit");
  if (!unit || hasColumn) return { rows: sheet.rows, unit: null, ignored: !!unit && hasColumn, hasColumn };
  return { rows: sheet.rows.map((r) => ({ ...r, unit })), unit, ignored: false, hasColumn };
}

/**
 * Dosyayı son yüklemeyle karşılaştırır: dosya satırlarına önceki bakiye / yeni
 * işareti, kapsam dışı ve dosyada olmayan satırlar taşınır. Veritabanına yazmaz.
 */
const collectorNorm = (v: string | null | undefined) => collectorKey(v);

const isCarryInvoice = (i: { type: string }) => i.type.trim().toLocaleUpperCase("tr-TR") === "AF";

/**
 * Taşınan faturalar bugünkü bakiyeden fazlaysa aradaki fark ödenmiştir: en eski faturadan
 * (önce devreden "AF", sonra tarihe göre) başlayarak kapatılır; kısmen kapanan faturanın
 * kalanı azalır. Bakiye faturalardan fazlaysa (yeni fatura kesilmiş) faturalar aynen kalır.
 */
export function payOldestFirst(invoices: OpenInvoice[], balance: number): OpenInvoice[] {
  const total = invoices.reduce((t, i) => t + i.left, 0);
  let paid = Math.round((total - balance) * 100) / 100;
  if (paid <= 0.5) return invoices;
  const order = invoices
    .map((inv, index) => ({ inv, index }))
    .sort(
      (a, b) =>
        Number(isCarryInvoice(b.inv)) - Number(isCarryInvoice(a.inv)) ||
        (a.inv.date ?? "").localeCompare(b.inv.date ?? "") ||
        a.index - b.index,
    );
  const kept = new Map<number, OpenInvoice>();
  for (const { inv, index } of order) {
    if (paid >= inv.left - 0.005) {
      paid = Math.round((paid - inv.left) * 100) / 100;
      continue;
    }
    const left = Math.round((inv.left - paid) * 100) / 100;
    kept.set(index, { ...inv, left, paid: Math.round(((inv.paid ?? 0) + paid) * 100) / 100 });
    paid = 0;
  }
  return invoices.map((_, index) => kept.get(index)).filter((i): i is OpenInvoice => !!i);
}

/** Açık faturalardan: en eski ödenmemiş, açık fatura sayısı, devreden var mı, ay ay tutar */
function summarizeOpenInvoices(list: OpenInvoice[]) {
  const dated = list.map((i) => i.date).filter((d): d is string => !!d).sort();
  const byMonth = new Map<string, InvoiceMonth>();
  for (const i of list) {
    if (isCarryInvoice(i) || !i.date) continue;
    const m = i.date.slice(0, 7);
    const v = byMonth.get(m) ?? { month: m, amount: 0, left: 0 };
    v.amount = Math.round((v.amount + (i.amount ?? i.left)) * 100) / 100;
    v.left = Math.round((v.left + i.left) * 100) / 100;
    byMonth.set(m, v);
  }
  return {
    oldestUnpaid: dated[0] ?? null,
    openInvoices: list.filter((i) => !isCarryInvoice(i)).length,
    carryOver: list.some(isCarryInvoice),
    invoiceMonths: [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month)),
  };
}

async function planUpload(
  db: Db,
  sheet: ParsedReceivableSheet,
  unitInput: string | null | undefined,
  /** undefined: dosyadan bul · "" ya da null: bütün liste · değer: yalnız o tahsilat */
  collectorInput?: string | null,
) {
  const chosen = applyUnitChoice(sheet, unitInput);
  await assertCodeKeysMigrated(db);
  // Firma cari koduyla tanınır: kayıtlı kodun grup şirketi dosyadaki yazımdan bağımsız
  const choice = { ...chosen, rows: await resolveUnitsByCode(db, chosen.rows) };
  const matched = await matchReceivables(db, choice.rows);
  const latest = await latestRows(db);

  // Kodsuz eski kayıt ↔ cari kodlu yeni satır: aynı grup şirketinde aynı ünvan TEK eşleşmeyse
  // aynı firmadır (ör. Tahsilat-9 önce kodsuz yüklendi). Eski kayıt "listede yok" diye ayrı
  // kalmaz; mesaj, not, numara ve geçmiş yeni anahtara taşınır (yazarken relinkFirmRefs).
  const titleKey = (t: string) => companyKey(t) || normalizeSearch(t);
  const unitKeyOfKey = (firmKey: string) => firmKey.split("|")[1] ?? "";
  const newByTitle = new Map<string, Set<string>>();
  for (const r of matched) {
    if (!r.firmKey.startsWith("k:")) continue;
    const k = `${unitKeyOfKey(r.firmKey)}#${titleKey(r.title)}`;
    newByTitle.set(k, (newByTitle.get(k) ?? new Set()).add(firmRefOf(r.firmKey)));
  }
  const oldByTitle = new Map<string, Set<string>>();
  for (const b of latest) {
    if (b.firmKey.startsWith("k:")) continue;
    const k = `${unitKeyOfKey(b.firmKey)}#${titleKey(b.title)}`;
    oldByTitle.set(k, (oldByTitle.get(k) ?? new Set()).add(firmRefOf(b.firmKey)));
  }
  const relinks = new Map<string, string>();
  const latestRefs = new Set(latest.map((b) => firmRefOf(b.firmKey)));
  for (const [k, olds] of oldByTitle) {
    const news = newByTitle.get(k);
    if (olds.size !== 1 || news?.size !== 1) continue;
    const to = [...news][0];
    if (latestRefs.has(to)) continue; // yeni anahtar zaten kayıtlı: ayrı firma
    relinks.set([...olds][0], to);
  }
  const previous = relinks.size
    ? latest.map((b) => {
        const to = relinks.get(firmRefOf(b.firmKey));
        return to ? { ...b, firmKey: `${to}|${unitKeyOfKey(b.firmKey)}` } : b;
      })
    : latest;

  // Tahsilat kapsamı: seçildiyse o; seçilmediyse dosyadaki Tahsilat Takibi sütununda tek değer varsa o
  let collector: { value: string; auto: boolean } | null = null;
  if (collectorInput === undefined) {
    // Yazımı farklı aynı tahsilat ("Tahsilat-6" / "Tahsilat 6") tek değer sayılır
    const values = new Map<string, string>();
    for (const r of choice.rows) {
      const v = (r.dia?.collector ?? "").trim();
      if (v && !values.has(collectorKey(v))) values.set(collectorKey(v), v);
    }
    const onlyOne = [...values.values()];
    const allHave = choice.rows.every((r) => (r.dia?.collector ?? "").trim());
    if (onlyOne.length === 1 && allHave && choice.rows.length > 0) collector = { value: onlyOne[0], auto: true };
  } else if (collectorInput && collectorInput.trim()) {
    collector = { value: collectorInput.trim().replace(/\s+/g, " "), auto: false };
  }
  // Kokpit'te başka tahsilata taşınmış firmalar taşındığı tahsilatta sayılır
  const moved = collector
    ? new Map(
        (
          await db.receivableFirm.findMany({
            where: { collectorOverride: { not: null } },
            select: { firmRef: true, collectorOverride: true },
          })
        ).map((f) => [f.firmRef, f.collectorOverride!]),
      )
    : new Map<string, string>();
  const inCollector = (b: { firmKey: string; dia: unknown }) =>
    !collector ||
    collectorNorm(moved.get(firmRefOf(b.firmKey)) ?? (b.dia as { collector?: string | null } | null)?.collector) ===
      collectorNorm(collector.value);
  let outside = 0;

  // Kapsam: seçilen şirket · dosyadaki şirketler · (hiçbiri yoksa) hepsi
  const scope: Set<string> | null = choice.unit
    ? new Set([unitNorm(choice.unit)])
    : choice.hasColumn
      ? new Set(matched.map((r) => unitNorm(r.unit)))
      : null;
  const inScope = (unit: string | null) => !scope || scope.has(unitNorm(unit));

  const prevByKey = new Map<string, number>();
  const prevRefs = new Set<string>();
  for (const b of previous) {
    prevByKey.set(b.firmKey, round2((prevByKey.get(b.firmKey) ?? 0) + Number(b.balance)));
    prevRefs.add(firmRefOf(b.firmKey));
  }
  const hadPrevious = previous.length > 0;

  const fileKeys = new Set(matched.map((r) => r.firmKey));
  const fileRows: ImportRow[] = matched.map((r) => ({
    ...r,
    missing: false,
    seenAt: null,
    prevBalance: prevByKey.has(r.firmKey) ? prevByKey.get(r.firmKey)! : null,
    isNew: hadPrevious && !prevRefs.has(firmRefOf(r.firmKey)),
    confirmedAt: null,
  }));

  // Telefon sütunu olmayan liste (yalnız Cari Kodu / Ünvan / Bakiye…): numaralar son yüklemeden
  // taşınır. Yoksa İletişim'de öncelikli kişisi olmayan firmaların WhatsApp numarası boşalırdı.
  const sheetHasPhone = sheet.columns.some((c) => c.field === "mobile" || c.field === "phone");
  if (!sheetHasPhone) {
    const prevPhone = new Map<string, { phoneRaw: string | null; mobile: string | null }>();
    for (const b of previous) {
      if ((b.mobile || b.phoneRaw) && !prevPhone.has(b.firmKey)) prevPhone.set(b.firmKey, { phoneRaw: b.phoneRaw, mobile: b.mobile });
    }
    for (const r of fileRows) {
      const p = prevPhone.get(r.firmKey);
      if (!p || r.mobile || r.phoneRaw) continue;
      Object.assign(r, { phoneRaw: p.phoneRaw, mobile: p.mobile, hasOtherPhone: !p.mobile && !!p.phoneRaw });
    }
  }

  // Özet liste (fatura satırı yok): borçlu firmanın faturaları, en eski ödenmemiş fatura ve aylık
  // tutar son ayrıntılı listeden taşınır; yoksa Faturalar sekmesi boşalır, "X aydır ödenmiyor"
  // ve aylık tutar kaybolur. Borcu kapanan (bakiye ≤ 0) firmaya taşınmaz: faturalar ödendi sayılır.
  let invoicesCarried = 0;
  let invoicesCarriedFrom: Date | null = null;
  if (!sheet.detailRows) {
    const prevDetail = new Map<string, (typeof previous)[number]>();
    for (const b of previous) {
      if (!b.missing && Array.isArray(b.invoices) && b.invoices.length) prevDetail.set(b.firmKey, b);
    }
    for (const r of fileRows) {
      const p = prevDetail.get(r.firmKey);
      if (!p || r.balance <= 0 || r.invoices?.length) continue;
      const from = p.invoicesFrom ?? p.seenAt;
      // Arada gelen ödeme en eski faturadan başlayarak düşülür (DİA da böyle kapatır): kalan
      // bakiye kadar en yeni faturalar açık kalır. Yoksa ödeme gelmiş firma "11 aydır ödenmiyor"
      // görünür ve mesaj gider.
      const open = payOldestFirst(p.invoices as OpenInvoice[], r.balance);
      Object.assign(r, {
        ...summarizeOpenInvoices(open),
        invoices: open,
        invoiceMonthly: p.invoiceMonthly === null ? null : Number(p.invoiceMonthly),
        invoicesFrom: from,
      });
      invoicesCarried++;
      if (from && (!invoicesCarriedFrom || from < invoicesCarriedFrom)) invoicesCarriedFrom = from;
    }
  }

  const carried: ImportRow[] = [];
  const missing: ImportRow[] = [];
  // Firma hiçbir yüklemede silinmez: dosyada olmayan her satır son bilinen bakiyesiyle kalır
  for (const b of previous) {
    if (inScope(b.unit) && !fileKeys.has(b.firmKey) && !inCollector(b)) {
      // Başka tahsilatın firması: bu dosya onu kapsamıyor, olduğu gibi kalır
      carried.push(fromLatest(b, b.missing));
      outside++;
      continue;
    }
    if (!inScope(b.unit)) {
      if (b.unit === null && scope) {
        // Grup şirketi belirtilmemiş eski borç, bu kez grup şirketiyle geliyor: iki kez
        // sayılmasın diye bakiyesi 0'a iner, satır (firma) kalır
        carried.push({ ...fromLatest(b, true), balance: 0, prevBalance: Number(b.balance) });
        continue;
      }
      carried.push(fromLatest(b, b.missing));
    } else if (!fileKeys.has(b.firmKey)) {
      missing.push(fromLatest(b, true));
    }
  }

  // Önizleme özeti: yalnız borçlu olup dosyada olmayanlar uyarılır
  const missingDebt = missing.filter((r) => r.balance > 0);
  const inScopePrevDebtors = previous.filter(
    (b) => inScope(b.unit) && (fileKeys.has(b.firmKey) || inCollector(b)) && Number(b.balance) > 0 && !b.missing,
  );
  const newlyMissing = missingDebt.filter((m) => !previous.find((b) => b.firmKey === m.firmKey)?.missing).length;
  const debtorsIn = fileRows.filter((r) => r.balance > 0);
  const added = debtorsIn.filter((r) => r.isNew);
  const paid = fileRows.filter((r) => r.prevBalance !== null && r.prevBalance > 0 && r.balance < r.prevBalance - 0.5);
  const increased = fileRows.filter((r) => r.prevBalance !== null && r.balance > r.prevBalance + 0.5);
  const byAmount = (a: ImportRow, b: ImportRow) => b.balance - a.balance;
  const sum = (rows: ImportRow[], f: (r: ImportRow) => number) => round2(rows.reduce((t, r) => t + f(r), 0));
  const freshness: Freshness = {
    missing: {
      count: missingDebt.length,
      total: sum(missingDebt, (r) => r.balance),
      newlyMissing,
      rows: [...missingDebt].sort(byAmount).slice(0, LIST_LIMIT).map(freshnessRow),
    },
    added: { count: added.length, total: sum(added, (r) => r.balance), rows: [...added].sort(byAmount).slice(0, LIST_LIMIT).map(freshnessRow) },
    paid: {
      count: paid.length,
      total: sum(paid, (r) => r.prevBalance! - r.balance),
      rows: [...paid]
        .sort((a, b) => b.prevBalance! - b.balance - (a.prevBalance! - a.balance))
        .slice(0, LIST_LIMIT)
        .map(freshnessRow),
    },
    increased: { count: increased.length, total: sum(increased, (r) => r.balance - r.prevBalance!) },
    previousDebtors: inScopePrevDebtors.length,
    suspicious: newlyMissing >= 5 && newlyMissing >= inScopePrevDebtors.length * 0.2,
  };

  const byUnit = new Map<string, { name: string; rows: number; total: number; seenAt: string | null }>();
  for (const r of carried) {
    const name = r.unit ?? "Grup şirketi yok";
    const u = byUnit.get(name) ?? { name, rows: 0, total: 0, seenAt: null };
    u.rows++;
    if (r.balance > 0) u.total = round2(u.total + r.balance);
    const seen = r.seenAt?.toISOString() ?? null;
    if (seen && (!u.seenAt || seen < u.seenAt)) u.seenAt = seen;
    byUnit.set(name, u);
  }
  const group: GroupUpload = {
    unit: choice.unit,
    ignored: choice.ignored,
    carried: [...byUnit.values()].sort((a, b) => a.name.localeCompare(b.name, "tr")),
    collector: collector ? { ...collector, outside } : null,
    relinked: relinks.size,
    invoicesCarried: invoicesCarried
      ? { firms: invoicesCarried, from: invoicesCarriedFrom?.toISOString() ?? null }
      : null,
  };
  return { fileRows, carried, missing, freshness, group, relinks };
}

/** Grup şirketi seçildiyse "grup şirketi sütunu yok" uyarısı anlamsız; güncellik uyarıları eklenir */
function finishPreview(preview: ReceivablePreview, group: GroupUpload, freshness: Freshness) {
  const warnings = group.unit
    ? preview.warnings.filter((w) => !w.startsWith("Grup şirketleri sütunu yok"))
    : [...preview.warnings];
  if (freshness.missing.count) {
    warnings.unshift(
      (freshness.suspicious ? "Dosya eksik olabilir! " : "") +
        `Önceki yüklemede borçlu olan ${freshness.missing.count} firma (${money(freshness.missing.total)}) bu dosyada yok. ` +
        "Silinmez, sıfırlanmaz: \"Yeni listede yok\" listesinde ayrı durur ve onlara mesaj gitmez.",
    );
  }
  if (group.invoicesCarried) {
    const day = group.invoicesCarried.from ? group.invoicesCarried.from.slice(0, 10).split("-").reverse().join(".") : null;
    warnings.unshift(
      `Bu liste özet (fatura satırı yok): ${group.invoicesCarried.firms} borçlu firmanın faturaları` +
        (day ? ` ${day} tarihli` : "") +
        " son ayrıntılı listeden taşınır. Arada ödenen faturalar, yeni ayrıntılı liste gelene kadar açık görünebilir.",
    );
  }
  if (group.relinked) {
    warnings.unshift(
      `${group.relinked} firma, cari kodu olmadan kaydedilmiş eski kaydıyla ünvandan eşleşti: ` +
        "aynı firma sayılır, mesaj, not, numara ve geçmişi cari kodlu kayda taşınır.",
    );
  }
  if (group.collector) {
    warnings.unshift(
      `Bu dosya yalnız "${group.collector.value}" listesi olarak yüklenecek: yalnız bu tahsilatın firmaları güncellenir` +
        (group.collector.outside ? `, diğer ${group.collector.outside} firmaya dokunulmaz.` : "."),
    );
  }
  return {
    ...preview,
    warnings,
    missingColumns: group.unit ? preview.missingColumns.filter((c) => c !== FIELD_LABELS.unit) : preview.missingColumns,
    group,
    freshness,
  };
}

const money = (n: number) =>
  n.toLocaleString("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 });

export async function previewReceivableImport(
  db: Db,
  sheet: ParsedReceivableSheet,
  unit?: string | null,
  collector?: string | null,
) {
  const plan = await planUpload(db, sheet, unit, collector);
  const actions = await inferFromImport(db, [...plan.fileRows, ...plan.carried, ...plan.missing]);
  return finishPreview(
    buildReceivablePreview(sheet, plan.fileRows, await latestImport(db), summarizeInferences(actions)),
    plan.group,
    plan.freshness,
  );
}

/**
 * Firma cari koduyla eşleştikten sonra Tahsilat Takibi en son yüklenen listeye göre olur:
 * - Önceki listede başka tahsilattaysa (ör. Tahsilat 6 → Tahsilat 5) firma geçmişine yazılır.
 * - Kokpit'te elle taşınmışsa: DİA'daki değer değiştiyse ya da taşınan değere eşitlendiyse
 *   taşıma kaldırılır (yeni liste geçerli). DİA değişmediyse elle taşıma korunur.
 * Yazım farkı ("Tahsilat-6" / "Tahsilat 6") değişiklik sayılmaz.
 */
async function syncCollectorChanges(db: Db, fileRows: ImportRow[], before: { firmKey: string; dia: unknown }[]) {
  const collectorIn = (dia: unknown) => ((dia as DiaInfo | null)?.collector ?? "").trim();
  const prev = new Map<string, string>();
  for (const b of before) {
    const c = collectorIn(b.dia);
    const ref = firmRefOf(b.firmKey);
    if (c && !prev.has(ref)) prev.set(ref, c);
  }
  const now = new Map<string, string>();
  const changes = new Map<string, { from: string; to: string }>();
  for (const r of fileRows) {
    const c = collectorIn(r.dia);
    const ref = firmRefOf(r.firmKey);
    if (!c || now.has(ref)) continue;
    now.set(ref, c);
    const p = prev.get(ref);
    if (p && collectorKey(p) !== collectorKey(c)) changes.set(ref, { from: p, to: c });
  }
  if (!now.size) return;
  const firms = await db.receivableFirm.findMany({
    where: { firmRef: { in: [...now.keys()] } },
    select: { id: true, firmRef: true, collectorOverride: true },
  });
  const clear: number[] = [];
  const logs: { firmId: number; text: string }[] = [];
  for (const f of firms) {
    const change = changes.get(f.firmRef);
    const current = now.get(f.firmRef)!;
    if (f.collectorOverride && (change || collectorKey(f.collectorOverride) === collectorKey(current))) {
      clear.push(f.id);
      logs.push({
        firmId: f.id,
        text: change
          ? `Tahsilat Takibi DİA'da değişti: ${change.from} → ${change.to}. Kokpit'teki taşıma (${f.collectorOverride}) kaldırıldı, yeni liste geçerli.`
          : `Tahsilat Takibi DİA'da da ${current} oldu; Kokpit'teki taşıma kaldırıldı.`,
      });
    } else if (change) {
      logs.push({ firmId: f.id, text: `Tahsilat Takibi değişti: ${change.from} → ${change.to} (yeni liste)` });
    }
  }
  if (clear.length) await db.receivableFirm.updateMany({ where: { id: { in: clear } }, data: { collectorOverride: null } });
  for (let i = 0; i < logs.length; i += BATCH_SIZE) await db.receivableFirmLog.createMany({ data: logs.slice(i, i + BATCH_SIZE) });
}

export async function applyReceivableImport(
  prisma: PrismaClient,
  sheet: ParsedReceivableSheet,
  meta: { fileName: string; userId: number | null; unit?: string | null; collector?: string | null },
): Promise<{ importId: number; preview: ReturnType<typeof finishPreview> }> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(${IMPORT_LOCK_ID}::bigint)::text AS locked`;
      const plan = await planUpload(tx, sheet, meta.unit, meta.collector);
      // Kodsuz eski kayıtlar cari kodlu anahtara taşınır (Kokpit kaydı, geçmiş bakiyeler, hareketler)
      if (plan.relinks.size) await relinkFirmRefs(tx, plan.relinks);
      // Kokpit'ten girilen cep numaraları Excel'deki numaranın yerine geçer
      const overrides = new Map(
        (
          await tx.receivableFirm.findMany({
            where: { mobileOverride: { not: null } },
            select: { firmRef: true, mobileOverride: true },
          })
        ).map((f) => [f.firmRef, f.mobileOverride!]),
      );
      const rows = [...plan.fileRows, ...plan.carried, ...plan.missing].map((r) => {
        const m = overrides.get(firmRefOf(r.firmKey));
        return m ? { ...r, mobile: m } : r;
      });
      // Tahsilat Takibi en son listeye göre: DİA'da değiştiyse Kokpit'teki taşıma kaldırılır
      await syncCollectorChanges(tx, plan.fileRows, await latestRows(tx));
      const actions = await inferFromImport(tx, rows);
      const preview = finishPreview(
        buildReceivablePreview(sheet, plan.fileRows, await latestImport(tx), summarizeInferences(actions)),
        plan.group,
        plan.freshness,
      );
      // Geçmiş listesindeki rakamlar bütün grup şirketlerini (taşınanlar dahil) kapsar
      const debtors = rows.filter((r) => r.balance > 0);

      const created = await tx.receivableImport.create({
        data: {
          fileName: (plan.group.unit ? `${plan.group.unit} · ${meta.fileName}` : meta.fileName).slice(0, 255),
          sheetName: sheet.sheetName,
          excelRows: sheet.excelRows,
          rowCount: rows.length,
          matched: debtors.filter((r) => r.customerId).length,
          debtorCount: debtors.length,
          totalDebt: round2(debtors.reduce((sum, r) => sum + r.balance, 0)),
          withMobile: debtors.filter((r) => r.mobile).length,
          // Önizlemenin aynısı (listeler dahil): geçmişte gösterilir. TC içermez.
          details: { version: 2, preview } as unknown as Prisma.InputJsonObject,
          createdById: meta.userId,
        },
        select: { id: true, createdAt: true },
      });

      for (let i = 0; i < rows.length; i += BATCH_SIZE) {
        await tx.receivableBalance.createMany({
          data: rows.slice(i, i + BATCH_SIZE).map((r) => ({
            importId: created.id,
            excelRow: r.row,
            customerId: r.customerId,
            firmKey: r.firmKey,
            title: r.title.slice(0, 500),
            unit: r.unit,
            code: r.code,
            taxNumber: r.taxNumber && digits(r.taxNumber).length === 11 ? null : r.taxNumber,
            phoneRaw: r.phoneRaw,
            mobile: r.mobile,
            balance: r.balance,
            overdueAmount: r.overdueAmount,
            dueDate: r.dueDate ? new Date(`${r.dueDate}T00:00:00Z`) : null,
            overdueDays: r.overdueDays,
            missing: r.missing,
            seenAt: r.seenAt ?? created.createdAt,
            prevBalance: r.prevBalance,
            isNew: r.isNew,
            confirmedAt: r.confirmedAt,
            oldestUnpaid: r.oldestUnpaid ? new Date(`${r.oldestUnpaid}T00:00:00Z`) : null,
            openInvoices: r.openInvoices ?? null,
            invoiceMonthly: r.invoiceMonthly ?? null,
            carryOver: r.carryOver ?? false,
            invoiceMonths: r.invoiceMonths?.length ? (r.invoiceMonths as unknown as Prisma.InputJsonArray) : Prisma.DbNull,
            invoices: r.invoices?.length ? (r.invoices as unknown as Prisma.InputJsonArray) : Prisma.DbNull,
            invoicesFrom: r.invoicesFrom ?? null,
            dia: r.dia ? (r.dia as unknown as Prisma.InputJsonObject) : Prisma.DbNull,
          })),
        });
      }

      // Açık hatırlatmalar: ödeme geldi / söz tutulmadı
      await applyInferences(tx, actions, created.id);

      return { importId: created.id, preview };
    },
    { maxWait: 30_000, timeout: 5 * 60_000 },
  );
}

/* =================================================================
 * Okuma: liste, yükleme geçmişi, firma geçmişi
 * ================================================================= */

const userName = (user: { firstName: string; lastName: string } | null) =>
  user ? `${user.firstName} ${user.lastName}`.trim() : null;

const importSelect = {
  id: true,
  fileName: true,
  excelRows: true,
  rowCount: true,
  matched: true,
  debtorCount: true,
  totalDebt: true,
  withMobile: true,
  createdAt: true,
  createdBy: { select: { firstName: true, lastName: true } },
} as const;

type ImportRecord = Prisma.ReceivableImportGetPayload<{ select: typeof importSelect }>;

const serializeImport = (i: ImportRecord) => ({
  id: i.id,
  fileName: i.fileName,
  excelRows: i.excelRows,
  rowCount: i.rowCount,
  matched: i.matched,
  debtorCount: i.debtorCount,
  totalDebt: Number(i.totalDebt),
  withMobile: i.withMobile,
  createdAt: i.createdAt.toISOString(),
  createdBy: userName(i.createdBy),
});

export async function listReceivableImports(db: Db, limit = 50) {
  const rows = await db.receivableImport.findMany({ orderBy: { id: "desc" }, take: limit, select: importSelect });
  return rows.map(serializeImport);
}

export async function getReceivableImportDetails(db: Db, id: number) {
  const item = await db.receivableImport.findUnique({
    where: { id },
    select: { ...importSelect, sheetName: true, details: true },
  });
  if (!item) return null;
  const details = item.details as { preview?: ReceivablePreview } | null;
  return { ...serializeImport(item), sheetName: item.sheetName, preview: details?.preview ?? null };
}

const dateOnly = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * Bir yüklemenin bütün satırları (varsayılan: en son yükleme). Her satıra bir
 * önceki yüklemedeki bakiyesi eklenir: arada ödeme yapılmış mı görülsün.
 * Filtreleme ve sıralama ekranda yapılır (3-6 bin satır).
 */
export async function listReceivables(db: Db, importId?: number, settingsOverride?: RuleSettings) {
  const current = await db.receivableImport.findFirst({
    where: importId ? { id: importId } : undefined,
    orderBy: { id: "desc" },
    select: importSelect,
  });
  if (!current) {
    return {
      import: null,
      previous: null,
      settings: await getRuleSettings(db),
      today: todayInIstanbul(),
      kapso: kapsoStatus(),
      groupCompanies: await groupCompanies(db),
      unitDates: {} as Record<string, string>,
      rows: [],
    };
  }

  const previous = await db.receivableImport.findFirst({
    where: { id: { lt: current.id } },
    orderBy: { id: "desc" },
    select: importSelect,
  });

  const [balances, previousBalances] = await Promise.all([
    db.receivableBalance.findMany({
      where: { importId: current.id },
      orderBy: { id: "asc" },
      select: {
        id: true,
        customerId: true,
        customer: { select: { name: true, units: true } },
        firmKey: true,
        title: true,
        unit: true,
        code: true,
        taxNumber: true,
        phoneRaw: true,
        mobile: true,
        balance: true,
        overdueAmount: true,
        dueDate: true,
        overdueDays: true,
        missing: true,
        seenAt: true,
        prevBalance: true,
        isNew: true,
        confirmedAt: true,
        oldestUnpaid: true,
        openInvoices: true,
        invoiceMonthly: true,
        carryOver: true,
        invoices: true,
        dia: true,
      },
    }),
    previous
      ? db.receivableBalance.findMany({
          where: { importId: previous.id },
          select: { firmKey: true, balance: true },
        })
      : Promise.resolve([]),
  ]);

  const before = new Map<string, number>();
  for (const b of previousBalances) before.set(b.firmKey, round2((before.get(b.firmKey) ?? 0) + Number(b.balance)));

  // Ödeme geçmişi: yüklemeler boyunca bakiye düştü mü
  const payment = await paymentHistory(db, current.id, current.createdAt);

  // Mesaj kuralı firma bazında (birimler toplanır)
  const today = todayInIstanbul();
  const firmRows = new Map<string, typeof balances>();
  for (const b of balances) {
    const ref = firmRefOf(b.firmKey);
    firmRows.set(ref, [...(firmRows.get(ref) ?? []), b]);
  }
  // Bu ay gelen ödeme (takvimdeki bu ayın kutusu): küçük borçta mesaj kuralı
  const isLatest = current.id === (await latestImport(db))?.id;
  const ruleSettings = settingsOverride ?? (await getRuleSettings(db));
  const [monthPaid, recentPaid] = isLatest
    ? await Promise.all([paymentsThisMonth(db, null), paymentsRecent(db, null, ruleSettings.regularDays)])
    : [new Map<string, Map<string, number>>(), new Map<string, Map<string, number>>()];
  const firmTotals = new Map(
    [...firmRows].map(([ref, list]) => [
      ref,
      {
        ...effectiveBalance(
          list.map((b) => ({ ...b, seenAt: b.seenAt ?? current.createdAt })),
          monthPaid.get(ref),
          recentPaid.get(ref),
        ),
        hasMobile: list.some((b) => !!b.mobile),
        mobile: list.find((b) => b.mobile)?.mobile ?? null,
      },
    ]),
  );
  // Grup şirketi başına son güncelleme: o şirketin dosyadan okunan satırlarının en yenisi
  const unitDates = new Map<string, string>();
  for (const b of balances) {
    if (b.missing) continue;
    const seen = (b.seenAt ?? current.createdAt).toISOString();
    const name = b.unit ?? "";
    if (!unitDates.has(name) || unitDates.get(name)! < seen) unitDates.set(name, seen);
  }
  const settings = ruleSettings;
  const states = await loadFirmStates(db, [...firmTotals.keys()]);
  const decisions = new Map(
    [...firmTotals].map(([ref, total]) => {
      const state = states.get(ref) ?? DEFAULT_FIRM_STATE;
      return [ref, { decision: decide(total, state, settings, today), firm: summarizeFirm(state, today) }];
    }),
  );

  return {
    import: serializeImport(current),
    previous: previous ? serializeImport(previous) : null,
    settings,
    today,
    kapso: kapsoStatus(),
    groupCompanies: await groupCompanies(db),
    /** Grup şirketi → bakiyelerin en son okunduğu an ("" = grup şirketi belirtilmemiş) */
    unitDates: Object.fromEntries(unitDates),
    rows: balances.map((b) => ({
      firmRef: firmRefOf(b.firmKey),
      ...decisions.get(firmRefOf(b.firmKey))!,
      payment: payment.get(firmRefOf(b.firmKey)) ?? null,
      id: b.id,
      customerId: b.customerId,
      customerName: b.customer?.name ?? null,
      /** Kokpit firma kaydındaki grup şirketleri (Cari Aktarımı) */
      customerUnits: b.customer?.units ?? [],
      firmKey: b.firmKey,
      title: b.title,
      unit: b.unit,
      code: b.code,
      taxNumber: b.taxNumber,
      phoneRaw: b.phoneRaw,
      mobile: b.mobile,
      balance: Number(b.balance),
      overdueAmount: b.overdueAmount === null ? null : Number(b.overdueAmount),
      dueDate: dateOnly(b.dueDate),
      overdueDays: b.overdueDays,
      /** Vadesi geçmiş faturalardan (DİA ayrıntılı liste): en eski ödenmemiş, açık fatura, aylık tutar */
      oldestUnpaid: dateOnly(b.oldestUnpaid),
      openInvoices: b.openInvoices,
      invoiceMonthly: b.invoiceMonthly === null ? null : Number(b.invoiceMonthly),
      carryOver: b.carryOver,
      /** DİA'daki diğer sütunlar (Tahsilat Takibi, Müşteri Durumu…): yalnız gösterilir */
      dia: (b.dia as DiaInfo | null) ?? null,
      /** Önceki bakiye (okunduğu andaki). Önceki yüklemede yoksa null */
      previousBalance: b.seenAt
        ? b.prevBalance === null
          ? null
          : Number(b.prevBalance)
        : previous
          ? (before.get(b.firmKey) ?? null)
          : null,
      /** Bu satır son dosyada yoktu: eski bakiyesiyle duruyor */
      missing: b.missing,
      /** Bakiyenin Excel'den en son okunduğu an */
      seenAt: (b.seenAt ?? current.createdAt).toISOString(),
      isNew: b.isNew,
      confirmedAt: b.confirmedAt?.toISOString() ?? null,
    })),
  };
}

/**
 * Firmanın (bütün birimleri) yüklemeler boyunca bakiyesi, en yeni önce. Her yüklemede
 * birimlere göre döküm de döner. (Birim seçiliyken ekran yalnız o birimi gösterir.)
 */
export async function getFirmBalanceHistory(db: Db, firmRef: string, limit = 24) {
  const rows = await db.receivableBalance.findMany({
    where: { firmKey: { startsWith: `${firmRef}|` } },
    orderBy: { importId: "desc" },
    select: {
      unit: true,
      balance: true,
      dueDate: true,
      overdueDays: true,
      import: { select: { id: true, createdAt: true, fileName: true } },
    },
  });
  const byImport = new Map<
    number,
    { importId: number; importedAt: string; fileName: string; balance: number; units: { unit: string | null; balance: number }[] }
  >();
  for (const r of rows) {
    const item = byImport.get(r.import.id) ?? {
      importId: r.import.id,
      importedAt: r.import.createdAt.toISOString(),
      fileName: r.import.fileName,
      balance: 0,
      units: [],
    };
    item.balance = round2(item.balance + Number(r.balance));
    item.units.push({ unit: r.unit, balance: Number(r.balance) });
    byImport.set(r.import.id, item);
  }
  return [...byImport.values()].slice(0, limit);
}

/** Firma + birimin yüklemeler boyunca bakiyesi (en yeni önce) */
export async function getReceivableHistory(db: Db, firmKey: string, limit = 24) {
  const rows = await db.receivableBalance.findMany({
    where: { firmKey },
    orderBy: { importId: "desc" },
    take: limit,
    select: {
      balance: true,
      overdueAmount: true,
      dueDate: true,
      overdueDays: true,
      mobile: true,
      import: { select: { id: true, createdAt: true, fileName: true } },
    },
  });
  return rows.map((r) => ({
    importId: r.import.id,
    importedAt: r.import.createdAt.toISOString(),
    fileName: r.import.fileName,
    balance: Number(r.balance),
    overdueAmount: r.overdueAmount === null ? null : Number(r.overdueAmount),
    dueDate: dateOnly(r.dueDate),
    overdueDays: r.overdueDays,
    mobile: r.mobile,
  }));
}

/* =================================================================
 * Ödeme geçmişi
 * ================================================================= */

export type PaymentHistory = {
  /** Bu tarihten beri bakiye hiç düşmedi (YYYY-MM-DD) */
  since: string;
  /** Bugüne kadar geçen ay (tam) */
  months: number;
  /** Geçmişin başından beri ödeme görülmedi: gerçek süre daha uzun olabilir */
  atLeast: boolean;
  /** Son görülen ödeme (bakiye düşüşü) yüklemesinin tarihi */
  lastPaymentAt: string | null;
};

/**
 * Firma (birimler toplanır) için yüklemeler boyunca bakiye dizisi çıkarılır. Sondan
 * geriye: bakiye bir öncekinden düşmediği ve sıfıra inmediği sürece "ödeme yok"
 * sayılır. Düşüş görülen yükleme "son ödeme", sıfırdan borca geçilen yükleme
 * "borcun başladığı gün"dür. Yüklemeler ne kadar sık yapılırsa sonuç o kadar keskin.
 */
async function paymentHistory(db: Db, currentId: number, currentAt: Date) {
  const imports = await db.receivableImport.findMany({
    where: { id: { lte: currentId } },
    orderBy: { id: "asc" },
    select: { id: true, createdAt: true },
  });
  const rows = await db.receivableBalance.findMany({
    where: { importId: { in: imports.map((i) => i.id) } },
    select: { importId: true, firmKey: true, balance: true },
  });
  const index = new Map(imports.map((imp, i) => [imp.id, i]));
  const series = new Map<string, number[]>();
  for (const r of rows) {
    const ref = firmRefOf(r.firmKey);
    const s = series.get(ref) ?? new Array<number>(imports.length).fill(0);
    s[index.get(r.importId)!] += Math.max(0, Number(r.balance)); // alacaklı şirket borçtan düşülmez
    series.set(ref, s);
  }

  const day = (d: Date) => d.toISOString().slice(0, 10);
  const result = new Map<string, PaymentHistory>();
  for (const [ref, s] of series) {
    let i = s.length - 1;
    if (s[i] <= 0) continue;
    while (i > 0 && s[i - 1] > 0 && !(s[i] < s[i - 1] - 0.5)) i--;
    const paid = i > 0 && s[i - 1] > 0 && s[i] < s[i - 1] - 0.5;
    const since = imports[i].createdAt;
    result.set(ref, {
      since: day(since),
      months: Math.floor((currentAt.getTime() - since.getTime()) / (30.44 * 86_400_000)),
      atLeast: i === 0,
      lastPaymentAt: paid ? day(since) : null,
    });
  }
  return result;
}

/**
 * Grup şirketleri (AKER, DANIŞMANLIK, OSGB…): Kokpit'teki cari firmaların grup
 * şirketleri (Cari Aktarımı "Firma Adı" sütunu). Bakiye dosyasında grup şirketi
 * sütunu olmasa da seçici bu listeyle çıkar.
 */
async function groupCompanies(db: Db): Promise<string[]> {
  const rows = await db.$queryRaw<{ unit: string }[]>`
    SELECT DISTINCT unnest("units") AS unit FROM "Customer"
    WHERE "mergedIntoId" IS NULL AND "isActive" = true`;
  return rows
    .map((r) => r.unit.trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, "tr"));
}
