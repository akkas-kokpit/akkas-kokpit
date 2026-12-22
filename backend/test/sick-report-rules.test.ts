import assert from "node:assert/strict";
import { test } from "node:test";

import {
  approvalDeadline,
  approvalRequired,
  canApproveOn,
  deadlineState,
  reportDays,
} from "../src/services/payroll/sick-report-rules.js";

test("gün sayısı: başlangıç ve bitiş dahil", () => {
  assert.equal(reportDays("2026-12-01", "2026-12-01"), 1);
  assert.equal(reportDays("2026-12-01", "2026-12-03"), 3);
  assert.equal(reportDays("2026-12-30", "2027-01-02"), 4);
});

test("hastalıkta 2 gün ve kısası bildirim istemez; diğer vakalar 1 günde de ister", () => {
  assert.equal(approvalRequired("HASTALIK", 1), false);
  assert.equal(approvalRequired("HASTALIK", 2), false);
  assert.equal(approvalRequired("HASTALIK", 3), true);
  assert.equal(approvalRequired("IS_KAZASI", 1), true);
  assert.equal(approvalRequired("MESLEK_HASTALIGI", 1), true);
  assert.equal(approvalRequired("ANALIK", 1), true);
});

test("son gün: bitiş ayını izleyen ayın 26'sı", () => {
  assert.equal(approvalDeadline("2026-12-15"), "2027-01-26"); // salı
  assert.equal(approvalDeadline("2026-12-31"), "2027-01-26");
});

test("son gün hafta sonuna denk gelirse pazartesiye kayar", () => {
  assert.equal(approvalDeadline("2026-11-10"), "2026-12-28"); // 26 Aralık 2026 cumartesi
});

test("yarım günlük arife iş günü sayılır", () => {
  assert.equal(approvalDeadline("2026-04-20"), "2026-05-26"); // Kurban Bayramı arifesi
});

test("onay ancak rapor bittikten sonra", () => {
  assert.equal(canApproveOn("2026-12-22", "2026-12-22"), false);
  assert.equal(canApproveOn("2026-12-21", "2026-12-22"), true);
});

test("durum: sürüyor, süre var, yaklaştı, geçti, gerekmez", () => {
  const r = (caseType: string, startDate: string, endDate: string, today: string) => deadlineState({ caseType, startDate, endDate, today });
  assert.equal(r("HASTALIK", "2026-12-20", "2026-12-25", "2026-12-22"), "WAITING");
  assert.equal(r("HASTALIK", "2026-12-10", "2026-12-15", "2026-12-22"), "OK");
  assert.equal(r("HASTALIK", "2026-12-10", "2026-12-15", "2027-01-19"), "SOON"); // 7 gün kaldı
  assert.equal(r("HASTALIK", "2026-12-10", "2026-12-15", "2027-01-27"), "OVERDUE");
  assert.equal(r("HASTALIK", "2026-12-10", "2026-12-11", "2027-02-01"), "NOT_REQUIRED");
});
