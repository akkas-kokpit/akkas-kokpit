import assert from "node:assert/strict";

import {
  kpiDailyReportService,
  type KpiDailyReportDay,
} from "../services/kpi-daily-report.service.js";

const day = (
  date: string,
  overrides: Partial<KpiDailyReportDay> = {},
): KpiDailyReportDay => ({
  date,
  isRequired: true,
  isEvaluable: true,
  submittedReportCount: 0,
  draftReportCount: 0,
  ...overrides,
});

const calculate = (
  days: KpiDailyReportDay[],
) => kpiDailyReportService.calculate(days);

let passed = 0;

function test(name: string, run: () => void) {
  run();
  passed++;
  console.log(`PASS: ${name}`);
}

test("Submitted report", () => {
  const result = calculate([
    day("2026-11-02", { submittedReportCount: 1 }),
  ]);
  assert.equal(result.submissionRate, 100);
  assert.equal(result.submittedDays, 1);
  assert.equal(result.missingDays, 0);
});

test("Missing report", () => {
  const result = calculate([day("2026-11-02")]);
  assert.equal(result.submissionRate, 0);
  assert.equal(result.missingDays, 1);
});

test("Draft is not submitted", () => {
  const result = calculate([
    day("2026-11-02", { draftReportCount: 1 }),
  ]);
  assert.equal(result.submissionRate, 0);
  assert.equal(result.draftOnlyDays, 1);
});

test("Multiple reports count as one day", () => {
  const result = calculate([
    day("2026-11-02", { submittedReportCount: 3 }),
  ]);
  assert.equal(result.submittedDays, 1);
  assert.equal(result.observedSubmittedReports, 3);
  assert.equal(result.submissionRate, 100);
});

test("Submitted report and draft together", () => {
  const result = calculate([
    day("2026-11-02", {
      submittedReportCount: 1,
      draftReportCount: 1,
    }),
  ]);
  assert.equal(result.submittedDays, 1);
  assert.equal(result.draftOnlyDays, 0);
});

test("Non-required day excluded", () => {
  const result = calculate([
    day("2026-11-02", { isRequired: false }),
  ]);
  assert.equal(result.expectedDays, 0);
  assert.equal(result.submissionRate, null);
  assert.equal(result.missingDays, null);
});

test("Unverified day excluded", () => {
  const result = calculate([
    day("2026-11-02", { isEvaluable: false }),
  ]);
  assert.equal(result.excludedDays, 1);
  assert.equal(result.submissionRate, null);
});

test("Report on excluded day does not affect score", () => {
  const result = calculate([
    day("2026-11-02", {
      isRequired: false,
      submittedReportCount: 2,
    }),
    day("2026-11-03"),
  ]);
  assert.equal(result.expectedDays, 1);
  assert.equal(result.submittedDays, 0);
  assert.equal(result.observedSubmittedReports, 2);
  assert.equal(result.submissionRate, 0);
});

test("Mixed period", () => {
  const result = calculate([
    day("2026-11-02", { submittedReportCount: 2 }),
    day("2026-11-03", { submittedReportCount: 1 }),
    day("2026-11-04", { draftReportCount: 1 }),
    day("2026-11-05"),
    day("2026-11-06", { isRequired: false }),
  ]);
  assert.equal(result.expectedDays, 4);
  assert.equal(result.submittedDays, 2);
  assert.equal(result.missingDays, 2);
  assert.equal(result.submissionRate, 50);
});

test("Submission rate rounding", () => {
  const result = calculate([
    day("2026-11-02", { submittedReportCount: 1 }),
    day("2026-11-03"),
    day("2026-11-04"),
  ]);
  assert.equal(result.submissionRate, 33.3333);
});

test("Empty period", () => {
  const result = calculate([]);
  assert.equal(result.submissionRate, null);
  assert.equal(result.missingDays, null);
});

test("Duplicate date rejected", () => {
  assert.throws(() => calculate([
    day("2026-11-02"),
    day("2026-11-02"),
  ]));
});

test("Negative count rejected", () => {
  assert.throws(() => calculate([
    day("2026-11-02", { submittedReportCount: -1 }),
  ]));
});

test("Fractional count rejected", () => {
  assert.throws(() => calculate([
    day("2026-11-02", { draftReportCount: 1.5 }),
  ]));
});

test("KPI metric mapping", () => {
  const result = calculate([
    day("2026-11-02", { submittedReportCount: 1 }),
    day("2026-11-03"),
  ]);

  assert.equal(
    result.metrics.DAILY_REPORT_SUBMISSION_RATE,
    50,
  );

  assert.equal(
    result.metrics.DAILY_REPORT_MISSING_DAYS,
    1,
  );
});

console.log(`\n${passed} daily report tests passed.`);