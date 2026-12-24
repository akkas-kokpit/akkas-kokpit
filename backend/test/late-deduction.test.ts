import { test } from "node:test";
import assert from "node:assert/strict";
import { lateDeductionFor } from "../src/services/payroll/payroll-timesheet.service.js";

const TARGET = 520; // 8 sa 40 dk
const net = (minutes: number) => minutes * 60;

test("geç kalmadıysa kesinti yok", () => {
  assert.equal(lateDeductionFor(0, TARGET, net(400), false), 0);
});

test("geç kaldı ama akşam tamamladı: kesinti yok", () => {
  assert.equal(lateDeductionFor(20, TARGET, net(520), false), 0);
  assert.equal(lateDeductionFor(20, TARGET, net(530), false), 0);
});

test("geç kaldı, kısmen telafi etti: eksik kalan kadar", () => {
  assert.equal(lateDeductionFor(20, TARGET, net(512), false), 8);
});

test("geç kaldı ve erken de çıktı: en fazla geç kaldığı kadar", () => {
  assert.equal(lateDeductionFor(20, TARGET, net(460), false), 20);
});

test("bugün sayılmaz", () => {
  assert.equal(lateDeductionFor(20, TARGET, net(100), true), 0);
});

test("saatlik izinli gün: hedef izne göre düşer", () => {
  assert.equal(lateDeductionFor(15, 400, net(395), false), 5);
});
