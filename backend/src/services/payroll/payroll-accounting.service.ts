/**
 * Bordro muhasebe fişi (maaş tahakkuk fişi): bir ayın bordrolarından
 * muhasebeye girilecek yevmiye kaydı.
 *
 * Hesap kodları ayardan gelir; girilmeyen kalem için Tek Düzen Hesap Planı'na
 * göre varsayılan kod kullanılır. Firma kendi alt hesaplarını (ör. 335.01.001)
 * "Hesap kodları"ndan değiştirir; muhasebe programına özel biçim yoktur, fiş
 * Excel olarak indirilir.
 *
 * Kayıt (firma başına; tutarlar o firmanın bordrolarının toplamı):
 *   Borç  770 Ücret gideri            = brüt kazanç + vergisiz ek ödemeler
 *   Borç  770 SGK işveren payı gideri = SGK/SGDP işveren payı
 *   Borç  770 İşsizlik işveren gideri = işsizlik işveren payı
 *   Alacak 361 Ödenecek SGK primi      = SGK işçi + işveren − Hazine indirimi
 *   Alacak 361 Ödenecek işsizlik primi = işsizlik işçi + işveren
 *   Alacak 602 Hazine indirimi          = 5510 indirimi
 *   Alacak 360 Gelir vergisi / Damga vergisi
 *   Alacak 369 BES kesintisi
 *   Alacak 336 İcra / nafaka kesintileri
 *   Alacak 196 Avans ve diğer kesintiler
 *   Alacak 335 Personele borçlar        = ödenecek net
 * Net ücret yuvarlanmamış vergilerden bulunduğu için oluşan kuruş farkı ayrı
 * satırda yazar; fiş her zaman dengelidir (borç = alacak).
 *
 * Masraf merkezi: gider satırları (770 ücret, SGK ve işsizlik işveren payı)
 * kişinin o ayki puantajındaki masraf merkezine göre ayrı satır olur; borç
 * (alacak) satırları firma toplamı olarak tek kalır. Masraf merkezi girilmemiş
 * kişiler "masraf merkezi yok" satırında toplanır.
 *
 * Kıdem-İhbar Fişleri aynı ayın ayrı fişine girer (firma başına). Ay: fişteki
 * muhasebeleştirme tarihi, boşsa çıkış tarihi.
 *   Borç  770 Kıdem tazminatı gideri   = kıdem brüt
 *   Borç  770 İhbar tazminatı gideri   = ihbar brüt
 *   Alacak 360 Gelir vergisi            = ihbarın gelir vergisi (kıdem tavana kadar istisna)
 *   Alacak 360 Damga vergisi            = kıdem + ihbar damga vergisi
 *   Alacak 335 Personele borçlar (kıdem-ihbar) = kıdem net + ihbar net
 * Kıdem karşılığı ayıran firma, gider hesabını "Hesap kodları"ndan 372 / 472 yapar.
 */

import { prisma } from "../../config/env.js";
import { AppError } from "../../errors/app-error.js";
import { HTTP_STATUS } from "../../utils/http-status.js";
import { money, toFixed2, ZERO, type Money } from "./money.js";
import { sicilNo } from "./payroll.service.js";

const MONTHS = ["OCAK", "ŞUBAT", "MART", "NİSAN", "MAYIS", "HAZİRAN", "TEMMUZ", "AĞUSTOS", "EYLÜL", "EKİM", "KASIM", "ARALIK"];

function badRequest(message: string, code: string): never {
  throw new AppError(message, { statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY, code });
}

export const ACCOUNT_KEYS = [
  "GROSS_EXPENSE",
  "EMPLOYER_SGK_EXPENSE",
  "EMPLOYER_UNEMPLOYMENT_EXPENSE",
  "SGK_PAYABLE",
  "UNEMPLOYMENT_PAYABLE",
  "TREASURY_DISCOUNT",
  "INCENTIVE_DISCOUNT",
  "INCOME_TAX_PAYABLE",
  "STAMP_TAX_PAYABLE",
  "BES_PAYABLE",
  "GARNISHMENT_PAYABLE",
  "OTHER_DEDUCTIONS",
  "NET_PAYABLE",
  "ROUNDING",
  "SEVERANCE_EXPENSE",
  "NOTICE_EXPENSE",
  "SEVERANCE_PAYABLE",
] as const;

export type AccountKey = (typeof ACCOUNT_KEYS)[number];

/** Tek Düzen Hesap Planı'na göre varsayılanlar */
const DEFAULTS: Record<AccountKey, { code: string; name: string; label: string }> = {
  GROSS_EXPENSE: { code: "770.01", name: "Personel Ücret Giderleri", label: "Brüt ücret ve vergisiz ek ödemeler (gider)" },
  EMPLOYER_SGK_EXPENSE: { code: "770.02", name: "SGK İşveren Payı Giderleri", label: "SGK / SGDP işveren payı (gider)" },
  EMPLOYER_UNEMPLOYMENT_EXPENSE: { code: "770.03", name: "İşsizlik Sigortası İşveren Payı", label: "İşsizlik işveren payı (gider)" },
  SGK_PAYABLE: { code: "361.01", name: "Ödenecek SGK Primleri", label: "SGK işçi + işveren payı − Hazine indirimi" },
  UNEMPLOYMENT_PAYABLE: { code: "361.02", name: "Ödenecek İşsizlik Sigortası Primleri", label: "İşsizlik işçi + işveren payı" },
  TREASURY_DISCOUNT: { code: "602.01", name: "SGK Hazine Prim İndirimi", label: "5510 Hazine indirimi" },
  INCENTIVE_DISCOUNT: { code: "602.02", name: "SGK Teşvik İndirimleri", label: "SGK teşviki (06111, 14857)" },
  INCOME_TAX_PAYABLE: { code: "360.01", name: "Ödenecek Gelir Vergisi Stopajı", label: "Gelir vergisi" },
  STAMP_TAX_PAYABLE: { code: "360.02", name: "Ödenecek Damga Vergisi", label: "Damga vergisi" },
  BES_PAYABLE: { code: "369.01", name: "Ödenecek BES Kesintileri", label: "BES kesintisi" },
  GARNISHMENT_PAYABLE: { code: "336.01", name: "İcra ve Nafaka Kesintileri", label: "İcra / nafaka kesintisi" },
  OTHER_DEDUCTIONS: { code: "196.01", name: "Personel Avansları", label: "Avans ve diğer netten kesintiler" },
  NET_PAYABLE: { code: "335.01", name: "Personele Borçlar", label: "Ödenecek net maaş" },
  ROUNDING: { code: "770.99", name: "Kuruş Yuvarlama Farkı", label: "Kuruş farkı (varsa)" },
  SEVERANCE_EXPENSE: { code: "770.04", name: "Kıdem Tazminatı Giderleri", label: "Kıdem tazminatı brüt (gider; karşılık ayrılıyorsa 372)" },
  NOTICE_EXPENSE: { code: "770.05", name: "İhbar Tazminatı Giderleri", label: "İhbar tazminatı brüt (gider)" },
  SEVERANCE_PAYABLE: { code: "335.02", name: "Personele Borçlar (Kıdem-İhbar)", label: "Ödenecek net kıdem ve ihbar tazminatı" },
};

/** Ayarlı hesap kodları (girilmeyen kalem varsayılandan) */
export async function getAccountingAccounts() {
  const rows = await prisma.payrollAccountingAccount.findMany();
  const own = new Map(rows.map((row) => [row.key, row]));
  return {
    accounts: ACCOUNT_KEYS.map((key) => ({
      key,
      label: DEFAULTS[key].label,
      code: own.get(key)?.code ?? DEFAULTS[key].code,
      name: own.get(key)?.name ?? DEFAULTS[key].name,
      defaultCode: DEFAULTS[key].code,
      defaultName: DEFAULTS[key].name,
      isDefault: !own.has(key),
    })),
  };
}

export async function saveAccountingAccounts(
  accounts: Array<{ key: AccountKey; code: string; name: string }>,
  actorId: number,
) {
  await prisma.$transaction(
    accounts.map((item) => {
      const d = DEFAULTS[item.key];
      // Varsayılanla aynıysa ayarı sil (varsayılan değişirse o geçerli olsun)
      if (item.code === d.code && item.name === d.name) return prisma.payrollAccountingAccount.deleteMany({ where: { key: item.key } });
      return prisma.payrollAccountingAccount.upsert({
        where: { key: item.key },
        create: { key: item.key, code: item.code, name: item.name, updatedById: actorId },
        update: { code: item.code, name: item.name, updatedById: actorId },
      });
    }),
  );
  return getAccountingAccounts();
}

const m = (value: { toFixed(digits: number): string } | null | undefined) => (value ? money(value.toFixed(2)) : ZERO);

async function periodSlips(periodId: number) {
  const [slips, sheets] = await Promise.all([
    prisma.payrollSlip.findMany({
      where: { periodId },
      include: {
        user: { select: { firstName: true, lastName: true, profile: { select: { company: { select: { id: true, name: true } } } } } },
      },
      orderBy: { userId: "asc" },
    }),
    prisma.payrollTimesheet.findMany({ where: { periodId }, select: { userId: true, costCenter: true } }),
  ]);
  // Masraf merkezi: kişinin o ayki puantajından
  const centerOf = new Map(sheets.map((sheet) => [sheet.userId, sheet.costCenter?.trim() || null]));
  return slips.map((slip) => ({ ...slip, costCenter: centerOf.get(slip.userId) ?? null }));
}

type SlipRow = Awaited<ReturnType<typeof periodSlips>>[number];

type Sums = Record<
  | "gross"
  | "netEarnings"
  | "employeeSgk"
  | "employeeUnemployment"
  | "employerSgk"
  | "employerUnemployment"
  | "treasury"
  | "incentive"
  | "incomeTax"
  | "stampTax"
  | "bes"
  | "garnishment"
  | "otherDeductions"
  | "payable",
  Money
>;

function sumsOf(slips: SlipRow[]): Sums {
  const zero: Sums = {
    gross: ZERO,
    netEarnings: ZERO,
    employeeSgk: ZERO,
    employeeUnemployment: ZERO,
    employerSgk: ZERO,
    employerUnemployment: ZERO,
    treasury: ZERO,
    incentive: ZERO,
    incomeTax: ZERO,
    stampTax: ZERO,
    bes: ZERO,
    garnishment: ZERO,
    otherDeductions: ZERO,
    payable: ZERO,
  };
  return slips.reduce((t, s) => {
    const garnishment = m(s.garnishmentDeduction);
    return {
      gross: t.gross + m(s.grossEarnings),
      netEarnings: t.netEarnings + m(s.netEarnings),
      employeeSgk: t.employeeSgk + m(s.employeeSgk),
      employeeUnemployment: t.employeeUnemployment + m(s.employeeUnemployment),
      employerSgk: t.employerSgk + m(s.employerSgk),
      employerUnemployment: t.employerUnemployment + m(s.employerUnemployment),
      treasury: t.treasury + m(s.treasuryDiscount),
      incentive: t.incentive + m(s.incentiveDiscount),
      incomeTax: t.incomeTax + m(s.incomeTaxPayable),
      stampTax: t.stampTax + m(s.stampTaxPayable),
      bes: t.bes + m(s.besDeduction),
      garnishment: t.garnishment + garnishment,
      otherDeductions: t.otherDeductions + m(s.netDeductions) - garnishment,
      payable: t.payable + m(s.payable),
    };
  }, zero);
}

type Line = {
  key: AccountKey;
  code: string;
  name: string;
  /** Gider satırlarında masraf merkezi (puantajdan); diğer satırlarda null */
  costCenter: string | null;
  description: string;
  debit: string;
  credit: string;
};

type RawLine = { key: AccountKey; side: "D" | "C"; amount: Money; what: string; costCenter?: string | null };

/** Masraf merkezi girilmemiş kişilerin gider satırı */
const NO_CENTER = "Masraf merkezi yok";

function linesOf(slips: SlipRow[], accounts: Map<AccountKey, { code: string; name: string }>, text: string): Line[] {
  const sums = sumsOf(slips);
  // Gider satırları masraf merkezine göre; hiç masraf merkezi girilmemişse eskisi gibi tek satır
  const centers = new Map<string | null, SlipRow[]>();
  for (const slip of slips) centers.set(slip.costCenter, [...(centers.get(slip.costCenter) ?? []), slip]);
  const split = [...centers.keys()].some((center) => center !== null);
  const groups = split
    ? [...centers.entries()].sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : a.localeCompare(b, "tr")))
    : [[null, slips] as const];
  const expense = (
    key: AccountKey,
    what: string,
    pick: (s: Sums) => Money,
  ): RawLine[] =>
    groups.map(([center, rows]) => ({
      key,
      side: "D" as const,
      amount: pick(sumsOf([...rows])),
      what: split ? `${what} · ${center ?? NO_CENTER}` : what,
      costCenter: split ? (center ?? NO_CENTER) : null,
    }));
  const raw: RawLine[] = [
    ...expense("GROSS_EXPENSE", "brüt ücretler", (s) => s.gross + s.netEarnings),
    ...expense("EMPLOYER_SGK_EXPENSE", "SGK işveren payı", (s) => s.employerSgk),
    ...expense("EMPLOYER_UNEMPLOYMENT_EXPENSE", "işsizlik işveren payı", (s) => s.employerUnemployment),
    {
      key: "SGK_PAYABLE",
      side: "C",
      amount: sums.employeeSgk + sums.employerSgk - sums.treasury - sums.incentive,
      what: "SGK primleri",
    },
    { key: "UNEMPLOYMENT_PAYABLE", side: "C", amount: sums.employeeUnemployment + sums.employerUnemployment, what: "işsizlik primleri" },
    { key: "TREASURY_DISCOUNT", side: "C", amount: sums.treasury, what: "Hazine prim indirimi" },
    { key: "INCENTIVE_DISCOUNT", side: "C", amount: sums.incentive, what: "SGK teşvik indirimi" },
    { key: "INCOME_TAX_PAYABLE", side: "C", amount: sums.incomeTax, what: "gelir vergisi" },
    { key: "STAMP_TAX_PAYABLE", side: "C", amount: sums.stampTax, what: "damga vergisi" },
    { key: "BES_PAYABLE", side: "C", amount: sums.bes, what: "BES kesintisi" },
    { key: "GARNISHMENT_PAYABLE", side: "C", amount: sums.garnishment, what: "icra / nafaka kesintisi" },
    { key: "OTHER_DEDUCTIONS", side: "C", amount: sums.otherDeductions, what: "avans ve diğer kesintiler" },
    { key: "NET_PAYABLE", side: "C", amount: sums.payable, what: "ödenecek net ücretler" },
  ];
  return balanced(raw, accounts, text);
}

function costCenterSummary(slips: SlipRow[]) {
  const groups = new Map<string, SlipRow[]>();
  for (const slip of slips) {
    const key = slip.costCenter ?? NO_CENTER;
    groups.set(key, [...(groups.get(key) ?? []), slip]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === NO_CENTER ? 1 : b === NO_CENTER ? -1 : a.localeCompare(b, "tr")))
    .map(([center, rows]) => {
      const s = sumsOf(rows);
      return {
        costCenter: center,
        personCount: rows.length,
        gross: toFixed2(s.gross + s.netEarnings),
        employerSgk: toFixed2(s.employerSgk),
        employerUnemployment: toFixed2(s.employerUnemployment),
        treasury: toFixed2(s.treasury),
        employerCost: toFixed2(s.gross + s.netEarnings + s.employerSgk + s.employerUnemployment - s.treasury - s.incentive),
      };
    });
}

/** Kuruş farkını yuvarlama satırına yazar, sıfır satırları atar */
function balanced(raw: RawLine[], accounts: Map<AccountKey, { code: string; name: string }>, text: string): Line[] {
  const debit = raw.filter((r) => r.side === "D").reduce((t, r) => t + r.amount, ZERO);
  const credit = raw.filter((r) => r.side === "C").reduce((t, r) => t + r.amount, ZERO);
  const diff = debit - credit;
  if (diff !== ZERO) {
    // Borç fazlaysa alacağa, alacak fazlaysa borca yazılır
    raw.push({ key: "ROUNDING", side: diff > ZERO ? "C" : "D", amount: diff > ZERO ? diff : -diff, what: "kuruş yuvarlama farkı" });
  }
  return raw
    .filter((r) => r.amount !== ZERO)
    .map((r) => {
      const account = accounts.get(r.key)!;
      return {
        key: r.key,
        code: account.code,
        name: account.name,
        costCenter: r.costCenter ?? null,
        description: `${text} ${r.what}`,
        debit: r.side === "D" ? toFixed2(r.amount) : "0.00",
        credit: r.side === "C" ? toFixed2(r.amount) : "0.00",
      };
    });
}

/** Ayda muhasebeleşecek kıdem-ihbar fişleri: muhasebeleştirme tarihi, boşsa çıkış tarihi bu ayda */
async function monthSeverances(year: number, month: number) {
  const from = new Date(Date.UTC(year, month - 1, 1));
  const to = new Date(Date.UTC(year, month, 1));
  return prisma.payrollSeverancePayment.findMany({
    where: {
      OR: [
        { accountingDate: { gte: from, lt: to } },
        { accountingDate: null, endDate: { gte: from, lt: to } },
      ],
    },
    include: {
      user: { select: { firstName: true, lastName: true, profile: { select: { company: { select: { id: true, name: true } } } } } },
    },
    orderBy: { userId: "asc" },
  });
}
type SeveranceRow = Awaited<ReturnType<typeof monthSeverances>>[number];

function severanceLines(rows: SeveranceRow[], accounts: Map<AccountKey, { code: string; name: string }>, text: string): Line[] {
  const sum = (pick: (row: SeveranceRow) => Money) => rows.reduce((t, row) => t + pick(row), ZERO);
  const raw: RawLine[] = [
    { key: "SEVERANCE_EXPENSE", side: "D", amount: sum((r) => m(r.severanceGross)), what: "kıdem tazminatı" },
    { key: "NOTICE_EXPENSE", side: "D", amount: sum((r) => m(r.noticeGross)), what: "ihbar tazminatı" },
    { key: "INCOME_TAX_PAYABLE", side: "C", amount: sum((r) => m(r.noticeIncomeTax)), what: "ihbar tazminatı gelir vergisi" },
    { key: "STAMP_TAX_PAYABLE", side: "C", amount: sum((r) => m(r.severanceStampTax) + m(r.noticeStampTax)), what: "kıdem-ihbar damga vergisi" },
    { key: "SEVERANCE_PAYABLE", side: "C", amount: sum((r) => m(r.severanceNet) + m(r.noticeNet)), what: "ödenecek kıdem-ihbar tazminatı" },
  ];
  return balanced(raw, accounts, text);
}

function companyGroups<T extends { user: { profile: { company: { id: number; name: string } | null } | null } }>(rows: T[]) {
  const groups = new Map<string, { company: string | null; rows: T[] }>();
  for (const row of rows) {
    const company = row.user.profile?.company ?? null;
    const key = company ? String(company.id) : "none";
    const group = groups.get(key) ?? { company: company?.name ?? null, rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) =>
    a.company === null ? 1 : b.company === null ? -1 : a.company.localeCompare(b.company, "tr"),
  );
}

/**
 * Ayın muhasebe fişi, firma başına. markExported=true ise bordrolar
 * "muhasebeleşti" olarak işaretlenir (Personel Puantaj Listesi "M").
 */
export async function buildAccountingVoucher(year: number, month: number, markExported = false) {
  const period = await prisma.payrollPeriod.findUnique({ where: { year_month: { year, month } } });
  const slips = period ? await periodSlips(period.id) : [];
  const severances = await monthSeverances(year, month);
  if (slips.length === 0 && severances.length === 0) {
    badRequest("Bu ay için hesaplanmış bordro ya da kıdem-ihbar fişi yok.", "PAYROLL_NO_SLIPS");
  }

  const { accounts } = await getAccountingAccounts();
  const accountOf = new Map(accounts.map((a) => [a.key, { code: a.code, name: a.name }]));
  const text = `${MONTHS[month - 1]} ${year}`;
  const lastDay = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  const totals = (lines: Line[]) => ({
    totalDebit: toFixed2(lines.reduce((t, l) => t + money(l.debit), ZERO)),
    totalCredit: toFixed2(lines.reduce((t, l) => t + money(l.credit), ZERO)),
  });

  const payrollVouchers = companyGroups(slips).map((group) => {
    const lines = linesOf(group.rows, accountOf, text);
    return {
      kind: "PAYROLL" as const,
      company: group.company,
      /** Fiş tarihi: ayın son günü (tahakkuk) */
      date: lastDay,
      description: `${text} MAAŞ TAHAKKUKU`,
      personCount: group.rows.length,
      lines,
      ...totals(lines),
      /** Masraf merkezi özeti: kişi sayısı ve işveren maliyeti (brüt + işveren payları − hazine indirimi) */
      costCenters: costCenterSummary(group.rows),
      people: group.rows.map((s) => ({
        sicilNo: sicilNo(s.userId),
        name: `${s.user.firstName} ${s.user.lastName}`,
        costCenter: s.costCenter,
        gross: toFixed2(m(s.grossEarnings) + m(s.netEarnings)),
        employeeSgk: toFixed2(m(s.employeeSgk)),
        employeeUnemployment: toFixed2(m(s.employeeUnemployment)),
        incomeTax: toFixed2(m(s.incomeTaxPayable)),
        stampTax: toFixed2(m(s.stampTaxPayable)),
        bes: toFixed2(m(s.besDeduction)),
        garnishment: toFixed2(m(s.garnishmentDeduction)),
        otherDeductions: toFixed2(m(s.netDeductions) - m(s.garnishmentDeduction)),
        payable: toFixed2(m(s.payable)),
        employerSgk: toFixed2(m(s.employerSgk)),
        employerUnemployment: toFixed2(m(s.employerUnemployment)),
        treasury: toFixed2(m(s.treasuryDiscount)),
        incentive: toFixed2(m(s.incentiveDiscount)),
      })),
    };
  });

  // Kıdem-İhbar: aynı ayın ayrı fişi (firma başına)
  const severanceVouchers = companyGroups(severances).map((group) => {
    const lines = severanceLines(group.rows, accountOf, text);
    return {
      kind: "SEVERANCE" as const,
      company: group.company,
      date: lastDay,
      description: `${text} KIDEM-İHBAR TAZMİNATI`,
      personCount: group.rows.length,
      lines,
      ...totals(lines),
      costCenters: [] as ReturnType<typeof costCenterSummary>,
      people: group.rows.map((r) => ({
        sicilNo: sicilNo(r.userId),
        name: `${r.user.firstName} ${r.user.lastName}`,
        costCenter: null as string | null,
        gross: toFixed2(m(r.severanceGross) + m(r.noticeGross)),
        employeeSgk: "0.00",
        employeeUnemployment: "0.00",
        incomeTax: toFixed2(m(r.noticeIncomeTax)),
        stampTax: toFixed2(m(r.severanceStampTax) + m(r.noticeStampTax)),
        bes: "0.00",
        garnishment: "0.00",
        otherDeductions: "0.00",
        payable: toFixed2(m(r.severanceNet) + m(r.noticeNet)),
        employerSgk: "0.00",
        employerUnemployment: "0.00",
        treasury: "0.00",
        incentive: "0.00",
      })),
    };
  });

  const exportedBefore = slips.filter((s) => s.accountingExportedAt).length;
  if (markExported && period) {
    await prisma.payrollSlip.updateMany({ where: { periodId: period.id }, data: { accountingExportedAt: new Date() } });
  }
  return {
    year,
    month,
    status: period?.status ?? "OPEN",
    exportedBefore,
    slipCount: slips.length,
    severanceCount: severances.length,
    vouchers: [...payrollVouchers, ...severanceVouchers],
  };
}
