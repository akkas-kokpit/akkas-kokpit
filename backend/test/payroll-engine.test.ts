/**
 * Bordro motoru testleri. Beklenen değerler DİA'nın 2026 demo firmasından
 * (Personel Puantaj Listesi, Ocak 2026 ve PER1030 Kıdem/İhbar fişi) alınmıştır;
 * motor bu rakamları kuruşu kuruşuna vermelidir.
 *
 * Çalıştırma: npm run test:payroll
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { formatTL, money, round2, toFixed2, ZERO } from "../src/services/payroll/money.js";
import {
  calculateMonthlyPayroll,
  calculateSeverance,
  minimumWageExemptions,
  solveGrossForNet,
  type MonthlyPayrollInput,
} from "../src/services/payroll/payroll-engine.js";
import { getPayrollParams, setParameterSets } from "../src/constants/payroll-params.js";
import { GENEL_2026 } from "./fixtures/payroll-parameters-2026.js";

// Rakamlar kodda değil, Personel Parametreleri'nde: testte 2026 GENEL tanımı yüklenir
setParameterSets([GENEL_2026]);

const january = (gross: string, besEnrolled: boolean): MonthlyPayrollInput => ({
  year: 2026,
  month: 1,
  grossEarnings: money(gross),
  cumulativeTaxBaseBefore: money(0),
  besEnrolled,
  treasuryDiscount: "none",
});

const tl = (value: bigint) => toFixed2(value);

test("para: yarım kuruş yukarı yuvarlanır, gösterim Türkçe", () => {
  assert.equal(tl(round2(money("1250.775"))), "1250.78");
  assert.equal(tl(round2(money("1250.774999"))), "1250.77");
  assert.equal(formatTL(money("401278.51")), "401.278,51");
});

test("DİA Ocak · 42.840 brüt, BES'li", () => {
  const r = calculateMonthlyPayroll(january("42840.00", true));
  assert.equal(tl(r.employeeSgk), "5997.60");
  assert.equal(tl(r.employeeUnemployment), "428.40");
  assert.equal(tl(r.minimumWageIncomeTaxExemption), "4211.33");
  assert.equal(tl(r.incomeTaxPayable), "1250.78");
  assert.equal(tl(r.stampTaxPayable), "74.46");
  assert.equal(tl(r.besDeduction), "1285.00");
  assert.equal(tl(r.netPay), "33803.77");
  assert.equal(tl(r.employerUnemployment), "856.80");
  assert.equal(tl(r.employerSgk), "9317.70");
  assert.equal(tl(r.employerCost), "53014.50");
});

test("DİA Ocak · asgari ücret", () => {
  const withBes = calculateMonthlyPayroll(january("33030.00", true));
  assert.equal(tl(withBes.incomeTaxPayable), "0.00");
  assert.equal(tl(withBes.stampTaxPayable), "0.00");
  assert.equal(tl(withBes.netPay), "27085.50");
  assert.equal(tl(withBes.employerCost), "40874.63");

  const noBes = calculateMonthlyPayroll(january("33030.00", false));
  assert.equal(tl(noBes.netPay), "28075.50");

  const withDiscount = calculateMonthlyPayroll({ ...january("33030.00", false), treasuryDiscount: "standard" });
  assert.equal(tl(withDiscount.employerCost), "40214.03");
  const manufacturing = calculateMonthlyPayroll({ ...january("33030.00", false), treasuryDiscount: "manufacturing" });
  assert.equal(tl(manufacturing.employerCost), "39223.13");
});

test("DİA Ocak · diğer satırlar", () => {
  const cases: [string, boolean, string, string, string, string][] = [
    // brüt, BES, ödenecek GV, ödenecek DV, net, işveren maliyeti
    ["73150.00", false, "5115.30", "304.51", "56757.69", "90523.13"],
    ["36000.00", false, "378.68", "22.54", "30198.79", "44550.00"],
    ["36000.00", true, "378.68", "22.54", "29118.79", "44550.00"],
    ["56689.92", true, "3016.64", "179.58", "43290.21", "70153.78"],
    ["38400.00", true, "684.68", "40.76", "30762.57", "47520.00"],
    ["39960.00", true, "883.58", "52.60", "31831.83", "49450.50"],
  ];
  for (const [gross, bes, gv, dv, net, cost] of cases) {
    const r = calculateMonthlyPayroll(january(gross, bes));
    assert.equal(tl(r.incomeTaxPayable), gv, `${gross} GV`);
    assert.equal(tl(r.stampTaxPayable), dv, `${gross} DV`);
    assert.equal(tl(r.netPay), net, `${gross} net`);
    assert.equal(tl(r.employerCost), cost, `${gross} maliyet`);
  }
});

test("DİA Ocak · netten brüte", () => {
  const base = { year: 2026, month: 1, cumulativeTaxBaseBefore: money(0), treasuryDiscount: "none" as const };
  const withBes = solveGrossForNet(money("34000.00"), { ...base, besEnrolled: true });
  assert.equal(tl(withBes.grossEarnings), "41317.06");
  assert.equal(tl(withBes.netPay), "32761.00");

  const noBes = solveGrossForNet(money("34000.00"), { ...base, besEnrolled: false });
  assert.equal(tl(noBes.grossEarnings), "41317.06");
  assert.equal(tl(noBes.netPay), "34000.00");

  const r = solveGrossForNet(money("32000.00"), { ...base, besEnrolled: true });
  assert.equal(tl(r.netBeforeBes), "32000.00");
});

test("Aralık · kümülatif %27 diliminde fazla mesaili personel", () => {
  const r = calculateMonthlyPayroll({
    year: 2026,
    month: 12,
    grossEarnings: money("46800.00"),
    cumulativeTaxBaseBefore: money("420750.00"),
    besEnrolled: false,
    treasuryDiscount: "standard",
  });
  assert.equal(tl(r.incomeTaxCalculated), "10740.60");
  assert.equal(tl(r.minimumWageIncomeTaxExemption), "5615.10");
  assert.equal(tl(r.incomeTaxPayable), "5125.50");
  assert.equal(tl(r.stampTaxPayable), "104.51");
  assert.equal(tl(r.netPay), "34549.99");
  assert.equal(tl(r.employerCost), "56979.00");
  assert.equal(tl(r.cumulativeTaxBaseAfter), "460530.00");
});

test("Eksik gün: 3 gün rapor, asgari ücret", () => {
  const r = calculateMonthlyPayroll({
    year: 2026,
    month: 12,
    grossEarnings: money("29727.00"),
    premiumDays: 27,
    cumulativeTaxBaseBefore: money("308830.50"),
    besEnrolled: false,
    treasuryDiscount: "standard",
  });
  assert.equal(tl(r.sgkBase), "29727.00");
  assert.equal(tl(r.incomeTaxPayable), "0.00");
  assert.equal(tl(r.netPay), "25267.95");
});

test("DİA PER1030 · kıdem ve ihbar tazminatı", () => {
  const r = calculateSeverance({
    startDate: "2021-07-15",
    endDate: "2026-02-13",
    monthlyGross: money("36000.00"),
    cumulativeTaxBase: money("30600.00"),
  });
  assert.equal(r.totalDays, 1675);
  assert.equal(r.noticeDays, 56);
  assert.equal(tl(r.severanceGross), "165205.48");
  assert.equal(tl(r.severanceStampTax), "1253.91");
  assert.equal(tl(r.severanceNet), "163951.57");
  assert.equal(tl(r.noticeGross), "67200.00");
  assert.equal(tl(r.noticeIncomeTax), "10080.00");
  assert.equal(tl(r.noticeStampTax), "510.05");
  assert.equal(tl(r.noticeNet), "56609.95");
  assert.equal(tl(r.totalNet), "220561.52");
});

test("Kıdem: tavan ve bir yıldan kısa hizmet", () => {
  const capped = calculateSeverance({
    startDate: "2015-04-06",
    endDate: "2026-12-31",
    monthlyGross: money("80050.00"),
    cumulativeTaxBase: money("0"),
  });
  assert.equal(tl(capped.severanceBase), "73729.87");

  const short = calculateSeverance({
    startDate: "2026-04-20",
    endDate: "2026-12-31",
    monthlyGross: money("33030.00"),
    cumulativeTaxBase: money("0"),
  });
  assert.equal(short.severanceEligible, false);
  assert.equal(tl(short.severanceGross), "0.00");
  assert.equal(short.noticeWeeks, 4);
});

test("Emekli çalışan (SGDP) · 50.000 brüt", () => {
  // SGDP: işçi %7,5, işveren %22,5 + kısa vadeli %2,25; işsizlik ve Hazine indirimi yok
  const r = calculateMonthlyPayroll({ ...january("50000.00", false), treasuryDiscount: "standard", sgdp: true });
  assert.equal(tl(r.employeeSgk), "3750.00");
  assert.equal(tl(r.employeeUnemployment), "0.00");
  assert.equal(tl(r.incomeTaxBase), "46250.00");
  assert.equal(tl(r.minimumWageIncomeTaxExemption), "4211.33");
  assert.equal(tl(r.stampTaxPayable), "128.80");
  assert.equal(tl(r.employerSgk), "12375.00");
  assert.equal(tl(r.employerUnemployment), "0.00");
  assert.equal(tl(r.treasuryDiscount), "0.00");
  assert.equal(tl(r.employerCost), "62375.00");
  // Net, yuvarlanmamış vergilerden bulunur: yuvarlanmış kalemlerle en fazla 1 kuruş fark
  const diff = r.netPay - (r.grossEarnings - r.employeeSgk - r.incomeTaxPayable - r.stampTaxPayable);
  assert.ok(diff <= money("0.01") && diff >= -money("0.01"));

  // Aynı brüt, normal sigortalı: %14 + %1 kesilir, Hazine indirimi düşer
  const normal = calculateMonthlyPayroll({ ...january("50000.00", false), treasuryDiscount: "standard" });
  assert.equal(tl(normal.employeeSgk), "7000.00");
  assert.equal(tl(normal.employeeUnemployment), "500.00");
  assert.equal(tl(normal.treasuryDiscount), "1000.00");
  assert.ok(r.netPay > normal.netPay);
});

test("çırak / stajyer (3308): SGK yok, asgari ücrete kadar vergi yok, net = brüt", () => {
  const r = calculateMonthlyPayroll({
    year: 2026, month: 3, grossEarnings: money("8422.65"), cumulativeTaxBaseBefore: ZERO,
    besEnrolled: true, trainee: true,
  });
  for (const key of ["sgkBase", "employeeSgk", "employeeUnemployment", "incomeTaxPayable", "stampTaxPayable",
    "besDeduction", "employerSgk", "employerUnemployment", "treasuryDiscount"] as const) {
    assert.equal(r[key], ZERO, key);
  }
  assert.equal(r.netPay, money("8422.65"));
  assert.equal(r.employerCost, money("8422.65"));
});

test("çırak / stajyer: brüt asgari ücreti aşarsa vergi normal hesaplanır", () => {
  const r = calculateMonthlyPayroll({
    year: 2026, month: 1, grossEarnings: money("40000"), cumulativeTaxBaseBefore: ZERO,
    besEnrolled: false, trainee: true,
  });
  assert.equal(r.employeeSgk, ZERO);
  assert.ok(r.incomeTaxPayable > ZERO);
  assert.ok(r.stampTaxPayable > ZERO);
});

test("çırak / stajyer: netten brüte, asgari ücretin altında brüt = net", () => {
  const r = solveGrossForNet(money("8422.65"), {
    year: 2026, month: 1, cumulativeTaxBaseBefore: ZERO, besEnrolled: false, trainee: true,
  });
  assert.equal(r.grossEarnings, money("8422.65"));
});

test("06111: hazine indiriminden sonra kalan işveren SGK hissesinin tamamı teşvik", () => {
  const r = calculateMonthlyPayroll({
    year: 2026, month: 3, grossEarnings: money("50000"), cumulativeTaxBaseBefore: ZERO, besEnrolled: false,
    incentive: "06111",
  });
  assert.equal(r.incentiveCode, "06111");
  assert.equal(r.incentiveDiscount, r.employerSgk - r.treasuryDiscount);
  // işverene yalnız işsizlik payı kalır
  assert.equal(r.employerCost, r.grossEarnings + r.employerUnemployment);
});

test("14857: alt sınır (asgari) üzerinden; yüksek ücrette sınırlı, asgari ücrette kalanın tamamı", () => {
  const high = calculateMonthlyPayroll({
    year: 2026, month: 3, grossEarnings: money("60000"), cumulativeTaxBaseBefore: ZERO, besEnrolled: false,
    incentive: "14857",
  });
  // 33.030 × (%21,75 − %2) = 6.523,43
  assert.equal(toFixed2(high.incentiveDiscount), "6523.43");
  assert.ok(high.incentiveDiscount < high.employerSgk - high.treasuryDiscount);

  const low = calculateMonthlyPayroll({
    year: 2026, month: 3, grossEarnings: money("33030"), cumulativeTaxBaseBefore: ZERO, besEnrolled: false,
    incentive: "14857",
  });
  assert.equal(low.incentiveDiscount, low.employerSgk - low.treasuryDiscount);

  const half = calculateMonthlyPayroll({
    year: 2026, month: 3, grossEarnings: money("30000"), premiumDays: 15, cumulativeTaxBaseBefore: ZERO, besEnrolled: false,
    incentive: "14857",
  });
  // 15 gün: alt sınır 16.515 × %19,75 = 3.261,71
  assert.equal(toFixed2(half.incentiveDiscount), "3261.71");
});

test("teşvik: bilinmeyen kod, emekli ve stajyerde uygulanmaz; işçi kesintileri değişmez", () => {
  const base = { year: 2026, month: 3, grossEarnings: money("40000"), cumulativeTaxBaseBefore: ZERO, besEnrolled: false };
  const none = calculateMonthlyPayroll(base);
  const other = calculateMonthlyPayroll({ ...base, incentive: "17103" });
  const retired = calculateMonthlyPayroll({ ...base, incentive: "06111", sgdp: true });
  const withIncentive = calculateMonthlyPayroll({ ...base, incentive: "06111" });
  assert.equal(other.incentiveDiscount, ZERO);
  assert.equal(other.incentiveCode, null);
  assert.equal(retired.incentiveDiscount, ZERO);
  assert.equal(withIncentive.netPay, none.netPay);
  assert.equal(withIncentive.employeeSgk, none.employeeSgk);
});

test("Kıdem-İhbar: çıkış ayında kalan asgari ücret istisnası (GİB özelgesi 13.12.2023)", () => {
  const base = {
    startDate: "2021-07-15",
    endDate: "2026-02-13",
    monthlyGross: money("36000.00"),
    cumulativeTaxBase: money("30600.00"),
  };
  const plain = calculateSeverance(base);
  assert.equal(tl(plain.noticeIncomeTaxExemption), "0.00");

  // Şubat'ta 13 günlük maaşa hiç istisna uygulanmamış olsun: tamamı ihbara
  const left = minimumWageExemptions(getPayrollParams(2026, 2), 2, 13);
  const r = calculateSeverance({ ...base, minimumWageIncomeTaxExemption: left.incomeTax, minimumWageStampExemption: left.stamp });
  assert.equal(tl(r.noticeIncomeTaxExemption), tl(left.incomeTax));
  assert.equal(tl(r.noticeIncomeTax + r.noticeIncomeTaxExemption), tl(plain.noticeIncomeTax));
  assert.equal(tl(r.noticeStampExemption), tl(left.stamp));
  assert.equal(tl(r.noticeStampTax + r.noticeStampExemption), tl(plain.noticeStampTax));
  assert.equal(tl(r.severanceStampExemption), "0.00");
  assert.equal(tl(r.totalNet - plain.totalNet), tl(left.incomeTax + left.stamp));

  // DV istisnası ihbarın damgasını aşarsa artanı kıdeme
  const over = calculateSeverance({ ...base, minimumWageStampExemption: money("1000.00") });
  assert.equal(tl(over.noticeStampExemption), tl(plain.noticeStampTax));
  assert.equal(tl(over.severanceStampExemption), tl(money("1000.00") - plain.noticeStampTax));

  // İstisna vergiyi aşamaz
  const huge = calculateSeverance({ ...base, minimumWageIncomeTaxExemption: money("999999.00") });
  assert.equal(tl(huge.noticeIncomeTax), "0.00");
});

test("Asgari ücret istisnası: bordrodaki aylık istisnayla aynı", () => {
  const slip = calculateMonthlyPayroll(january("33030.00", false));
  const ex = minimumWageExemptions(getPayrollParams(2026, 1), 1, 30);
  assert.equal(tl(slip.minimumWageIncomeTaxExemption), tl(ex.incomeTax));
  assert.equal(tl(slip.minimumWageStampExemption), tl(ex.stamp));
});
