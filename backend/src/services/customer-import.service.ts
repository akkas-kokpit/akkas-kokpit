/**
 * Cari listesi aktarımı: Excel'i okur, mevcut firmalarla karşılaştırır, önizleme
 * çıkarır ve onaylanınca veritabanına yazar. Hem "Cari Aktarımı" sayfası hem de
 * terminal komutu (scripts/import-customers.ts) bu dosyayı kullanır.
 *
 * Kurallar
 * - Firma = "Ünvan" sütunu. "Firma Adı" sütunu carinin bizdeki birimidir
 *   (AKER, OSGB, PATENT…). Aynı firma birden fazla birimdeyse tek firma olur,
 *   birimleri "units" alanında birlikte tutulur.
 * - Sadece ekler ve günceller. Excel'de olmayan firmalara dokunulmaz, hiçbir firma
 *   silinmez ya da pasife alınmaz.
 * - Excel satırı mevcut bir cari firmayla eşleşirse (aynı vergi no / TC + benzer
 *   ünvan; numarasızsa aynı ünvan + şehir):
 *     yeni birim varsa firmanın birimlerine EKLENİR (eskiler silinmez),
 *     firmada boş olan bilgiler (adres, vergi dairesi…) Excel'den doldurulur,
 *     dolu bilgiler ve firma adı değiştirilmez, pasif firma yeniden aktif olur.
 * - Eşleşmezse yeni cari firma oluşur. Aynı numarada ünvanı benzemeyen bir firma
 *   varsa yine yeni firma oluşur ama "kontrol edilmeli" olarak işaretlenir.
 * - Yazımdan sonra cariye girmiş kullanıcı firmaları (USER) cari kaydına
 *   birleştirilir (mergeUserFirmsIntoCari). Ziyaret, Check-Up, teklif ve kişiler taşınır.
 * - TC kimlik no hiçbir önizlemede dönmez.
 * - Her yükleme CustomerImport tablosuna yazılır: özet sayılar ve yükleme anındaki
 *   önizlemenin aynısı (details.version = 2). Excel dosyası saklanmaz.
 */
import ExcelJS from "exceljs";

import { AppError } from "../errors/app-error.js";
import { codeKeyOf, unitKeyOf } from "../utils/cari-code.js";
import { knownCodeUnits, unitOfCode } from "./cari-code-units.js";
import type { Prisma, PrismaClient } from "../generated/prisma/client.js";
import {
  coreTokens,
  dedupeCustomers,
  idNumber,
  matchReason,
  similar,
  type CustomerRow,
  type DedupeGroup,
} from "../utils/customer-dedupe.js";
import { buildCustomerSearchText, normalizeSearch } from "../utils/customer-search.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { companyKey, mergeUserFirmsIntoCari, type Db } from "./customer-registry.js";

/* =================================================================
 * Excel okuma
 * ================================================================= */

/** Excel başlığı (sadeleştirilmiş) -> alan */
export const CUSTOMER_HEADERS = {
  "firma adi": "name",
  unvan: "title",
  ilce: "district",
  sehir: "city",
  "vergi numarasi": "taxNumber",
  "tc kimlik no": "tcNo",
  "vergi dairesi": "taxOffice",
  "adres 1": "address1",
  "adres 2": "address2",
  "cari kart kodu": "code",
} as const;

/** Hata mesajlarında gösterilen başlıklar */
const HEADER_LABELS: Record<keyof typeof CUSTOMER_HEADERS, string> = {
  "firma adi": "Firma Adı",
  unvan: "Ünvan",
  ilce: "İlçe",
  sehir: "Şehir",
  "vergi numarasi": "Vergi Numarası",
  "tc kimlik no": "TC Kimlik No",
  "vergi dairesi": "Vergi Dairesi",
  "adres 1": "Adres 1",
  "adres 2": "Adres 2",
  "cari kart kodu": "Cari Kart Kodu",
};

type Field = (typeof CUSTOMER_HEADERS)[keyof typeof CUSTOMER_HEADERS];

export type ParsedCustomerSheet = {
  sheetName: string;
  rows: CustomerRow[];
  /** Tamamen boş satır sayısı */
  emptyRows: number;
  /** Ünvanı boş olduğu için atlanan Excel satırları */
  noTitleRows: number[];
  /** Cari Kart Kodu boş satırlar: yüklenmez (firma cari koduyla tanınır) */
  noCodeRows: { row: number; title: string }[];
};

const digits = (value: string | null | undefined) => (value ?? "").replace(/\D/g, "");
const isTcLike = (value: string | null | undefined) => digits(value).length === 11;

const invalidFile = (message: string) =>
  new AppError(message, {
    statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
    code: "INVALID_CUSTOMER_FILE",
  });

/** En fazla bu kadar firma satırı (yanlış dosya yüklenmesine karşı) */
const MAX_ROWS = 50_000;

/**
 * Excel'i okur. Başlıklardan biri eksikse hiçbir şey yapmadan hata verir:
 * yanlış dosya ya da kaymış sütun yüzünden hatalı kayıt oluşmasın.
 */
export async function readCustomerWorkbook(
  source: Buffer | string,
): Promise<ParsedCustomerSheet> {
  const workbook = new ExcelJS.Workbook();
  try {
    if (typeof source === "string") await workbook.xlsx.readFile(source);
    else await workbook.xlsx.load(source as unknown as ExcelJS.Buffer);
  } catch {
    throw invalidFile("Dosya okunamadı. Excel (.xlsx) dosyası olduğundan emin olun.");
  }

  const sheet =
    workbook.worksheets.find((ws) => normalizeSearch(ws.name).startsWith("carikartlistesi")) ??
    workbook.worksheets[0];
  if (!sheet) throw invalidFile("Excel dosyasında sayfa bulunamadı.");

  // Başlık satırı: sütun numarası -> alan
  const columns = new Map<number, Field>();
  sheet.getRow(1).eachCell((cell, col) => {
    const field = CUSTOMER_HEADERS[normalizeSearch(cell.text) as keyof typeof CUSTOMER_HEADERS];
    if (field && ![...columns.values()].includes(field)) columns.set(col, field);
  });
  const found = new Set(columns.values());
  const missing = (Object.keys(CUSTOMER_HEADERS) as (keyof typeof CUSTOMER_HEADERS)[])
    .filter((header) => !found.has(CUSTOMER_HEADERS[header]))
    .map((header) => HEADER_LABELS[header]);
  if (missing.length) {
    throw invalidFile(
      `"${sheet.name}" sayfasının ilk satırında şu sütunlar bulunamadı: ${missing.join(", ")}. ` +
        "Sütun başlıklarını kontrol edin.",
    );
  }

  const rows: CustomerRow[] = [];
  const noTitleRows: number[] = [];
  const noCodeRows: { row: number; title: string }[] = [];
  let emptyRows = 0;

  sheet.eachRow({ includeEmpty: false }, (excelRow, rowNumber) => {
    if (rowNumber === 1) return;
    const row: CustomerRow = {
      row: rowNumber, name: null, title: null, address1: null, address2: null,
      district: null, city: null, taxOffice: null, taxNumber: null, tcNo: null, code: null,
    };
    for (const [col, field] of columns) {
      const text = excelRow.getCell(col).text.replace(/\s+/g, " ").trim();
      row[field] = text || null;
    }
    const { row: _row, ...values } = row;
    if (Object.values(values).every((v) => !v)) {
      emptyRows++;
      return;
    }
    // Ünvan yoksa firma belli değil ("Firma Adı" yalnızca birim)
    if (!row.title) {
      noTitleRows.push(rowNumber);
      return;
    }
    row.taxNumber = digits(row.taxNumber) || row.taxNumber;
    row.tcNo = digits(row.tcNo) || null;
    row.code = row.code ? codeKeyOf(row.code) : null;
    if (!row.code) {
      noCodeRows.push({ row: rowNumber, title: row.title });
      return;
    }
    rows.push(row);
  });

  if (rows.length > MAX_ROWS) {
    throw invalidFile(`Dosyada ${rows.length} firma satırı var; en fazla ${MAX_ROWS} satır yüklenebilir.`);
  }
  if (rows.length === 0) {
    throw invalidFile(
      noCodeRows.length
        ? `Dosyada yüklenecek firma satırı yok: ${noCodeRows.length} satırın Cari Kart Kodu boş.`
        : "Dosyada yüklenecek firma satırı bulunamadı (Ünvan sütunu boş).",
    );
  }

  return { sheetName: sheet.name, rows, emptyRows, noTitleRows, noCodeRows };
}

/* =================================================================
 * Plan: Excel satırları mevcut firmalarla karşılaştırılır
 * ================================================================= */

const existingSelect = {
  id: true,
  importKey: true,
  name: true,
  units: true,
  address1: true,
  address2: true,
  district: true,
  city: true,
  taxOffice: true,
  taxNumber: true,
  tcNo: true,
  isActive: true,
} as const;

type ExistingFirm = Prisma.CustomerGetPayload<{ select: typeof existingSelect }>;

/** Boşsa Excel'den doldurulan bilgiler */
const FILL_FIELDS = ["address1", "address2", "district", "city", "taxOffice", "taxNumber", "tcNo"] as const;
type FillField = (typeof FILL_FIELDS)[number];

const FILL_LABELS: Record<FillField, string> = {
  address1: "Adres 1",
  address2: "Adres 2",
  district: "İlçe",
  city: "Şehir",
  taxOffice: "Vergi Dairesi",
  taxNumber: "Vergi No",
  tcNo: "TC Kimlik No",
};

const noNumberKey = (title: string | null, city: string | null) =>
  `${coreTokens(title).join(" ") || normalizeSearch(title ?? "")}|${normalizeSearch(city ?? "")}`;

const existingAsRow = (firm: ExistingFirm): CustomerRow => ({
  row: 0, name: null, title: firm.name, address1: firm.address1, address2: firm.address2,
  district: firm.district, city: firm.city, taxOffice: firm.taxOffice,
  taxNumber: firm.taxNumber, tcNo: firm.tcNo, code: null,
});

type CreateAction = {
  group: DedupeGroup;
  units: string[];
  /** Aynı vergi no / TC'de kayıtlı, ünvanı benzemeyen firmalar */
  sameNumberFirms: string[];
};

type UpdateAction = {
  target: ExistingFirm;
  groups: DedupeGroup[];
  addUnits: string[];
  fill: Partial<Record<FillField, string>>;
  reactivate: boolean;
  /** Eşleşmenin gerekçesi */
  reason: string;
  /** Birden fazla benzer firma vardı: ilki seçildi */
  ambiguous: boolean;
};

/** Kaydedilecek cari kodu: mevcut firmaya (customerId) ya da yeni firmaya (groupKey) */
type CodeLink = { customerId: number | null; groupKey: string | null; unit: string; unitKey: string; code: string };

export type CustomerImportPlan = {
  creates: CreateAction[];
  updates: UpdateAction[];
  unchanged: { target: ExistingFirm; groups: DedupeGroup[] }[];
  /** Excel'de geçen birimler: satır sayısı ve veritabanında daha önce görülüp görülmediği */
  units: { name: string; rowCount: number; isNew: boolean }[];
  userMerges: {
    userFirmId: number;
    userFirmName: string;
    createdBy: string | null;
    intoName: string;
    intoIsNew: boolean;
  }[];
  /** Excel içinde birbirine birleşen satır sayısı (aynı firmanın farklı birim satırları) */
  inFileMergedRows: number;
  /** Kaydedilecek cari kodları */
  codeLinks: CodeLink[];
  /** Cari koduyla bulunan firma sayısı */
  codeMatched: number;
};

export async function planCustomerImport(
  db: Db,
  rows: CustomerRow[],
): Promise<CustomerImportPlan> {
  const existing = await db.customer.findMany({
    where: { source: "CARI", mergedIntoId: null },
    select: existingSelect,
  });
  // Kayıtlı cari kodları: grup şirketi + kod → firma
  const savedCodes = await db.customerCode.findMany({ select: { unitKey: true, code: true, customerId: true } });
  // Firma cari koduyla tanınır: kayıtlı kodun grup şirketi dosyadaki "Firma Adı" yazımından bağımsız
  const knownCodes = await knownCodeUnits(db);
  const byCode = new Map(savedCodes.map((c) => [`${c.unitKey}|${c.code}`, c.customerId]));
  const existingById = new Map(existing.map((f) => [f.id, f]));

  // Birim adları: aynı birim farklı yazılmışsa ("Osgb" / "OSGB") veritabanındaki yazım kullanılır
  const knownUnits = new Map<string, string>();
  for (const firm of existing) {
    for (const unit of firm.units) {
      const key = normalizeSearch(unit);
      if (key && !knownUnits.has(key)) knownUnits.set(key, unit);
    }
  }
  const unitStats = new Map<string, { name: string; rowCount: number; isNew: boolean }>();
  const canonicalUnit = (raw: string | null): string | null => {
    const name = raw?.trim();
    const key = name ? normalizeSearch(name) : "";
    if (!name || !key) return null;
    const known = knownUnits.get(key);
    const stat = unitStats.get(key) ?? { name: known ?? name, rowCount: 0, isNew: !known };
    stat.rowCount++;
    unitStats.set(key, stat);
    return stat.name;
  };
  const unitOfRow = new Map<CustomerRow, string | null>();
  for (const row of rows) unitOfRow.set(row, canonicalUnit(row.name));
  const groupUnits = (group: DedupeGroup) =>
    [...new Set([group.kept, ...group.merged].map((r) => unitOfRow.get(r)).filter((u): u is string => !!u))].sort(
      (a, b) => a.localeCompare(b, "tr"),
    );

  // Mevcut firmaların dizinleri
  const byKey = new Map<string, ExistingFirm>();
  const byNumber = new Map<string, ExistingFirm[]>();
  const byNameCity = new Map<string, ExistingFirm[]>();
  const push = <T>(map: Map<string, T[]>, key: string, value: T) =>
    map.set(key, [...(map.get(key) ?? []), value]);
  for (const firm of existing) {
    if (firm.importKey) byKey.set(firm.importKey, firm);
    const id = idNumber(existingAsRow(firm));
    if (id) push(byNumber, id, firm);
    else push(byNameCity, noNumberKey(firm.name, firm.city), firm);
  }

  const groups = dedupeCustomers(rows);
  const creates: CreateAction[] = [];
  const updatesById = new Map<number, UpdateAction>();
  const codeLinks: CodeLink[] = [];
  let codeMatched = 0;
  /** Grubun satırlarındaki cari kodları (grup şirketiyle) */
  const codesOf = (group: DedupeGroup) => {
    const seen = new Set<string>();
    const out: { unit: string; unitKey: string; code: string }[] = [];
    for (const r of [group.kept, ...group.merged]) {
      if (!r.code) continue;
      const found = unitOfCode(knownCodes, r.code);
      const unit = (found ? found.unit : null) ?? unitOfRow.get(r) ?? r.name ?? "";
      const unitKey = found ? found.unitKey : unitKeyOf(unit);
      const key = `${unitKey}|${codeKeyOf(r.code)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ unit, unitKey, code: r.code });
    }
    return out;
  };

  for (const group of groups) {
    const kept = group.kept;
    const tokens = coreTokens(kept.title);
    const id = idNumber(kept);

    const groupCodes = codesOf(group);
    let target: ExistingFirm | undefined;
    let reason = "Aynı firma (daha önce yüklenmiş)";
    let ambiguous = false;
    let sameNumberFirms: ExistingFirm[] = [];

    // 1) Cari Kart Kodu (grup şirketiyle): en güvenilir eşleşme
    const byCodeIds = [
      ...new Set(groupCodes.map((c) => byCode.get(`${c.unitKey}|${c.code}`)).filter((x): x is number => x !== undefined)),
    ].filter((cid) => existingById.has(cid));
    if (byCodeIds.length) {
      target = existingById.get(byCodeIds[0]);
      ambiguous = byCodeIds.length > 1;
      const c = groupCodes.find((g) => byCode.get(`${g.unitKey}|${g.code}`) === byCodeIds[0])!;
      reason = `Aynı cari kodu (${c.unit} ${c.code})`;
      codeMatched++;
    }
    if (!target) target = byKey.get(group.key);

    if (!target && id) {
      const list = byNumber.get(id) ?? [];
      const exact = list.filter((f) => coreTokens(f.name).join(" ") === tokens.join(" "));
      const close = exact.length ? exact : list.filter((f) => similar(tokens, coreTokens(f.name)));
      if (close.length) {
        target = close[0];
        ambiguous = close.length > 1;
        reason = `Aynı vergi no / TC, ${matchReason(existingAsRow(target), kept).toLocaleLowerCase("tr")}`;
      } else {
        sameNumberFirms = list;
      }
    } else if (!target) {
      const list = byNameCity.get(noNumberKey(kept.title, kept.city)) ?? [];
      if (list.length) {
        target = list[0];
        ambiguous = list.length > 1;
        reason = "Vergi no yok, ünvan ve şehir aynı";
      }
    }

    if (!target) {
      creates.push({ group, units: groupUnits(group), sameNumberFirms: sameNumberFirms.map((f) => f.name) });
      for (const c of groupCodes) codeLinks.push({ customerId: null, groupKey: group.key, ...c });
      continue;
    }
    // Kodu bu firmaya yaz (yeni kod ya da başka firmadaysa düzeltilir)
    for (const c of groupCodes) {
      if (byCode.get(`${c.unitKey}|${c.code}`) !== target.id) codeLinks.push({ customerId: target.id, groupKey: null, ...c });
    }

    const action =
      updatesById.get(target.id) ??
      ({ target, groups: [], addUnits: [], fill: {}, reactivate: !target.isActive, reason, ambiguous } as UpdateAction);
    action.groups.push(group);
    action.ambiguous ||= ambiguous;
    const have = new Set(target.units.map(normalizeSearch));
    for (const unit of groupUnits(group)) {
      if (!have.has(normalizeSearch(unit)) && !action.addUnits.includes(unit)) action.addUnits.push(unit);
    }
    for (const field of FILL_FIELDS) {
      const value = kept[field];
      if (!target[field] && value && !action.fill[field]) action.fill[field] = value;
    }
    updatesById.set(target.id, action);
  }

  const updates: UpdateAction[] = [];
  const unchanged: CustomerImportPlan["unchanged"] = [];
  for (const action of updatesById.values()) {
    if (action.addUnits.length || Object.keys(action.fill).length || action.reactivate) updates.push(action);
    else unchanged.push({ target: action.target, groups: action.groups });
  }

  return {
    creates,
    updates,
    unchanged,
    units: [...unitStats.values()].sort((a, b) => b.rowCount - a.rowCount),
    userMerges: await planUserMerges(db, existing, creates),
    inFileMergedRows: groups.reduce((n, g) => n + g.merged.length, 0),
    codeLinks,
    codeMatched,
  };
}

/**
 * Önizleme için: aktarımdan sonra hangi kullanıcı firmalarının cari kaydına
 * birleşeceği. mergeUserFirmsIntoCari ile aynı kural (vergi no ya da şirket ekleri
 * hariç ünvan; tek eşleşme).
 */
async function planUserMerges(
  db: Db,
  existing: ExistingFirm[],
  creates: CreateAction[],
): Promise<CustomerImportPlan["userMerges"]> {
  const userFirms = await db.customer.findMany({
    where: { source: "USER", mergedIntoId: null },
    select: {
      id: true,
      name: true,
      taxNumber: true,
      createdBy: { select: { firstName: true, lastName: true } },
    },
  });
  if (userFirms.length === 0) return [];

  type Cari = { name: string; isNew: boolean; key: string; tax: string };
  const cari: Cari[] = [
    ...existing.map((f) => ({ name: f.name, taxNumber: f.taxNumber, isNew: false })),
    ...creates.map((c) => ({ name: c.group.kept.title!, taxNumber: c.group.kept.taxNumber, isNew: true })),
  ].map((f) => ({ ...f, key: companyKey(f.name), tax: digits(f.taxNumber) }));

  const byName = new Map<string, Cari[]>();
  const byTax = new Map<string, Cari[]>();
  for (const firm of cari) {
    if (firm.key) byName.set(firm.key, [...(byName.get(firm.key) ?? []), firm]);
    if (firm.tax.length >= 10) byTax.set(firm.tax, [...(byTax.get(firm.tax) ?? []), firm]);
  }

  const result: CustomerImportPlan["userMerges"] = [];
  for (const firm of userFirms) {
    const tax = digits(firm.taxNumber);
    const candidates = (tax.length >= 10 ? byTax.get(tax) : undefined) ?? byName.get(companyKey(firm.name)) ?? [];
    if (candidates.length !== 1) continue;
    result.push({
      userFirmId: firm.id,
      userFirmName: firm.name,
      createdBy: firm.createdBy ? `${firm.createdBy.firstName} ${firm.createdBy.lastName}`.trim() : null,
      intoName: candidates[0].name,
      intoIsNew: candidates[0].isNew,
    });
  }
  return result;
}

/* =================================================================
 * Önizleme (sayfaya dönen özet)
 * ================================================================= */

/** Listelerde en fazla bu kadar satır döner; sayılar her zaman tamdır */
const LIST_LIMIT = 500;

/** 11 haneli numara TC olabilir: önizlemede gösterilmez */
const safeTaxNumber = (value: string | null) => (value && isTcLike(value) ? "TC (gizli)" : value);

const rowNumbers = (groups: DedupeGroup[]) =>
  groups.flatMap((g) => [g.kept, ...g.merged].map((r) => r.row)).sort((a, b) => a - b);

export function buildImportPreview(sheet: ParsedCustomerSheet, plan: CustomerImportPlan) {
  const newFirms = plan.creates.map((c) => ({
    rows: rowNumbers([c.group]),
    title: c.group.kept.title!,
    units: c.units,
    taxNumber: safeTaxNumber(c.group.kept.taxNumber),
    district: c.group.kept.district,
    city: c.group.kept.city,
    review: c.sameNumberFirms.length > 0 || c.group.needsReview,
    sameNumberFirms: c.sameNumberFirms,
  }));

  const updatedFirms = plan.updates.map((u) => ({
    firmId: u.target.id,
    name: u.target.name,
    excelTitle: u.groups[0].kept.title!,
    rows: rowNumbers(u.groups),
    currentUnits: u.target.units,
    addedUnits: u.addUnits,
    filledFields: (Object.keys(u.fill) as FillField[]).map((f) => FILL_LABELS[f]),
    reactivated: u.reactivate,
    reason: u.reason,
    review: u.ambiguous,
  }));

  const unchangedFirms = plan.unchanged.map((u) => ({
    firmId: u.target.id,
    name: u.target.name,
    units: u.target.units,
    rows: rowNumbers(u.groups),
  }));

  const review = [
    ...newFirms
      .filter((f) => f.review)
      .map((f) => ({
        rows: f.rows,
        title: f.title,
        note: f.sameNumberFirms.length
          ? `Aynı vergi no / TC'de kayıtlı farklı ünvan: ${f.sameNumberFirms.slice(0, 3).join(", ")}. Yeni firma olarak eklenecek.`
          : "Dosyada aynı vergi no / TC ile farklı ünvanlar var. Ayrı firmalar olarak eklenecek.",
      })),
    ...updatedFirms
      .filter((f) => f.review)
      .map((f) => ({
        rows: f.rows,
        title: f.excelTitle,
        note: `Birden fazla benzer firma kayıtlı; "${f.name}" firmasına eklenecek.`,
      })),
  ];

  const limit = <T>(list: T[]) => list.slice(0, LIST_LIMIT);
  return {
    sheetName: sheet.sheetName,
    counts: {
      excelRows: sheet.rows.length + sheet.noTitleRows.length + sheet.noCodeRows.length,
      newFirms: newFirms.length,
      updatedFirms: updatedFirms.length,
      addedUnits: updatedFirms.filter((f) => f.addedUnits.length).length,
      unchanged: unchangedFirms.length,
      review: review.length,
      userMerges: plan.userMerges.length,
      inFileMergedRows: plan.inFileMergedRows,
      skippedNoTitle: sheet.noTitleRows.length,
      emptyRows: sheet.emptyRows,
      codeMatched: plan.codeMatched,
      newCodes: plan.codeLinks.length,
      noCode: sheet.noCodeRows.length,
    },
    units: plan.units,
    newFirms: limit(newFirms),
    updatedFirms: limit(updatedFirms),
    unchangedFirms: limit(unchangedFirms),
    review: limit(review),
    userMerges: limit(plan.userMerges),
    skippedRows: limit(sheet.noTitleRows),
    noCodeRows: limit(sheet.noCodeRows),
    listLimit: LIST_LIMIT,
  };
}

export type CustomerImportPreview = ReturnType<typeof buildImportPreview>;

/* =================================================================
 * Yazma
 * ================================================================= */

const BATCH_SIZE = 500;

/** Aynı anda tek aktarım (iki kişi birlikte yüklerse ikincisi bekler) */
const IMPORT_LOCK_ID = 7240011;

export type CustomerImportResult = {
  created: number;
  updated: number;
  addedUnits: number;
  reactivated: number;
  unchanged: number;
  mergedUserFirms: number;
};

const searchTextOf = (name: string, f: { taxNumber: string | null; district: string | null; city: string | null }) =>
  buildCustomerSearchText([name, isTcLike(f.taxNumber) ? null : f.taxNumber, f.district, f.city]);

/**
 * Planı veritabanına yazar. Plan işlemin içinde yeniden hesaplanır: önizlemeden
 * sonra veritabanı değiştiyse güncel hâline göre yazılır. Hepsi ya yazılır ya hiçbiri.
 */
export async function applyCustomerImport(
  prisma: PrismaClient,
  sheet: ParsedCustomerSheet,
  meta: { fileName: string; userId: number | null },
): Promise<{ plan: CustomerImportPlan; result: CustomerImportResult; importId: number }> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(${IMPORT_LOCK_ID}::bigint)::text AS locked`;
      const plan = await planCustomerImport(tx, sheet.rows);

      const createdFirms: { id: number; name: string; units: string[]; importKey: string | null }[] = [];
      for (let i = 0; i < plan.creates.length; i += BATCH_SIZE) {
        const batch = await tx.customer.createManyAndReturn({
          select: { id: true, name: true, units: true, importKey: true },
          data: plan.creates.slice(i, i + BATCH_SIZE).map(({ group, units }) => {
            const r = group.kept;
            return {
              importKey: group.key,
              source: "CARI" as const,
              name: r.title!,
              title: null,
              units,
              address1: r.address1,
              address2: r.address2,
              district: r.district,
              city: r.city,
              taxOffice: r.taxOffice,
              taxNumber: r.taxNumber,
              tcNo: r.tcNo,
              searchText: searchTextOf(r.title!, r),
              isActive: true,
            };
          }),
          skipDuplicates: true,
        });
        createdFirms.push(...batch);
      }

      for (const u of plan.updates) {
        const merged = { ...u.target, ...u.fill };
        await tx.customer.update({
          where: { id: u.target.id },
          data: {
            ...u.fill,
            units: [...u.target.units, ...u.addUnits],
            searchText: searchTextOf(u.target.name, merged),
            isActive: true,
          },
        });
      }

      // Cari kodları: yeni kod eklenir, başka firmada duran kod bu firmaya geçer
      const createdByKey = new Map(createdFirms.map((f) => [f.importKey, f.id]));
      // skipDuplicates ile atlanan (aynı anahtarlı) yeni firmalar: anahtarıyla bulunur
      const missingKeys = plan.codeLinks
        .filter((l) => l.groupKey && !createdByKey.has(l.groupKey))
        .map((l) => l.groupKey!);
      if (missingKeys.length) {
        const found = await tx.customer.findMany({ where: { importKey: { in: missingKeys } }, select: { id: true, importKey: true } });
        for (const f of found) createdByKey.set(f.importKey, f.id);
      }
      for (const link of plan.codeLinks) {
        const customerId = link.customerId ?? createdByKey.get(link.groupKey);
        if (!customerId) continue;
        await tx.customerCode.upsert({
          where: { unitKey_code: { unitKey: link.unitKey, code: link.code } },
          create: { customerId, unit: link.unit, unitKey: link.unitKey, code: link.code },
          update: { customerId, unit: link.unit },
        });
      }

      const mergedUserFirms = await mergeUserFirmsIntoCari(tx);

      const result: CustomerImportResult = {
        created: createdFirms.length,
        updated: plan.updates.length,
        addedUnits: plan.updates.filter((u) => u.addUnits.length).length,
        reactivated: plan.updates.filter((u) => u.reactivate).length,
        unchanged: plan.unchanged.length,
        mergedUserFirms,
      };

      // Geçmiş: Excel saklanmaz, sadece ne değiştiği (TC içermez)
      const history = await tx.customerImport.create({
        data: {
          fileName: meta.fileName.slice(0, 255),
          sheetName: sheet.sheetName,
          excelRows: sheet.rows.length + sheet.noTitleRows.length + sheet.noCodeRows.length,
          ...result,
          // Yükleme anındaki önizlemenin aynısı: geçmişte aynı ekran gösterilir
          details: {
            version: 2,
            preview: buildImportPreview(sheet, plan),
            createdFirms,
          } as unknown as Prisma.InputJsonObject,
          createdById: meta.userId,
        },
        select: { id: true },
      });

      return {
        plan,
        result,
        importId: history.id,
      };
    },
    { maxWait: 30_000, timeout: 10 * 60_000 },
  );
}

/* =================================================================
 * Geçmiş
 * ================================================================= */

const userName = (user: { firstName: string; lastName: string } | null) =>
  user ? `${user.firstName} ${user.lastName}`.trim() : null;

/** Son yüklemeler, en yeni önce */
export async function listCustomerImports(db: Db, limit = 50) {
  const rows = await db.customerImport.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      fileName: true,
      excelRows: true,
      created: true,
      updated: true,
      addedUnits: true,
      reactivated: true,
      unchanged: true,
      mergedUserFirms: true,
      createdAt: true,
      createdBy: { select: { firstName: true, lastName: true } },
    },
  });
  return rows.map(({ createdBy, ...row }) => ({ ...row, createdBy: userName(createdBy) }));
}

/** Tek yüklemenin ayrıntısı: eklenen ve güncellenen firmalar */
export async function getCustomerImport(db: Db, id: number) {
  const row = await db.customerImport.findUnique({
    where: { id },
    include: { createdBy: { select: { firstName: true, lastName: true } } },
  });
  if (!row) return null;
  const { createdBy, createdById: _createdById, ...rest } = row;
  return { ...rest, createdBy: userName(createdBy) };
}
