/**
 * Personel Parametreleri testleri: ekrandaki tanım (DİA PER3001) motorun biçimine doğru
 * çevriliyor mu, kişiye en özel tanım seçiliyor mu, ihbar süreleri tablodan mı geliyor.
 *
 * Çalıştırma: node --import tsx --test test/payroll-parameters.test.ts
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { findParameterSet, getPayrollParams, hasPayrollParams, setParameterSets, type ParameterSet } from "../src/constants/payroll-params.js";
import { money, toFixed2 } from "../src/services/payroll/money.js";
import { calculateSeverance } from "../src/services/payroll/payroll-engine.js";
import { GENEL_2026 } from "./fixtures/payroll-parameters-2026.js";

test("2026 GENEL tanımı, koddan kaldırılan eski sabitlerle aynı", () => {
  setParameterSets([GENEL_2026]);
  const p = getPayrollParams(2026, 1);
  assert.equal(p.minimumWageGross, "33030.00");
  assert.equal(p.sgkDailyFloor, "1101.00");
  assert.equal(p.sgkDailyCeiling, "9909.00");
  assert.equal(p.employeeSgkRate, "0.14");
  assert.equal(p.employerSgkRate, "0.2175");
  assert.equal(p.employeeUnemploymentRate, "0.01");
  assert.equal(p.employerUnemploymentRate, "0.02");
  assert.equal(p.sgdpEmployeeRate, "0.075");
  assert.equal(p.sgdpEmployerRate, "0.2475");
  assert.equal(p.stampTaxRate, "0.00759");
  assert.equal(p.minimumWageStampExemption, "250.70");
  assert.equal(p.besRate, "0.03");
  assert.deepEqual(p.incomeTaxBrackets.map((b) => [b.upTo, b.rate]), [["190000", "0.15"], ["400000", "0.2"], ["1500000", "0.27"], ["5300000", "0.35"], [null, "0.4"]]);
  assert.deepEqual(p.severanceCeilings.map((c) => c.amount), ["64948.77", "73729.87"]);
});

test("DİA PER1030 kıdem/ihbar örneği parametrelerle aynı sonucu verir", () => {
  setParameterSets([GENEL_2026]);
  const r = calculateSeverance({ startDate: "2021-07-15", endDate: "2026-02-13", monthlyGross: money("36000"), cumulativeTaxBase: money("30600") });
  assert.equal(toFixed2(r.severanceNet), "163951.57");
  assert.equal(r.noticeDays, 56);
  assert.equal(toFixed2(r.noticeNet), "56609.95");
});

test("İhbar süresi İhbar Tazminat Süreleri tablosundan gelir", () => {
  const custom: ParameterSet = { ...GENEL_2026, notice: [{ fromMonth: 0, toMonth: 6, days: 21 }, ...GENEL_2026.notice.slice(1)] };
  setParameterSets([custom]);
  const r = calculateSeverance({ startDate: "2026-01-01", endDate: "2026-04-30", monthlyGross: money("30000"), cumulativeTaxBase: money("0") });
  assert.equal(r.noticeDays, 21);
});

test("Kişiye en özel aktif tanım seçilir; pasif ve başka firmanınki seçilmez", () => {
  const osgb: ParameterSet = { ...GENEL_2026, id: 2, companyId: 7 };
  const osgbMerkez: ParameterSet = { ...GENEL_2026, id: 3, companyId: 7, workplaceId: 11 };
  const passive: ParameterSet = { ...GENEL_2026, id: 4, companyId: 7, workplaceId: 11, department: "IT", isActive: false };
  setParameterSets([GENEL_2026, osgb, osgbMerkez, passive]);
  assert.equal(findParameterSet(2026, null)?.id, 1);
  assert.equal(findParameterSet(2026, { companyId: 9 })?.id, 1);
  assert.equal(findParameterSet(2026, { companyId: 7 })?.id, 2);
  assert.equal(findParameterSet(2026, { companyId: 7, workplaceId: 11 })?.id, 3);
  assert.equal(findParameterSet(2026, { companyId: 7, workplaceId: 11, department: "IT" })?.id, 3);
});

test("Tanımı olmayan yıl için hesap yapılmaz", () => {
  setParameterSets([GENEL_2026]);
  assert.equal(hasPayrollParams(2027), false);
  assert.throws(() => getPayrollParams(2027, 1), /2027 yılı bordro parametreleri tanımlı değil/);
});

test("Temmuz-Aralık değerleri 7. aydan itibaren kullanılır", () => {
  setParameterSets([{ ...GENEL_2026, values: { ...GENEL_2026.values, minimumWageH2: "36000.00", sgkCeilingH2: "324000.00" } }]);
  assert.equal(getPayrollParams(2026, 6).minimumWageGross, "33030.00");
  assert.equal(getPayrollParams(2026, 7).minimumWageGross, "36000.00");
  assert.equal(getPayrollParams(2026, 7).sgkDailyCeiling, "10800.00");
});
