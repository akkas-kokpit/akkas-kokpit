import { test } from "node:test";
import assert from "node:assert/strict";

import { toYearParams } from "../src/constants/payroll-params.js";
import { money } from "../src/services/payroll/money.js";
import { extraItems } from "../src/services/payroll/payroll.service.js";
import { GENEL_2026 } from "./fixtures/payroll-parameters-2026.js";

const sheet = {
  overtimeMinutes: 600, // 10 saat
  overtime2Minutes: 0,
  nightWorkMinutes: 120,
  weekendWorkMinutes: 450, // 7,5 saat
  holidayWorkDays: 1,
  employerPaidSickDays: 2,
  lateDeductionMinutes: 90,
};
const gross = money("45000");

test("2026 GENEL: eski sabitlerle aynı sonuç (30 gün × 7,5 saat = 225)", () => {
  const e = extraItems(gross, sheet, toYearParams(GENEL_2026, 1));
  // saat ücreti 200 TL
  assert.equal(e.overtimePay, money("3000")); // 10 × 200 × 1,5
  assert.equal(e.nightWorkPay, money("600")); // 2 × 200 × 1,5
  assert.equal(e.weekendPay, money("2250")); // 7,5 × 200 × (2,5 − 1)
  assert.equal(e.holidayPay, money("1500")); // 1 gün × 1500 × (2 − 1)
  assert.equal(e.employerSickPay, money("3000")); // 2 × 1500
  assert.equal(e.lateDeduction, money("300")); // 1,5 × 200
});

test("parametre değişince puantaj tutarları da değişir", () => {
  const set = structuredClone(GENEL_2026);
  set.values.dailyWorkHours = "8"; // saat ücreti 45000 / 240 = 187,50
  set.values.overtime1Factor = "2";
  set.values.holidayOvertimeFactor = "3";
  const e = extraItems(gross, sheet, toYearParams(set, 1));
  assert.equal(e.overtimePay, money("3750")); // 10 × 187,5 × 2
  assert.equal(e.holidayPay, money("3000")); // 1 × 1500 × (3 − 1)
  assert.equal(e.lateDeduction, money("281.25")); // 1,5 × 187,5
});

test("boş girilen değerlerde DİA varsayılanı", () => {
  const set = structuredClone(GENEL_2026);
  set.values.dailyWorkHours = "";
  set.values.monthDays = "0";
  const p = toYearParams(set, 1);
  assert.equal(p.timesheet.dailyWorkHours, "7.5");
  assert.equal(p.timesheet.monthDays, "30");
});
