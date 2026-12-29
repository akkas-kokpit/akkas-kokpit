/**
 * Kıdem, İhbar Tazminatı Fişleri (DİA PER1030) ve Kıdem-İhbar Hesapla (PER1031).
 *
 * - Hesap payroll-engine.ts'teki calculateSeverance ile yapılır (DİA örneğiyle
 *   kuruşu kuruşuna aynı): kıdem = kıdeme esas ücret × gün / 365
 *   (tavanla sınırlı), damga vergisi; ihbar = giydirilmiş ücret × ihbar günü / 30,
 *   gelir vergisi (kümülatif matraha göre dilim) ve damga vergisi.
 * - "Bilgileri Al": kıdem başlangıcı (Personel Kartı'ndaki kıdem tarihi, yoksa işe giriş),
 *   çıkış tarihi, ücret kartındaki brüt, o ay süren tekrarlayan kazançlar (diğer ödemeler),
 *   çıkış ayına kadarki kümülatif GV matrahı ve onaylı ücretsiz izin günleri. Hepsi formda
 *   değiştirilebilir. Kıdem/ihbar hakkı SGK çıkış kodundan önerilir.
 * - Fiş kaydedilince girilen değerler ve o anki hesap sonucu saklanır. Bordroya dokunmaz.
 * - Bordro çıktısında TC kimlik no çözülür; SensitiveAccessLog'a EXPORT yazılır.
 */

import { prisma } from "../../config/env.js";
import { AppError } from "../../errors/app-error.js";
import { auditJoin, writeAudit } from "../../utils/audit.js";
import { HTTP_STATUS } from "../../utils/http-status.js";
import type { Prisma } from "../../generated/prisma/client.js";
import { decryptOptional } from "../../utils/crypto.js";
import { todayInIstanbul } from "../../utils/istanbul-date.js";
import { getPayrollParams, type PayrollYearParams } from "../../constants/payroll-params.js";
import { calculateSeverance, minimumWageExemptions, serviceLength, solveGrossForNet } from "./payroll-engine.js";
import { parameterScopes } from "./payroll-parameters.service.js";
import { money, mul, round2, toFixed2, ZERO, type Money } from "./money.js";
import { badRequest, m, notFound, person, personSelect } from "./payroll.service.js";
import { listSgkWorkplaces, resolveSgkWorkplaces, workplaceLabel } from "./payroll-sgk-workplace.service.js";

/** SGK işten çıkış kodları: önerilen kıdem ve ihbar hakkı (formda değiştirilebilir) */
const RIGHTS: Record<string, { severance: boolean; notice: boolean }> = {
  "01": { severance: false, notice: false }, // Deneme süresinde işveren feshi
  "02": { severance: false, notice: false }, // Deneme süresinde işçi feshi
  "03": { severance: false, notice: false }, // İstifa
  "04": { severance: true, notice: true }, // İşveren feshi (haklı sebep yok)
  "05": { severance: true, notice: false }, // Belirli süreli sözleşmenin bitmesi
  "08": { severance: true, notice: false }, // Emeklilik / toptan ödeme
  "09": { severance: true, notice: false }, // Malulen emeklilik
  "10": { severance: true, notice: false }, // Ölüm (mirasçılara)
  "11": { severance: true, notice: false }, // İş kazası sonucu ölüm
  "12": { severance: true, notice: false }, // Askerlik
  "13": { severance: true, notice: false }, // Kadın işçinin evlenmesi (1 yıl içinde)
  "14": { severance: true, notice: false }, // Emeklilik için yaş dışındaki şartlar
  "15": { severance: true, notice: true }, // Toplu işçi çıkarma
  "16": { severance: false, notice: false }, // Aynı işverenin başka işyerine nakil
  "17": { severance: true, notice: true }, // İşyerinin kapanması
  "18": { severance: true, notice: true }, // İşin sona ermesi
  "22": { severance: false, notice: false }, // Diğer nedenler: kontrol edilmeli
  "23": { severance: true, notice: false }, // İşçi: zorunlu neden
  "24": { severance: true, notice: false }, // İşçi: sağlık nedeni
  "25": { severance: true, notice: false }, // İşçi: işverenin ahlak ve iyi niyete aykırılığı
  "26": { severance: false, notice: false }, // Disiplin kurulu kararı
  "27": { severance: true, notice: false }, // İşveren: zorunlu neden / tutukluluk
  "28": { severance: true, notice: false }, // İşveren: sağlık nedeni
  "32": { severance: true, notice: true }, // 4046 özelleştirme
  "34": { severance: true, notice: true }, // İşyerinin devri, niteliğinin değişmesi
};
// 42–50: işveren, ahlak ve iyi niyet kurallarına aykırılık (25/II): kıdem ve ihbar yok
for (let code = 42; code <= 50; code += 1) RIGHTS[String(code)] = { severance: false, notice: false };

/** Kıdemden düşülen onaylı ücretsiz izinler */
const UNPAID_TYPES = ["UNPAID", "UNPAID_MATERNITY", "OTHER_UNPAID"] as const;

export const MUHSGK_PERIODS = { EXIT: "Çıkış Tarihi", LEDGER: "Cari Fiş Tarihi", ACCOUNTING: "Muhasebeleştirme Tarihi" } as const;
export type MuhsgkPeriod = keyof typeof MUHSGK_PERIODS;

const iso = (date: Date) => date.toISOString().slice(0, 10);
const dateOf = (value: string) => new Date(`${value}T00:00:00.000Z`);
const isoOrNull = (date: Date | null) => (date ? iso(date) : null);

/** Kıdem süresine giren ücretsiz izin günleri (yarım gün 0,5) */
function unpaidDays(leaves: { startDate: Date; endDate: Date; period: string }[], start: string, end: string) {
  let total = 0;
  for (const leave of leaves) {
    const from = iso(leave.startDate) < start ? start : iso(leave.startDate);
    const to = iso(leave.endDate) > end ? end : iso(leave.endDate);
    if (to < from) continue;
    if (leave.period === "MORNING" || leave.period === "AFTERNOON") total += 0.5;
    else if (leave.period === "FULL_DAY") total += Math.round((dateOf(to).getTime() - dateOf(from).getTime()) / 86_400_000) + 1;
  }
  return Math.floor(total);
}

// ---------------------------------------------------------------------------
// Hesap
// ---------------------------------------------------------------------------

export const CURRENCIES = ["TL", "USD", "EUR", "GBP"] as const;
export type Currency = (typeof CURRENCIES)[number];

export type SeveranceCalcInput = {
  startDate: string;
  endDate: string;
  /** Aylık brüt ücret, seçilen döviz cinsinden (TL'de yerel) */
  monthlyGross: string;
  currency: Currency;
  exchangeRate: string;
  otherPayments: string;
  cumulativeTaxBase: string;
  /** Çıkış ayı bordrosunda kullanılmayıp kalan asgari ücret GV / DV istisnası */
  minWageIncomeTaxLeft?: string;
  minWageStampLeft?: string;
  unpaidLeaveDays: number;
  extraDays: number;
  includeNotice: boolean;
  includeSeverance: boolean;
  /** Hesaba esas ücret: CARD (ücret kartı) | DEMO (demo maaş = gerçek ücret); yalnız kayıt, hesap girilen brütle */
  wageSource?: WageSource;
};

export type WageSource = "CARD" | "DEMO";

/** DİA'daki gibi "4 Yıl / 6 Ay / 30 Gün": çıkış günü de sayılır */
function lengthOf(start: string, end: string) {
  const length = serviceLength(start, end);
  return { ...length, days: length.days + 1 };
}

/** Aylık brüt ücret (yerel) = döviz tutarı × kur; TL'de kur 1 */
function localGross(input: Pick<SeveranceCalcInput, "monthlyGross" | "currency" | "exchangeRate">) {
  const rate = input.currency === "TL" ? money(1) : money(input.exchangeRate);
  if (rate <= ZERO) badRequest("Döviz kurunu girin.", "PAYROLL_SEVERANCE_RATE");
  return round2(mul(money(input.monthlyGross), rate));
}

function compute(input: SeveranceCalcInput, params: PayrollYearParams) {
  if (input.endDate < input.startDate) badRequest("İşten ayrılış tarihi işe başlamadan önce olamaz.", "PAYROLL_SEVERANCE_DATE");
  const gross = localGross(input);
  let r;
  try {
    r = calculateSeverance({
      params,
      startDate: input.startDate,
      endDate: input.endDate,
      monthlyGross: gross,
      otherPayments: money(input.otherPayments),
      cumulativeTaxBase: money(input.cumulativeTaxBase),
      minimumWageIncomeTaxExemption: money(input.minWageIncomeTaxLeft ?? "0"),
      minimumWageStampExemption: money(input.minWageStampLeft ?? "0"),
      unpaidLeaveDays: input.unpaidLeaveDays,
      extraDays: input.extraDays,
      includeSeverance: input.includeSeverance,
      includeNotice: input.includeNotice,
    });
  } catch (error) {
    badRequest(error instanceof Error ? error.message : "Hesaplanamadı.", "PAYROLL_SEVERANCE_PARAMS");
  }
  const length = lengthOf(input.startDate, input.endDate);
  // Ödenmeyen tazminat da bilgi olarak gösterilir (ekranda kilitli): ikisi birlikte, istisnasız
  let info;
  try {
    info = calculateSeverance({
      params,
      startDate: input.startDate,
      endDate: input.endDate,
      monthlyGross: gross,
      otherPayments: money(input.otherPayments),
      cumulativeTaxBase: money(input.cumulativeTaxBase),
      unpaidLeaveDays: input.unpaidLeaveDays,
      extraDays: input.extraDays,
      includeSeverance: true,
      includeNotice: true,
    });
  } catch {
    info = r!;
  }
  // İhbar hakkı (seçilmese de bilgi için)
  const full = calculateSeverance({
    params,
    startDate: input.startDate,
    endDate: input.endDate,
    monthlyGross: gross,
    cumulativeTaxBase: ZERO,
    unpaidLeaveDays: input.unpaidLeaveDays,
    extraDays: input.extraDays,
  });
  const summary =
    `Toplam ${r!.totalDays} Gün Çalışmıştır (${length.years} Yıl / ${length.months} Ay / ${length.days} Gün). ` +
    // DİA'nın yazısı: kıdem hak edildiyse yalnız ihbar günü yazılır
    (full.severanceEligible
      ? `${full.noticeDays} Gün İhbar Tazminatı Hakedilmiştir !`
      : `${full.noticeDays} Gün İhbar Tazminatı Hakedilmiştir , henüz kıdem tazminatı hakedilmemiştir!`);
  return { r: r!, length, summary, full, gross, info };
}

function serializeResult({ r, length, summary, full, gross, info }: ReturnType<typeof compute>) {
  return {
    summary,
    /** Aylık brüt ücret (yerel) */
    localGross: toFixed2(gross),
    /** Kutulardan bağımsız: hizmet süresine göre kıdem hakkı ve ihbar günü */
    entitledSeverance: full.severanceEligible,
    entitledNoticeDays: full.noticeDays,
    years: length.years,
    months: length.months,
    days: length.days,
    totalDays: r.totalDays,
    severanceEligible: r.severanceEligible,
    ceiling: toFixed2(r.ceiling),
    dressedWage: toFixed2(r.dressedWage),
    severanceBase: toFixed2(r.severanceBase),
    severanceGross: toFixed2(r.severanceGross),
    severanceStampTax: toFixed2(r.severanceStampTax),
    severanceNet: toFixed2(r.severanceNet),
    noticeWeeks: r.noticeWeeks,
    noticeDays: r.noticeDays,
    noticeGross: toFixed2(r.noticeGross),
    noticeIncomeTax: toFixed2(r.noticeIncomeTax),
    noticeStampTax: toFixed2(r.noticeStampTax),
    noticeNet: toFixed2(r.noticeNet),
    totalNet: toFixed2(r.totalNet),
    noticeIncomeTaxExemption: toFixed2(r.noticeIncomeTaxExemption),
    noticeStampExemption: toFixed2(r.noticeStampExemption),
    severanceStampExemption: toFixed2(r.severanceStampExemption),
    /** Ödenmeyen tazminatın bilgi amaçlı hesabı (istisnasız) */
    noticeInfo: {
      gross: toFixed2(info.noticeGross),
      incomeTax: toFixed2(info.noticeIncomeTax),
      stampTax: toFixed2(info.noticeStampTax),
      net: toFixed2(info.noticeNet),
    },
    severanceInfo: {
      base: toFixed2(info.severanceBase),
      gross: toFixed2(info.severanceGross),
      stampTax: toFixed2(info.severanceStampTax),
      net: toFixed2(info.severanceNet),
    },
  };
}

/** Formdaki anlık hesap (kaydetmez) */
/**
 * Kişinin Personel Parametresi (firma / şube / departman; yoksa GENEL), çıkış yılı ve ayına göre.
 * O yıl için tanım yoksa anlaşılır hata.
 */
async function paramsFor(userId: number | null | undefined, endDate: string) {
  const scope = userId ? (await parameterScopes([userId])).get(userId) : null;
  try {
    return getPayrollParams(Number(endDate.slice(0, 4)), Number(endDate.slice(5, 7)), scope);
  } catch (error) {
    badRequest(error instanceof Error ? error.message : "Bordro parametreleri tanımlı değil.", "PAYROLL_SEVERANCE_PARAMS");
  }
}

export async function previewSeverance(input: SeveranceCalcInput & { userId?: number | null }) {
  return serializeResult(compute(input, (await paramsFor(input.userId, input.endDate))!));
}

// ---------------------------------------------------------------------------
// Bilgileri Al
// ---------------------------------------------------------------------------

/** Kişinin kart bilgilerinden formun varsayılanları; endDate verilmezse çıkış tarihi, o da yoksa bugün */
export async function severanceDefaults(userId: number, endDateInput?: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      ...personSelect,
      payrollWageCard: {
        select: { monthlyGross: true, paymentMethod: true, monthlyNet: true, besEnrolled: true, disabilityDegree: true, openingTaxBase: true, openingYear: true, demoSalary: true },
      },
      payrollPersonnelCard: { select: { seniorityDate: true, exitReasonSgk: true, departmentCode: true } },
      payrollRecurring: { select: { kind: true, title: true, amount: true, fromMonth: true, toMonth: true } },
      leaves: { where: { status: "APPROVED", type: { in: [...UNPAID_TYPES] } }, select: { startDate: true, endDate: true, period: true } },
    },
  });
  if (!user) notFound("Personel bulunamadı.", "EMPLOYEE_NOT_FOUND");
  const p = person(user);
  const card = user.payrollPersonnelCard;
  const startDate = card?.seniorityDate ? iso(card.seniorityDate) : p.startDate;
  const endDate = endDateInput ?? p.leaveDate ?? todayInIstanbul();
  const ym = endDate.slice(0, 7);
  const recurring = user.payrollRecurring.filter(
    (r) => r.kind !== "NET_DEDUCTION" && r.kind !== "GROSS_DEDUCTION" && r.fromMonth <= ym && (!r.toMonth || r.toMonth >= ym),
  );
  const endYear = Number(endDate.slice(0, 4));
  const slip = await prisma.payrollSlip.findFirst({
    where: { userId, period: { year: endYear, month: { lte: Number(endDate.slice(5, 7)) } } },
    orderBy: { period: { month: "desc" } },
    select: {
      cumulativeTaxBaseAfter: true,
      cumulativeTaxBaseBefore: true,
      premiumDays: true,
      minimumWageIncomeTaxExemption: true,
      minimumWageStampExemption: true,
      period: { select: { month: true } },
    },
  });
  // Çıkış ayının bordrosunda kullanılmayıp kalan asgari ücret istisnası ihbara (DV'de kıdeme de) uygulanır
  // (GİB özelgesi 13.12.2023). O ayın bordrosu yoksa 0: önce bordro hesaplanmalı (ekranda uyarı).
  const exitMonth = Number(endDate.slice(5, 7));
  let minWageIncomeTaxLeft = ZERO;
  let minWageStampLeft = ZERO;
  if (slip && slip.period.month === exitMonth) {
    try {
      const available = minimumWageExemptions((await paramsFor(userId, endDate))!, exitMonth, slip.premiumDays);
      minWageIncomeTaxLeft = available.incomeTax > m(slip.minimumWageIncomeTaxExemption) ? available.incomeTax - m(slip.minimumWageIncomeTaxExemption) : ZERO;
      minWageStampLeft = available.stamp > m(slip.minimumWageStampExemption) ? available.stamp - m(slip.minimumWageStampExemption) : ZERO;
    } catch {
      // Parametre yoksa istisna önerilmez; hesap sırasında anlaşılır hata verilir
    }
  }
  const existing = await prisma.payrollSeverancePayment.findMany({
    where: { userId },
    orderBy: { endDate: "desc" },
    select: { id: true, endDate: true, severanceNet: true, noticeNet: true },
  });
  const opening = user.payrollWageCard?.openingYear === endYear ? m(user.payrollWageCard.openingTaxBase) : ZERO;

  // Net'ten brüte ücret kartı: kartın brütü yalnız bilgi (hesaplanmamışsa 0). Kıdem-ihbar brüt ücretle
  // hesaplandığı için anlaşılan net, çıkış ayının vergi dilimine göre 30 günlük brüte çevrilir.
  const wageCard = user.payrollWageCard;
  const before = slip ? (slip.period.month === exitMonth ? m(slip.cumulativeTaxBaseBefore) : m(slip.cumulativeTaxBaseAfter)) : opening;
  const params = await paramsFor(userId, endDate).catch(() => null);
  /** Anlaşılan aylık net → çıkış ayının vergi dilimine göre 30 günlük brüt; parametre yoksa null */
  const grossForNet = (net: Money) => {
    if (!wageCard || !params) return null;
    try {
      return solveGrossForNet(net, {
        year: endYear,
        month: exitMonth,
        premiumDays: 30,
        cumulativeTaxBaseBefore: before,
        besEnrolled: wageCard.besEnrolled,
        disabilityDegree: Math.min(3, Math.max(0, wageCard.disabilityDegree)) as 0 | 1 | 2 | 3,
        params,
      }).grossEarnings;
    } catch {
      return null;
    }
  };
  let monthlyGross = wageCard ? m(wageCard.monthlyGross) : null;
  let netWage: string | null = null;
  if (wageCard?.paymentMethod === "NET" && wageCard.monthlyNet) {
    netWage = toFixed2(m(wageCard.monthlyNet));
    monthlyGross = grossForNet(m(wageCard.monthlyNet)) ?? monthlyGross;
  }
  // Demo maaş (Ücret Kartı, Nazar): kartın yöntemiyle aynı birimde (NET kartta net, BRÜT kartta brüt).
  // Kıdem-ihbar gerçek ücretten hesaplanabilsin diye brüt karşılığı verilir; seçilirse tamamı fişte resmi hesaplanır.
  let demo: { salary: string; method: "GROSS" | "NET"; gross: string | null } | null = null;
  if (wageCard?.demoSalary != null && m(wageCard.demoSalary) > ZERO) {
    const salary = m(wageCard.demoSalary);
    const isNet = wageCard.paymentMethod === "NET";
    const gross = isNet ? grossForNet(salary) : salary;
    demo = { salary: toFixed2(salary), method: isNet ? "NET" : "GROSS", gross: gross !== null ? toFixed2(gross) : null };
  }
  const exitCode = card?.exitReasonSgk ?? null;
  return {
    person: p,
    department: card?.departmentCode ?? null,
    exitCode,
    /** Çıkış kodundan önerilen hak; kod yoksa null */
    rights: exitCode ? (RIGHTS[exitCode] ?? null) : null,
    /**
     * Çıkış kodu yoksa (ya da kod tanımsızsa) hizmet süresine göre öneri: ihbar her zaman,
     * kıdem 1 yıl dolduysa. Kullanıcı kutulardan değiştirebilir.
     */
    entitled: {
      severance: startDate ? serviceLength(startDate, endDate).years >= 1 : false,
      notice: true,
    },
    startDate,
    endDate,
    monthlyGross: monthlyGross !== null ? toFixed2(monthlyGross) : null,
    /** Net'ten brüte kartta anlaşılan net (brüt buradan hesaplandı); brüt kartta null */
    netWage,
    /** Ücret Kartı'ndaki demo maaş (gerçek ücret) ve brüt karşılığı; yoksa null */
    demo,
    otherPayments: toFixed2(recurring.reduce((sum, r) => sum + m(r.amount), ZERO)),
    otherPaymentTitles: recurring.map((r) => r.title),
    cumulativeTaxBase: toFixed2(slip ? m(slip.cumulativeTaxBaseAfter) : opening),
    minWageIncomeTaxLeft: toFixed2(minWageIncomeTaxLeft),
    minWageStampLeft: toFixed2(minWageStampLeft),
    /**
     * Matrahın geldiği bordro ayı (çıkış yılında); null: bu yıl bordro yok, ücret kartı devri.
     * Çıkış ayından küçükse çıkış ayının maaşı matraha dahil değildir: ihbar düşük dilimden vergilenebilir.
     */
    taxBaseMonth: slip ? slip.period.month : null,
    exitMonth: Number(endDate.slice(5, 7)),
    unpaidLeaveDays: startDate ? unpaidDays(user.leaves, startDate, endDate) : 0,
    /** Kişinin daha önce açılmış fişleri: formda "ikinci fiş" uyarısı için */
    existing: existing.map((e) => ({ id: e.id, endDate: iso(e.endDate), totalNet: toFixed2(m(e.severanceNet) + m(e.noticeNet)) })),
  };
}

// ---------------------------------------------------------------------------
// Fişler
// ---------------------------------------------------------------------------

export type SeveranceInput = SeveranceCalcInput & {
  userId: number;
  ledgerDate: string | null;
  accountingDate: string | null;
  muhsgkPeriod: MuhsgkPeriod;
  includeInMuhsgk: boolean;
};

const name = { select: { firstName: true, lastName: true } } as const;
const include = {
  user: { select: { ...personSelect, payrollPersonnelCard: { select: { departmentCode: true } } } },
  createdBy: name,
  updatedBy: name,
} as const;
type Row = Prisma.PayrollSeverancePaymentGetPayload<{ include: typeof include }>;
const full = (u: { firstName: string; lastName: string } | null) => (u ? `${u.firstName} ${u.lastName}` : null);
const fixed = (value: Prisma.Decimal) => toFixed2(m(value));
const toFixed4 = (value: Prisma.Decimal) => value.toFixed(4);

function serialize(row: Row) {
  const length = lengthOf(iso(row.startDate), iso(row.endDate));
  return {
    id: row.id,
    person: person(row.user),
    department: row.user.payrollPersonnelCard?.departmentCode ?? null,
    startDate: iso(row.startDate),
    endDate: iso(row.endDate),
    /** Döviz cinsinden ücret (formdaki Aylık Brüt Ücret); yerel tutar localGross */
    monthlyGross: row.foreignGross ? fixed(row.foreignGross) : fixed(row.monthlyGross),
    localGross: fixed(row.monthlyGross),
    currency: row.currency as Currency,
    exchangeRate: toFixed4(row.exchangeRate),
    otherPayments: fixed(row.otherPayments),
    cumulativeTaxBase: fixed(row.cumulativeTaxBase),
    minWageIncomeTaxLeft: fixed(row.minWageIncomeTaxLeft),
    minWageStampLeft: fixed(row.minWageStampLeft),
    unpaidLeaveDays: row.unpaidLeaveDays,
    extraDays: row.extraDays,
    includeNotice: row.includeNotice,
    includeSeverance: row.includeSeverance,
    wageSource: (row.wageSource === "DEMO" ? "DEMO" : "CARD") as WageSource,
    ledgerDate: isoOrNull(row.ledgerDate),
    accountingDate: isoOrNull(row.accountingDate),
    muhsgkPeriod: row.muhsgkPeriod as MuhsgkPeriod,
    includeInMuhsgk: row.includeInMuhsgk,
    years: length.years,
    months: length.months,
    days: length.days,
    totalDays: row.totalDays,
    noticeDays: row.noticeDays,
    severanceBase: fixed(row.severanceBase),
    severanceGross: fixed(row.severanceGross),
    severanceStampTax: fixed(row.severanceStampTax),
    severanceNet: fixed(row.severanceNet),
    noticeGross: fixed(row.noticeGross),
    noticeIncomeTax: fixed(row.noticeIncomeTax),
    noticeStampTax: fixed(row.noticeStampTax),
    noticeNet: fixed(row.noticeNet),
    noticeIncomeTaxExemption: fixed(row.noticeIncomeTaxExemption),
    noticeStampExemption: fixed(row.noticeStampExemption),
    severanceStampExemption: fixed(row.severanceStampExemption),
    totalNet: toFixed2(m(row.severanceNet) + m(row.noticeNet)),
    createdBy: full(row.createdBy),
    updatedBy: full(row.updatedBy),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Liste: dönem (çıkış yılı) ve firma; companyId 0 = firmasız */
export async function listSeverances(year: number, companyId: number | null) {
  const rows = await prisma.payrollSeverancePayment.findMany({
    where: {
      endDate: { gte: dateOf(`${year}-01-01`), lte: dateOf(`${year}-12-31`) },
      ...(companyId === null ? {} : { user: { profile: companyId === 0 ? { companyId: null } : { companyId } } }),
    },
    include,
    orderBy: [{ endDate: "desc" }, { id: "desc" }],
  });
  const [resolved, { workplaces, companies }] = await Promise.all([resolveSgkWorkplaces([...new Set(rows.map((r) => r.userId))]), listSgkWorkplaces()]);
  const byId = new Map(workplaces.map((w) => [w.id, w]));
  return {
    rows: rows.map((row) => {
      const w = byId.get(resolved.get(row.userId) ?? -1);
      return { ...serialize(row), workplace: w ? workplaceLabel(w) : null };
    }),
    companies,
  };
}

async function find(id: number) {
  const row = await prisma.payrollSeverancePayment.findUnique({ where: { id }, include });
  if (!row) notFound("Fiş bulunamadı.", "PAYROLL_SEVERANCE_NOT_FOUND");
  return row;
}

export async function getSeverance(id: number) {
  return serialize(await find(id));
}

async function dataOf(input: SeveranceInput) {
  const { r } = compute(input, (await paramsFor(input.userId, input.endDate))!);
  if (!input.includeNotice && !input.includeSeverance) badRequest("Bu çıkış nedeninde ihbar da kıdem de ödenmiyor; fiş kaydedilmez. Çıkış kodunu Personel Kartı'nda kontrol edin.", "PAYROLL_SEVERANCE_EMPTY");
  if (input.includeSeverance && !r.severanceEligible) badRequest("1 yıldan kısa çalışmada kıdem tazminatı hak edilmez; Kıdem kutusunu kaldırın.", "PAYROLL_SEVERANCE_SHORT");
  return {
    userId: input.userId,
    startDate: dateOf(input.startDate),
    endDate: dateOf(input.endDate),
    monthlyGross: toFixed2(localGross(input)),
    currency: input.currency,
    exchangeRate: input.currency === "TL" ? "1" : input.exchangeRate,
    foreignGross: input.monthlyGross,
    otherPayments: input.otherPayments,
    cumulativeTaxBase: input.cumulativeTaxBase,
    minWageIncomeTaxLeft: input.minWageIncomeTaxLeft ?? "0",
    minWageStampLeft: input.minWageStampLeft ?? "0",
    unpaidLeaveDays: input.unpaidLeaveDays,
    extraDays: input.extraDays,
    includeNotice: input.includeNotice,
    includeSeverance: input.includeSeverance,
    wageSource: input.wageSource ?? "CARD",
    ledgerDate: input.ledgerDate ? dateOf(input.ledgerDate) : null,
    accountingDate: input.accountingDate ? dateOf(input.accountingDate) : null,
    muhsgkPeriod: input.muhsgkPeriod,
    includeInMuhsgk: input.includeInMuhsgk,
    totalDays: r.totalDays,
    noticeDays: r.noticeDays,
    severanceBase: toFixed2(r.severanceBase),
    severanceGross: toFixed2(r.severanceGross),
    severanceStampTax: toFixed2(r.severanceStampTax),
    severanceNet: toFixed2(r.severanceNet),
    noticeGross: toFixed2(r.noticeGross),
    noticeIncomeTax: toFixed2(r.noticeIncomeTax),
    noticeStampTax: toFixed2(r.noticeStampTax),
    noticeNet: toFixed2(r.noticeNet),
    noticeIncomeTaxExemption: toFixed2(r.noticeIncomeTaxExemption),
    noticeStampExemption: toFixed2(r.noticeStampExemption),
    severanceStampExemption: toFixed2(r.severanceStampExemption),
  };
}

const trDate = (value: string) => value.split("-").reverse().join(".");
const trAmount = (value: string) => Number(value).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** İşlem kaydındaki kısa tanım: kişi · çıkış tarihi · net */
function auditLabel(row: ReturnType<typeof serialize>) {
  return `${row.person.firstName} ${row.person.lastName} · çıkış ${trDate(row.endDate)} · net ${trAmount(row.totalNet)} TL`;
}

/**
 * Aynı kişiye aynı çıkış tarihiyle ikinci fiş açılamaz (iki kez ödeme hazırlanmasın).
 * Farklı çıkış tarihi (işe yeniden giriş, sonra tekrar çıkış) serbest.
 */
async function rejectDuplicate(userId: number, endDate: string, exceptId?: number) {
  const same = await prisma.payrollSeverancePayment.findFirst({
    where: { userId, endDate: new Date(`${endDate}T00:00:00Z`), ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true },
  });
  if (same) {
    throw new AppError(`Bu kişiye ${trDate(endDate)} çıkış tarihli bir kıdem-ihbar fişi zaten var (fiş ${same.id}). Onu açıp düzeltin.`, {
      statusCode: HTTP_STATUS.CONFLICT,
      code: "PAYROLL_SEVERANCE_DUPLICATE",
    });
  }
}

/** Değişikliği işlem kaydında göstermek için alanlar */
const AUDIT_FIELDS: [keyof ReturnType<typeof serialize>, string][] = [
  ["startDate", "İşe başlama"],
  ["endDate", "İşten ayrılış"],
  ["wageSource", "Ücret kaynağı"],
  ["localGross", "Aylık brüt"],
  ["otherPayments", "Diğer ödemeler"],
  ["cumulativeTaxBase", "Kümülatif matrah"],
  ["includeSeverance", "Kıdem"],
  ["includeNotice", "İhbar"],
  ["totalNet", "Toplam net"],
];

export async function createSeverance(input: SeveranceInput, actorId: number) {
  const user = await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true } });
  if (!user) notFound("Personel bulunamadı.", "EMPLOYEE_NOT_FOUND");
  await rejectDuplicate(input.userId, input.endDate);
  const row = serialize(
    await prisma.payrollSeverancePayment.create({ data: { ...(await dataOf(input)), createdById: actorId, updatedById: actorId }, include }),
  );
  await writeAudit({ userId: actorId, action: "CREATE", module: "PAYROLL", entityId: row.id, details: `Kıdem-İhbar fişi eklendi: ${auditLabel(row)}` });
  return row;
}

export async function updateSeverance(id: number, input: SeveranceInput, actorId: number) {
  const before = serialize(await find(id));
  await rejectDuplicate(input.userId, input.endDate, id);
  const row = serialize(await prisma.payrollSeverancePayment.update({ where: { id }, data: { ...(await dataOf(input)), updatedById: actorId }, include }));
  const show = (v: unknown) =>
    typeof v === "boolean"
      ? v ? "Evet" : "Hayır"
      : typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)
        ? trDate(v)
        : typeof v === "string" && /^-?\d+\.\d{2}$/.test(v)
          ? trAmount(v)
          : String(v ?? "—");
  const diff = AUDIT_FIELDS.filter(([key]) => before[key] !== row[key]).map(([key, label]) => `${label}: ${show(before[key])} → ${show(row[key])}`);
  await writeAudit({
    userId: actorId,
    action: "UPDATE",
    module: "PAYROLL",
    entityId: id,
    details: `Kıdem-İhbar fişi değişti: ${auditLabel(row)}${diff.length ? ` — ${auditJoin(diff)}` : ""}`,
  });
  return row;
}

export async function deleteSeverances(ids: number[], actorId: number) {
  const rows = (await prisma.payrollSeverancePayment.findMany({ where: { id: { in: ids } }, include })).map(serialize);
  await prisma.payrollSeverancePayment.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
  for (const row of rows) {
    await writeAudit({ userId: actorId, action: "DELETE", module: "PAYROLL", entityId: row.id, details: `Kıdem-İhbar fişi silindi: ${auditLabel(row)}` });
  }
  return { deleted: rows.length };
}

// ---------------------------------------------------------------------------
// Kıdem / İhbar Tazminatı Bordrosu (yazdırma)
// ---------------------------------------------------------------------------

const ONES = ["", "Bir", "İki", "Üç", "Dört", "Beş", "Altı", "Yedi", "Sekiz", "Dokuz"];
const TENS = ["", "On", "Yirmi", "Otuz", "Kırk", "Elli", "Altmış", "Yetmiş", "Seksen", "Doksan"];

function hundreds(n: number) {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  return `${h === 0 ? "" : h === 1 ? "Yüz" : `${ONES[h]}Yüz`}${TENS[Math.floor(rest / 10)]}${ONES[rest % 10]}`;
}

/** "163951.57" → "YüzAltmışÜçBinDokuzYüzElliBirTLElliYediKR" (DİA'daki gibi bitişik) */
export function amountInWords(value: string) {
  const [whole, frac = "0"] = value.split(".");
  const kurus = Number(frac.padEnd(2, "0").slice(0, 2));
  let lira = Number(whole);
  if (lira === 0 && kurus === 0) return "SıfırTL";
  const scales = ["", "Bin", "Milyon", "Milyar"];
  const parts: string[] = [];
  for (let i = 0; lira > 0; i += 1, lira = Math.floor(lira / 1000)) {
    const chunk = lira % 1000;
    if (chunk === 0) continue;
    parts.unshift(i === 1 && chunk === 1 ? "Bin" : `${hundreds(chunk)}${scales[i]}`);
  }
  return `${parts.join("") || "Sıfır"}TL${kurus ? `${hundreds(kurus)}KR` : ""}`;
}

/** Bordro bilgileri: işveren (kişinin SGK işyeri), personel (TC çözülür, kayda geçer), tutarlar */
export async function severanceSlip(id: number, actorId: number) {
  const row = await find(id);
  const [resolved, profile, card] = await Promise.all([
    resolveSgkWorkplaces([row.userId]),
    prisma.personnelProfile.findUnique({ where: { userId: row.userId }, select: { tcNoEnc: true, companyId: true } }),
    prisma.payrollPersonnelCard.findUnique({ where: { userId: row.userId }, select: { sgkNumber: true } }),
  ]);
  const workplaceId = resolved.get(row.userId) ?? null;
  const workplace = workplaceId ? await prisma.payrollSgkWorkplace.findUnique({ where: { id: workplaceId } }) : null;
  // Vergi dairesi SGK işyerinde yok: firmanın bordro işveren bilgilerinden
  const employer = profile?.companyId ? await prisma.payrollWorkplace.findUnique({ where: { companyId: profile.companyId }, select: { taxOffice: true, tradeName: true, address: true } }) : null;
  const tc = decryptOptional(profile?.tcNoEnc ?? null);
  if (tc) await prisma.sensitiveAccessLog.create({ data: { viewerId: actorId, targetUserId: row.userId, field: "TC_NO", action: "EXPORT" } });
  return {
    ...serialize(row),
    employer: {
      title: workplace?.unvan ?? employer?.tradeName ?? null,
      sicil: workplace ? `${workplace.sicilNo}${workplace.kontrolNo}${workplace.araciNo}` : null,
      taxNumber: workplace?.vergiNo ?? null,
      taxOffice: employer?.taxOffice ?? null,
      address: workplace?.adres ?? employer?.address ?? null,
      branch: workplace?.name ?? null,
    },
    tcNo: tc,
    sgkNumber: card?.sgkNumber ?? null,
    severanceInWords: amountInWords(fixed(row.severanceNet)),
    noticeInWords: amountInWords(fixed(row.noticeNet)),
  };
}
