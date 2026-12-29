/**
 * Bordro hesap motoru. Saf fonksiyonlar: veritabanına dokunmaz, aynı girdiyle
 * her zaman aynı sonucu verir. Yuvarlama kuralları DİA ile birebir eşleştirildi
 * (bkz. test/payroll-engine.test.ts).
 *
 * Kurallar:
 * - SGK matrahı: brüt, günlük taban/tavan × prim günü aralığında
 * - Gelir vergisi kümülatif: T(önceki + bu ay) − T(önceki)
 * - Asgari ücret GV istisnası: asgari ücretin aynı aydaki kümülatif vergisi × gün/30
 * - Ödenecek GV ve DV, istisna yuvarlanmadan düşülerek bulunur; net en sonda kuruşa yuvarlanır
 * - BES: SGK matrahının %3'ü, tam liraya aşağı yuvarlanır
 * - Emekli çalışan (SGDP): işçi %7,5, işveren %24,75 (SGDP %22,5 + kısa vadeli
 *   %2,25); işsizlik primi ve Hazine indirimi yok. Asgari ücret istisnası aynı.
 * - Çırak / stajyer (3308 sayılı Mesleki Eğitim Kanunu): işveren SGK primi ve işçi kesintisi yok
 *   (iş kazası ve hastalık primini okul / MEB öder), BES yok. Ücretin brüt asgari ücreti
 *   (gün oranında) aşmayan kısmı gelir ve damga vergisinden istisna; aşarsa normal hesaplanır.
 * - Kıdem: kıdeme esas ücret × toplam gün / 365 (giriş ve çıkış günü dahil)
 */

import { getPayrollParams, type NoticePeriod, type PayrollYearParams } from "../../constants/payroll-params.js";
import { max, min, money, mul, ratio, round2, floorLira, ZERO, type Money } from "./money.js";

// ---------------------------------------------------------------------------
// Gelir vergisi tarifesi
// ---------------------------------------------------------------------------

/** Kümülatif matrah için tarifeye göre toplam vergi (yuvarlanmamış) */
export function incomeTaxOnCumulative(base: Money, params: PayrollYearParams): Money {
  if (base <= ZERO) return ZERO;
  let tax = ZERO;
  let lower = ZERO;
  for (const bracket of params.incomeTaxBrackets) {
    const rate = money(bracket.rate);
    const upper = bracket.upTo === null ? null : money(bracket.upTo);
    if (upper === null || base <= upper) {
      return tax + mul(base - lower, rate);
    }
    tax += mul(upper - lower, rate);
    lower = upper;
  }
  return tax;
}

/** Asgari ücretin GV matrahı (brüt − %14 − %1), örn. 2026: 28.075,50 */
/**
 * Bir ayın asgari ücret GV ve DV istisnası (bordrodaki hesapla aynı): asgari ücretin o aya kadarki
 * kümülatif vergisi ve damga vergisi, prim gününe oranlı. Kıdem-İhbar'da "kalan istisna" için.
 */
export function minimumWageExemptions(params: PayrollYearParams, month: number, days: number): { incomeTax: Money; stamp: Money } {
  const mwBase = minimumWageTaxBase(params);
  const mwBefore = mwBase * BigInt(month - 1);
  return {
    incomeTax: round2(ratio(incomeTaxOnCumulative(mwBefore + mwBase, params) - incomeTaxOnCumulative(mwBefore, params), days, 30)),
    stamp: round2(ratio(money(params.minimumWageStampExemption), days, 30)),
  };
}

export function minimumWageTaxBase(params: PayrollYearParams): Money {
  const gross = money(params.minimumWageGross);
  return (
    gross -
    round2(mul(gross, money(params.employeeSgkRate))) -
    round2(mul(gross, money(params.employeeUnemploymentRate)))
  );
}

// ---------------------------------------------------------------------------
// Aylık bordro
// ---------------------------------------------------------------------------

export type MonthlyPayrollInput = {
  year: number;
  /** 1–12 */
  month: number;
  /** Bu ayın toplam brüt kazancı (ücret + fazla mesai + SGK'ya ve GV'ye tabi ek kazançlar) */
  grossEarnings: Money;
  /** Prim günü (eksik günler düşülmüş), varsayılan 30 */
  premiumDays?: number;
  /** Yıl başından önceki ayın sonuna kadar kümülatif GV matrahı */
  cumulativeTaxBaseBefore: Money;
  /** Otomatik katılım BES'e dahil mi */
  besEnrolled: boolean;
  /** Engellilik derecesi (0: yok) */
  disabilityDegree?: 0 | 1 | 2 | 3;
  /**
   * Bakmakla yükümlü olunan engelli yakının derecesi (GVK md. 31, 0: yok).
   * İndirimi çalışanın kendi engellilik indirimine eklenir.
   */
  dependentDisabilityDegree?: 0 | 1 | 2 | 3;
  /** 5510 Hazine indirimi: "none" | "standard" (2 puan) | "manufacturing" (5 puan) */
  treasuryDiscount?: "none" | "standard" | "manufacturing";
  /** Emekli çalışan: SGDP (sosyal güvenlik destek primi) kesilir */
  sgdp?: boolean;
  /** Kişinin parametreleri (firma/şube/departman tanımı); verilmezse yılın GENEL tanımı */
  params?: PayrollYearParams;
  /** 3308 sayılı Kanun kapsamında çırak / stajyer */
  trainee?: boolean;
  /**
   * SGK teşviki (Ücret Kartı → kanun no). Hazine indiriminden sonra kalan
   * işveren SGK hissesinden düşer:
   * - 06111 (4447 geçici 10): kalan işveren hissesinin tamamı (gerçek PEK üzerinden)
   * - 14857 (4857 md. 30, engelli): kalan işveren hissesi, en fazla prime esas
   *   kazanç alt sınırı (günlük alt sınır × prim günü) üzerinden
   * İşsizlik işveren payı teşvike girmez. SGDP'li ve 3308'lilerde uygulanmaz.
   */
  incentive?: string | null;
  /**
   * Brüte dahil olup SGK / gelir vergisi / damga vergisi matrahına girmeyen kısımlar
   * (yemek, çocuk, aile yardımlarının Personel Parametreleri'ndeki muafiyet tutarları)
   */
  sgkExcluded?: Money;
  taxExcluded?: Money;
  stampExcluded?: Money;
};

/** Bordroda tutarı hesaplanan teşvikler */
export const INCENTIVE_CODES = ["06111", "14857"] as const;

export type MonthlyPayrollResult = {
  grossEarnings: Money;
  premiumDays: number;
  sgkBase: Money;
  employeeSgk: Money;
  employeeUnemployment: Money;
  disabilityDeduction: Money;
  incomeTaxBase: Money;
  cumulativeTaxBaseAfter: Money;
  incomeTaxCalculated: Money;
  minimumWageIncomeTaxExemption: Money;
  incomeTaxPayable: Money;
  stampTaxCalculated: Money;
  minimumWageStampExemption: Money;
  stampTaxPayable: Money;
  /** BES öncesi net (net ücret sözleşmelerinde anlaşılan tutar) */
  netBeforeBes: Money;
  besDeduction: Money;
  /** Bankaya giden net (icra/avans gibi netten kesintiler hariç) */
  netPay: Money;
  employerSgk: Money;
  employerUnemployment: Money;
  treasuryDiscount: Money;
  /** Teşvik kanunu (06111 / 14857) ve indirimi; teşvik yoksa null / 0 */
  incentiveCode: string | null;
  incentiveDiscount: Money;
  employerCost: Money;
};

/** Ödenecek GV/DV ve BES öncesi neti yuvarlanmamış olarak da döndüren iç hesap */
function computeMonth(input: MonthlyPayrollInput) {
  const p = input.params ?? getPayrollParams(input.year, input.month);
  if (input.month < 1 || input.month > 12) throw new Error(`Geçersiz ay: ${input.month}`);
  const days = input.premiumDays ?? 30;
  if (days < 0 || days > 30) throw new Error(`Prim günü 0–30 olmalı: ${days}`);

  const gross = input.grossEarnings;

  // SGK matrahı: taban ve tavan arasında
  const floor = ratio(money(p.sgkDailyFloor), days, 1);
  const ceiling = ratio(money(p.sgkDailyCeiling), days, 1);
  const trainee = input.trainee === true;
  const sgkGross = max(ZERO, gross - (input.sgkExcluded ?? ZERO));
  const taxGross = max(ZERO, gross - (input.taxExcluded ?? ZERO));
  const stampGross = max(ZERO, gross - (input.stampExcluded ?? ZERO));
  const sgkBase = sgkGross <= ZERO || trainee ? ZERO : max(min(sgkGross, ceiling), floor);
  // Çırak / stajyer: brüt asgari ücreti (gün oranında) aşmayan ücret vergiden istisna
  const traineeExempt = trainee && taxGross <= ratio(money(p.minimumWageGross), days, 30);

  const sgdp = input.sgdp === true;
  const employeeSgk = round2(mul(sgkBase, money(sgdp ? p.sgdpEmployeeRate : p.employeeSgkRate)));
  const employeeUnemployment = sgdp ? ZERO : round2(mul(sgkBase, money(p.employeeUnemploymentRate)));

  const disabilityDeduction =
    (input.disabilityDegree ? money(p.disabilityDeduction[input.disabilityDegree]) : ZERO) +
    (input.dependentDisabilityDegree ? money(p.disabilityDeduction[input.dependentDisabilityDegree]) : ZERO);
  const incomeTaxBase = max(ZERO, taxGross - employeeSgk - employeeUnemployment - disabilityDeduction);

  // Kümülatif gelir vergisi
  const before = input.cumulativeTaxBaseBefore;
  const taxRaw = incomeTaxOnCumulative(before + incomeTaxBase, p) - incomeTaxOnCumulative(before, p);

  // Asgari ücret GV istisnası: asgari ücretin bu aya kadarki kümülatif vergisi, gün oranında
  const mwBase = minimumWageTaxBase(p);
  const mwBefore = mwBase * BigInt(input.month - 1);
  const exemptionRaw = ratio(
    incomeTaxOnCumulative(mwBefore + mwBase, p) - incomeTaxOnCumulative(mwBefore, p),
    days,
    30,
  );
  const incomeTaxPayableRaw = traineeExempt ? ZERO : max(ZERO, taxRaw - exemptionRaw);

  // Damga vergisi
  const stampRaw = mul(stampGross, money(p.stampTaxRate));
  const stampExemptionRaw = ratio(money(p.minimumWageStampExemption), days, 30);
  const stampPayableRaw = traineeExempt ? ZERO : max(ZERO, stampRaw - stampExemptionRaw);

  const netBeforeBesRaw =
    gross - employeeSgk - employeeUnemployment - incomeTaxPayableRaw - stampPayableRaw;

  const besDeduction = input.besEnrolled && !trainee ? floorLira(mul(sgkBase, money(p.besRate))) : ZERO;

  // İşveren
  const employerSgk = round2(mul(sgkBase, money(sgdp ? p.sgdpEmployerRate : p.employerSgkRate)));
  const employerUnemployment = sgdp ? ZERO : round2(mul(sgkBase, money(p.employerUnemploymentRate)));
  // SGDP'li çalışanda Hazine indirimi uygulanmaz
  const discountRate = sgdp || trainee
    ? ZERO
    : input.treasuryDiscount === "manufacturing"
      ? money(p.treasuryDiscountRateManufacturing)
      : input.treasuryDiscount === "none"
        ? ZERO
        : money(p.treasuryDiscountRate);
  const treasuryDiscount = round2(mul(sgkBase, discountRate));

  // SGK teşviki: hazine indiriminden sonra kalan işveren SGK hissesinden
  const incentiveCode =
    !sgdp && !trainee && sgkBase > ZERO && (INCENTIVE_CODES as readonly string[]).includes(input.incentive ?? "")
      ? (input.incentive as string)
      : null;
  const remainingEmployerSgk = max(ZERO, employerSgk - treasuryDiscount);
  let incentiveDiscount = ZERO;
  if (incentiveCode === "06111") {
    incentiveDiscount = remainingEmployerSgk;
  } else if (incentiveCode === "14857") {
    // Prime esas kazanç alt sınırı (günlük alt sınır × prim günü)
    const floorBase = min(sgkBase, floor);
    incentiveDiscount = min(remainingEmployerSgk, round2(mul(floorBase, money(p.employerSgkRate) - discountRate)));
  }

  const netBeforeBes = round2(netBeforeBesRaw);
  const result: MonthlyPayrollResult = {
    grossEarnings: gross,
    premiumDays: days,
    sgkBase,
    employeeSgk,
    employeeUnemployment,
    disabilityDeduction,
    incomeTaxBase,
    cumulativeTaxBaseAfter: before + incomeTaxBase,
    incomeTaxCalculated: round2(taxRaw),
    minimumWageIncomeTaxExemption: round2(traineeExempt ? taxRaw : min(exemptionRaw, taxRaw)),
    incomeTaxPayable: round2(incomeTaxPayableRaw),
    stampTaxCalculated: round2(stampRaw),
    minimumWageStampExemption: round2(traineeExempt ? stampRaw : min(stampExemptionRaw, stampRaw)),
    stampTaxPayable: round2(stampPayableRaw),
    netBeforeBes,
    besDeduction,
    netPay: netBeforeBes - besDeduction,
    employerSgk,
    employerUnemployment,
    treasuryDiscount,
    incentiveCode,
    incentiveDiscount,
    employerCost: gross + employerSgk + employerUnemployment - treasuryDiscount - incentiveDiscount,
  };
  return { result, netBeforeBesRaw };
}

export function calculateMonthlyPayroll(input: MonthlyPayrollInput): MonthlyPayrollResult {
  return computeMonth(input).result;
}

/**
 * Net ücret sözleşmesi: BES öncesi net `targetNet` olacak en küçük brüt (kuruş hassasiyeti).
 * Kümülatif matrah değiştikçe aynı net için brüt yıl içinde artar.
 */
export function solveGrossForNet(
  targetNet: Money,
  base: Omit<MonthlyPayrollInput, "grossEarnings">,
): MonthlyPayrollResult {
  const kurus = money("0.01");
  let lo = ZERO;
  let hi = targetNet * 2n + money("1000");
  // Kuruş adımlarında ikili arama
  while (hi - lo > kurus) {
    const mid = round2(lo + (hi - lo) / 2n);
    const { netBeforeBesRaw } = computeMonth({ ...base, grossEarnings: mid });
    if (netBeforeBesRaw < targetNet) lo = mid;
    else hi = mid;
  }
  for (const candidate of [lo, hi]) {
    const calc = computeMonth({ ...base, grossEarnings: candidate });
    if (calc.netBeforeBesRaw >= targetNet) return calc.result;
  }
  return computeMonth({ ...base, grossEarnings: hi }).result;
}

/** Aylık ücretin prim gününe göre kıst hesabı: ücret × gün / 30 */
export function proratedSalary(monthlySalary: Money, premiumDays: number): Money {
  return round2(ratio(monthlySalary, premiumDays, 30));
}

// ---------------------------------------------------------------------------
// Kıdem ve ihbar tazminatı
// ---------------------------------------------------------------------------

function parseDate(value: string): Date {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) throw new Error(`Geçersiz tarih: ${value}`);
  return date;
}

/** İki tarih arası takvim farkı (yıl, ay, gün) */
export function serviceLength(start: string, end: string) {
  const a = parseDate(start);
  const b = parseDate(end);
  let years = b.getUTCFullYear() - a.getUTCFullYear();
  let months = b.getUTCMonth() - a.getUTCMonth();
  let days = b.getUTCDate() - a.getUTCDate();
  if (days < 0) {
    months -= 1;
    days += new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), 0)).getUTCDate();
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  return { years, months, days };
}

/** İhbar süresi (gün): Personel Parametreleri → İhbar Tazminat Süreleri (İş K. md. 17; DİA: 0–6 ay 14 gün …) */
export function noticeDaysFor(totalMonths: number, periods: NoticePeriod[]): number {
  const row = periods.find((p) => totalMonths >= p.fromMonth && totalMonths < p.toMonth);
  return row?.days ?? 0;
}

export type SeveranceInput = {
  /** "YYYY-MM-DD" */
  startDate: string;
  /** "YYYY-MM-DD" — çıkış günü */
  endDate: string;
  /** Aylık brüt ücret */
  monthlyGross: Money;
  /** Giydirilmiş ücrete eklenecek düzenli ödemeler (yemek, yol vb.) */
  otherPayments?: Money;
  /** Çıkış ayındaki kümülatif GV matrahı (ihbarın vergi dilimi için) */
  cumulativeTaxBase: Money;
  /** Kıdemden düşülecek ücretsiz izin günleri */
  unpaidLeaveDays?: number;
  /** Elle eklenecek gün (önceki işyeri vb.) */
  extraDays?: number;
  includeSeverance?: boolean;
  includeNotice?: boolean;
  /**
   * Çıkış ayında maaşa uygulanmayıp kalan asgari ücret GV istisnası (vergi tutarı). İhbarın
   * gelir vergisinden düşülür (GİB özelgesi 13.12.2023, DMG1-103-584403).
   */
  minimumWageIncomeTaxExemption?: Money;
  /** Kalan asgari ücret DV istisnası: önce ihbarın, artarsa kıdemin damga vergisinden düşülür */
  minimumWageStampExemption?: Money;
  /** Kişinin parametreleri; verilmezse çıkış yılının GENEL tanımı */
  params?: PayrollYearParams;
};

export type SeveranceResult = {
  totalDays: number;
  years: number;
  months: number;
  days: number;
  severanceEligible: boolean;
  dressedWage: Money;
  severanceBase: Money;
  ceiling: Money;
  severanceGross: Money;
  severanceStampTax: Money;
  severanceNet: Money;
  noticeWeeks: number;
  noticeDays: number;
  noticeGross: Money;
  noticeIncomeTax: Money;
  noticeStampTax: Money;
  noticeNet: Money;
  totalNet: Money;
  /** Uygulanan asgari ücret istisnaları */
  noticeIncomeTaxExemption: Money;
  noticeStampExemption: Money;
  severanceStampExemption: Money;
};

export function calculateSeverance(input: SeveranceInput): SeveranceResult {
  const endYear = Number(input.endDate.slice(0, 4));
  const p = input.params ?? getPayrollParams(endYear, Number(input.endDate.slice(5, 7)));
  const ceilingRow = p.severanceCeilings.find(
    (row) => input.endDate >= row.from && input.endDate <= row.to,
  );
  if (!ceilingRow) throw new Error(`${input.endDate} için kıdem tavanı tanımlı değil.`);
  const ceiling = money(ceilingRow.amount);

  const msPerDay = 24 * 60 * 60 * 1000;
  const calendarDays =
    Math.round((parseDate(input.endDate).getTime() - parseDate(input.startDate).getTime()) / msPerDay) + 1;
  const totalDays = calendarDays - (input.unpaidLeaveDays ?? 0) + (input.extraDays ?? 0);
  const { years, months, days } = serviceLength(input.startDate, input.endDate);

  const dressedWage = input.monthlyGross + (input.otherPayments ?? ZERO);
  const severanceBase = min(dressedWage, ceiling);
  const severanceEligible = (input.includeSeverance ?? true) && years >= 1;
  const severanceGross = severanceEligible ? round2(ratio(severanceBase, totalDays, 365)) : ZERO;
  const stampRate = money(p.stampTaxRate);
  const severanceStampRaw = round2(mul(severanceGross, stampRate));

  const entitledNoticeDays = noticeDaysFor(years * 12 + months, p.noticePeriods);
  const includeNotice = input.includeNotice ?? true;
  const noticeDays = includeNotice ? entitledNoticeDays : 0;
  const noticeGross = round2(ratio(dressedWage, noticeDays, 30));
  const noticeIncomeTaxRaw = round2(
    incomeTaxOnCumulative(input.cumulativeTaxBase + noticeGross, p) -
      incomeTaxOnCumulative(input.cumulativeTaxBase, p),
  );
  const noticeIncomeTaxExemption = min(max(ZERO, input.minimumWageIncomeTaxExemption ?? ZERO), noticeIncomeTaxRaw);
  const noticeIncomeTax = noticeIncomeTaxRaw - noticeIncomeTaxExemption;
  // Kalan DV istisnası önce ihbara, artanı kıdeme
  const noticeStampRaw = round2(mul(noticeGross, stampRate));
  const stampLeft = max(ZERO, input.minimumWageStampExemption ?? ZERO);
  const noticeStampExemption = min(stampLeft, noticeStampRaw);
  const severanceStampExemption = min(stampLeft - noticeStampExemption, severanceStampRaw);
  const noticeStampTax = noticeStampRaw - noticeStampExemption;
  const severanceStampTax = severanceStampRaw - severanceStampExemption;

  const severanceNet = severanceGross - severanceStampTax;
  const noticeNet = noticeGross - noticeIncomeTax - noticeStampTax;
  return {
    totalDays,
    years,
    months,
    days,
    severanceEligible,
    dressedWage,
    severanceBase,
    ceiling,
    severanceGross,
    severanceStampTax,
    severanceNet,
    noticeWeeks: includeNotice ? Math.round((entitledNoticeDays / 7) * 100) / 100 : 0,
    noticeDays,
    noticeGross,
    noticeIncomeTax,
    noticeStampTax,
    noticeNet,
    totalNet: severanceNet + noticeNet,
    noticeIncomeTaxExemption,
    noticeStampExemption,
    severanceStampExemption,
  };
}
