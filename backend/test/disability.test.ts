import { test } from "node:test";
import assert from "node:assert/strict";

import { setParameterSets } from "../src/constants/payroll-params.js";
import { money, toFixed2, ZERO } from "../src/services/payroll/money.js";
import { calculateMonthlyPayroll } from "../src/services/payroll/payroll-engine.js";
import { disabilityDegreeOf, disabilityDegrees } from "../src/services/payroll/payroll.service.js";
import { provinceCodeOf, provinceName, requiredDisabled } from "../src/services/payroll/payroll-disability.service.js";
import { GENEL_2026 } from "./fixtures/payroll-parameters-2026.js";

setParameterSets([GENEL_2026]);

test("derece rapordaki orandan: ≥80 1., 60–79 2., 40–59 3., altı yok", () => {
  assert.equal(disabilityDegreeOf(85), 1);
  assert.equal(disabilityDegreeOf(80), 1);
  assert.equal(disabilityDegreeOf(79), 2);
  assert.equal(disabilityDegreeOf(60), 2);
  assert.equal(disabilityDegreeOf(40), 3);
  assert.equal(disabilityDegreeOf(39), 0);
  assert.equal(disabilityDegreeOf(null), 0);
});

test("indirim: oran ücret kartındaki dereceden önce gelir; kapalıysa ya da rapor bittiyse uygulanmaz", () => {
  const info = (over: object) => ({ apply: true, rate: null, reportUntil: null, dependentDegree: 0, ...over });
  assert.deepEqual(disabilityDegrees(3, info({ rate: 82 }), 2026, 5), { own: 1, dependent: 0 });
  assert.deepEqual(disabilityDegrees(2, undefined, 2026, 5), { own: 2, dependent: 0 });
  assert.deepEqual(disabilityDegrees(2, info({ apply: false, dependentDegree: 1 }), 2026, 5), { own: 0, dependent: 0 });
  // Rapor 30 Nisan'da bitti: Mayıs'ta yok, Nisan'da var
  const until = new Date(Date.UTC(2026, 3, 30));
  assert.equal(disabilityDegrees(2, info({ reportUntil: until }), 2026, 5).own, 0);
  assert.equal(disabilityDegrees(2, info({ reportUntil: until }), 2026, 4).own, 2);
  assert.deepEqual(disabilityDegrees(0, info({ dependentDegree: 2 }), 2026, 5), { own: 0, dependent: 2 });
});

test("bakmakla yükümlü engelli yakın: indirimi çalışanınkine eklenir (2026: 12.000 / 7.000 / 3.000)", () => {
  const base = { year: 2026, month: 3, grossEarnings: money("60000"), cumulativeTaxBaseBefore: ZERO, besEnrolled: false };
  assert.equal(calculateMonthlyPayroll({ ...base, disabilityDegree: 2 }).disabilityDeduction, money("7000"));
  assert.equal(calculateMonthlyPayroll({ ...base, dependentDisabilityDegree: 3 }).disabilityDeduction, money("3000"));
  assert.equal(
    calculateMonthlyPayroll({ ...base, disabilityDegree: 1, dependentDisabilityDegree: 3 }).disabilityDeduction,
    money("15000"),
  );
});

test("kontenjan: 50 işçiden itibaren %3, yarım ve üzeri tama", () => {
  assert.equal(requiredDisabled(49), 0);
  assert.equal(requiredDisabled(50), 2);
  assert.equal(requiredDisabled(60), 2);
  assert.equal(requiredDisabled(83), 2);
  assert.equal(requiredDisabled(84), 3);
  assert.equal(requiredDisabled(140), 4);
  // Parametreden: %4, 30 işçi eşiği
  assert.equal(requiredDisabled(29, { percent: 4, threshold: 30 }), 0);
  assert.equal(requiredDisabled(40, { percent: 4, threshold: 30 }), 2);
});

test("sicil numarasından il", () => {
  // mahiyet 2 + işkolu 4771 + 01 + 01 + sıra 0123456 + il 034 + ilçe 01 (+ kontrol, aracı)
  assert.equal(provinceCodeOf("247710101012345603401"), "034");
  assert.equal(provinceCodeOf("24771010101234560340199000"), "034");
  assert.equal(provinceName("034"), "İstanbul");
  assert.equal(provinceName("006"), "Ankara");
  assert.equal(provinceCodeOf("123"), null);
});

test("yardım muafiyetleri Personel Parametreleri'nden", async () => {
  const { aidExemptions } = await import("../src/services/payroll/payroll.service.js");
  const { getPayrollParams } = await import("../src/constants/payroll-params.js");
  const p = getPayrollParams(2026, 5);
  const m = (v: string) => money(v);
  // Yemek 30 gün × 300 = 9.000 muaf; 10.000 verilirse 1.000 SGK ve vergiye girer
  const meal = aidExemptions([{ kind: "MEAL", amount: m("10000") }], p, 30, 0);
  assert.equal(toFixed2(meal.sgkExcluded), "9000.00");
  assert.equal(toFixed2(meal.taxExcluded), "9000.00");
  // Çocuk: 3 çocuk (hepsi 6 yaş üstü) → en çok 2 × 660,60 SGK, 2 × 393,88 GV muaf
  const child = aidExemptions([{ kind: "CHILD", amount: m("2000") }], p, 30, 3);
  assert.equal(toFixed2(child.sgkExcluded), "1321.20");
  assert.equal(toFixed2(child.taxExcluded), "787.76");
  assert.equal(toFixed2(child.stampExcluded), "0.00");
  // Biri 0-6 yaş: 787,76 + 393,88
  const young = aidExemptions([{ kind: "CHILD", amount: m("2000") }], p, 30, { count: 2, underSix: 1 });
  assert.equal(toFixed2(young.taxExcluded), "1181.64");
  // Kreş: 1 çocuk, 20.000 → SGK'ya tabi değil, GV 16.515'e kadar muaf
  const kres = aidExemptions([{ kind: "KRES", amount: m("20000") }], p, 30, { count: 1, underSix: 1 });
  assert.equal(toFixed2(kres.sgkExcluded), "20000.00");
  assert.equal(toFixed2(kres.taxExcluded), "16515.00");
  // Yemek fiilen çalışılan güne göre: 22 gün × 300 = 6.600
  const meal22 = aidExemptions([{ kind: "MEAL", amount: m("9000") }], p, 22, 0);
  assert.equal(toFixed2(meal22.taxExcluded), "6600.00");
  // Aile: 3.303 SGK muaf
  const family = aidExemptions([{ kind: "FAMILY", amount: m("2000") }], p, 30, 0);
  assert.equal(toFixed2(family.sgkExcluded), "2000.00");
});

test("muafiyet kısmı matrahlara girmez", () => {
  const base = { year: 2026, month: 5, cumulativeTaxBaseBefore: money("0"), besEnrolled: false };
  const plain = calculateMonthlyPayroll({ ...base, grossEarnings: money("50000") });
  const withAid = calculateMonthlyPayroll({ ...base, grossEarnings: money("59000"), sgkExcluded: money("9000"), taxExcluded: money("9000"), stampExcluded: money("9000") });
  assert.equal(toFixed2(withAid.sgkBase), toFixed2(plain.sgkBase));
  assert.equal(toFixed2(withAid.incomeTaxPayable), toFixed2(plain.incomeTaxPayable));
  assert.equal(toFixed2(withAid.netPay - plain.netPay), "9000.00");
});

test("14857 teşviki rapor bitince durur", async () => {
  const { incentiveFor, isDisabledInMonth } = await import("../src/services/payroll/payroll.service.js");
  const info = (until: string | null, apply = true) => ({ apply, rate: 65, reportUntil: until ? new Date(until) : null, dependentDegree: 0 });
  assert.equal(isDisabledInMonth(0, info(null), 2026, 5), true);
  assert.equal(isDisabledInMonth(0, info("2026-05-20"), 2026, 5), true); // ay içinde biten rapor: o ay geçerli
  assert.equal(isDisabledInMonth(0, info("2026-04-30"), 2026, 5), false);
  assert.equal(isDisabledInMonth(0, info(null, false), 2026, 5), true); // indirim kapalı olsa da engelli
  assert.equal(isDisabledInMonth(0, undefined, 2026, 5), false);
  assert.equal(isDisabledInMonth(2, undefined, 2026, 5), true);
  assert.equal(incentiveFor("14857", false), null);
  assert.equal(incentiveFor("14857", true), "14857");
  assert.equal(incentiveFor("06111", false), "06111");
});

test("çocuk yaşı: ay başında 6 yaşını doldurmamış", async () => {
  const { childInfoOf } = await import("../src/services/payroll/payroll.service.js");
  const d = (v: string) => new Date(v);
  assert.deepEqual(childInfoOf(0, [d("2021-03-10"), d("2018-01-01")], 2026, 5), { count: 2, underSix: 1 });
  assert.deepEqual(childInfoOf(0, [d("2020-04-30")], 2026, 5), { count: 1, underSix: 0 }); // 6 yaşını doldurdu
  assert.deepEqual(childInfoOf(3, [d("2025-01-01"), null], 2026, 5), { count: 3, underSix: 1 }); // doğum tarihi yoksa 6 üstü sayılır
});
