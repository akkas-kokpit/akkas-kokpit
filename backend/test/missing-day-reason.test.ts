import { test } from "node:test";
import assert from "node:assert/strict";

import { suggestMissingDayReason } from "../src/services/payroll/payroll.service.js";

const sheet = (sickDays: number, unpaidLeaveDays: number, absentDays: number) => ({ sickDays, unpaidLeaveDays, absentDays });

test("eksik gün nedeni: kısmi sürelide çalışılmayan gün 06, diğerlerinde 15", () => {
  assert.equal(suggestMissingDayReason(sheet(0, 0, 4)), "15");
  assert.equal(suggestMissingDayReason(sheet(0, 0, 4), true), "06");
});

test("eksik gün nedeni: rapor, ücretsiz izin ve birden fazla neden kısmi süreliden etkilenmez", () => {
  assert.equal(suggestMissingDayReason(sheet(2, 0, 0), true), "01");
  assert.equal(suggestMissingDayReason(sheet(0, 3, 0), true), "21");
  assert.equal(suggestMissingDayReason(sheet(1, 0, 4), true), "12");
  assert.equal(suggestMissingDayReason(sheet(0, 0, 0), true), null);
});
