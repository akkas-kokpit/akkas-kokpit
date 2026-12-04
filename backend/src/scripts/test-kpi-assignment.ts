import assert from "node:assert/strict";

import {
  kpiAssignmentService,
  type KpiAssignmentInput,
} from "../services/kpi-assignment.service.js";

const criterion = (
  overrides: Partial<KpiAssignmentInput> = {},
): KpiAssignmentInput => ({
  criterionCode: "ATTENDANCE_COMPLETION_RATE",
  targetValue: 100,
  weight: 100,
  ...overrides,
});

const validate = (
  inputs: KpiAssignmentInput[],
) => kpiAssignmentService.validateAssignments(inputs);

let passed = 0;

function test(
  name: string,
  run: () => void,
) {
  run();
  passed++;
  console.log(`PASS: ${name}`);
}

test("Single criterion accepted", () => {
  assert.equal(
    validate([criterion()]).totalWeight,
    100,
  );
});

test("Multiple criteria accepted", () => {
  const result = validate([
    criterion({ weight: 40 }),
    criterion({
      criterionCode: "DAILY_REPORT_SUBMISSION_RATE",
      weight: 30,
    }),
    criterion({
      criterionCode: "SALES_VISIT_TOTAL_COUNT",
      targetValue: 20,
      weight: 30,
    }),
  ]);

  assert.equal(result.count, 3);
  assert.equal(result.totalWeight, 100);
});

test("Empty assignment set accepted", () => {
  assert.equal(validate([]).count, 0);
});

test("Unknown criterion rejected", () => {
  assert.throws(() => validate([
    criterion({ criterionCode: "UNKNOWN" }),
  ]));
});

test("Duplicate criterion rejected", () => {
  assert.throws(() => validate([
    criterion({ weight: 50 }),
    criterion({ weight: 50 }),
  ]));
});

test("Negative target rejected", () => {
  assert.throws(() => validate([
    criterion({ targetValue: -1 }),
  ]));
});

test("Negative weight rejected", () => {
  assert.throws(() => validate([
    criterion({ weight: -10 }),
  ]));
});

test("Zero weight rejected", () => {
  assert.throws(() => validate([
    criterion({ weight: 0 }),
  ]));
});

test("Weight above 100 rejected", () => {
  assert.throws(() => validate([
    criterion({ weight: 101 }),
  ]));
});

test("Incomplete total weight rejected", () => {
  assert.throws(() => validate([
    criterion({ weight: 80 }),
  ]));
});

test("Excess total weight rejected", () => {
  assert.throws(() => validate([
    criterion({ weight: 60 }),
    criterion({
      criterionCode: "DAILY_REPORT_SUBMISSION_RATE",
      weight: 60,
    }),
  ]));
});

test("Zero higher-is-better target rejected", () => {
  assert.throws(() => validate([
    criterion({ targetValue: 0 }),
  ]));
});

test("Zero lower-is-better target accepted", () => {
  assert.equal(validate([
    criterion({
      criterionCode: "ATTENDANCE_MISSING_MINUTES",
      targetValue: 0,
    }),
  ]).count, 1);
});

test("Percentage target above 100 rejected", () => {
  assert.throws(() => validate([
    criterion({ targetValue: 110 }),
  ]));
});

test("Decimal count target rejected", () => {
  assert.throws(() => validate([
    criterion({
      criterionCode: "SALES_VISIT_TOTAL_COUNT",
      targetValue: 10.5,
    }),
  ]));
});

test("Fractional weights accepted", () => {
  const result = validate([
    criterion({ weight: 33.3333 }),
    criterion({
      criterionCode: "DAILY_REPORT_SUBMISSION_RATE",
      weight: 33.3333,
    }),
    criterion({
      criterionCode: "SALES_VISIT_TOTAL_COUNT",
      targetValue: 20,
      weight: 33.3334,
    }),
  ]);

  assert.equal(result.totalWeight, 100);
});

test("Excess decimal precision rejected", () => {
  assert.throws(() => validate([
    criterion({ targetValue: 95.12345 }),
  ]));
});

test("NaN target rejected", () => {
  assert.throws(() => validate([
    criterion({ targetValue: NaN }),
  ]));
});

test("Infinite weight rejected", () => {
  assert.throws(() => validate([
    criterion({ weight: Infinity }),
  ]));
});

console.log(
  `\n${passed} KPI assignment tests passed.`,
);