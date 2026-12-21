import assert from "node:assert/strict";
import { test } from "node:test";

import { garnishmentLines, parseRatio, type GarnishmentFile } from "../src/services/payroll/garnishment-rules.js";
import { money, toFixed2, ZERO } from "../src/services/payroll/money.js";

const file = (over: Partial<GarnishmentFile> & { id: number }): GarnishmentFile => ({
  type: "ICRA",
  sequence: 1,
  date: new Date(Date.UTC(2026, 0, 10)),
  endDate: null,
  monthlyAmount: ZERO,
  ratio: "1/4",
  ...over,
});
const run = (files: GarnishmentFile[], remaining: Record<number, string>, net: string, available = net, month = 2) =>
  garnishmentLines(files, new Map(Object.entries(remaining).map(([k, v]) => [Number(k), money(v)])), 2026, month, money(net), money(available))
    .map((line) => [line.garnishmentId, toFixed2(line.amount)]);

test("oran: 1/4, %25, 0,25", () => {
  assert.deepEqual(parseRatio("1/4"), [1, 4]);
  assert.deepEqual(parseRatio("%25"), [2500, 10000]);
  assert.deepEqual(parseRatio("0,25"), [25, 100]);
  assert.equal(parseRatio("abc"), null);
  assert.equal(parseRatio("5/4"), null);
});

test("icra: netin dörtte biri, kalan borçla sınırlı", () => {
  assert.deepEqual(run([file({ id: 1 })], { 1: "85000" }, "40000"), [[1, "10000.00"]]);
  assert.deepEqual(run([file({ id: 1 })], { 1: "3000" }, "40000"), [[1, "3000.00"]]);
});

test("icra: aylık tutar girilmişse o kadar, oranı aşmadan", () => {
  assert.deepEqual(run([file({ id: 1, monthlyAmount: money("9000") })], { 1: "85000" }, "40000"), [[1, "9000.00"]]);
  assert.deepEqual(run([file({ id: 1, monthlyAmount: money("12000") })], { 1: "85000" }, "40000"), [[1, "10000.00"]]);
});

test("sıra haczi: ilk dosya bitince kalan pay sıradakine geçer", () => {
  const files = [file({ id: 1 }), file({ id: 2, sequence: 2 })];
  assert.deepEqual(run(files, { 1: "85000", 2: "5000" }, "40000"), [[1, "10000.00"]]);
  assert.deepEqual(run(files, { 1: "4000", 2: "50000" }, "40000"), [[1, "4000.00"], [2, "6000.00"]]);
});

test("nafaka önce ve oran sınırı yok; icra ayrıca kesilir", () => {
  const files = [file({ id: 1 }), file({ id: 2, type: "NAFAKA", monthlyAmount: money("15000"), ratio: "" })];
  assert.deepEqual(run(files, { 1: "85000", 2: "999999" }, "40000"), [[2, "15000.00"], [1, "10000.00"]]);
});

test("ödenecek tutarı aşmaz; başlamamış ve kapanmış dosya kesilmez", () => {
  assert.deepEqual(run([file({ id: 1 })], { 1: "85000" }, "40000", "6000"), [[1, "6000.00"]]);
  assert.deepEqual(run([file({ id: 1, date: new Date(Date.UTC(2026, 2, 1)) })], { 1: "85000" }, "40000"), []);
  assert.deepEqual(run([file({ id: 1, endDate: new Date(Date.UTC(2026, 0, 31)) })], { 1: "85000" }, "40000"), []);
});
