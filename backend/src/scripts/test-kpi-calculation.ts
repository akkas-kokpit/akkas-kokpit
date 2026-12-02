import assert from "node:assert/strict";
import {
  kpiCalculationService,
  type KpiCalculationInput,
} from "../services/kpi-calculation.service.js";

function test(name: string, run: () => void) {
  run();
  console.log(`PASS: ${name}`);
}

const base: KpiCalculationInput = {
  criterionCode: "TEST",
  targetValue: 100,
  actualValue: 80,
  weight: 100,
  direction: "HIGHER_IS_BETTER",
  isApplicable: true,
};

test("Normal achievement", () => {
  const result = kpiCalculationService.calculate([base]);
  assert.equal(result.totalScore, 80);
});

test("Target exceeded", () => {
  const result = kpiCalculationService.calculate([
    { ...base, actualValue: 150 },
  ]);
  assert.equal(result.totalScore, 100);
});

test("Zero achievement", () => {
  const result = kpiCalculationService.calculate([
    { ...base, actualValue: 0 },
  ]);
  assert.equal(result.totalScore, 0);
});

test("Lower is better", () => {
  const result = kpiCalculationService.calculate([
    {
      ...base,
      direction: "LOWER_IS_BETTER",
      targetValue: 10,
      actualValue: 20,
    },
  ]);
  assert.equal(result.totalScore, 50);
});

test("Zero target achieved", () => {
  const result = kpiCalculationService.calculate([
    {
      ...base,
      direction: "LOWER_IS_BETTER",
      targetValue: 0,
      actualValue: 0,
    },
  ]);
  assert.equal(result.totalScore, 100);
});

test("Zero target exceeded", () => {
  const result = kpiCalculationService.calculate([
    {
      ...base,
      direction: "LOWER_IS_BETTER",
      targetValue: 0,
      actualValue: 5,
    },
  ]);
  assert.equal(result.totalScore, 0);
});

test("Weighted score", () => {
  const result = kpiCalculationService.calculate([
    { ...base, criterionCode: "A", weight: 60 },
    {
      ...base,
      criterionCode: "B",
      actualValue: 100,
      weight: 40,
    },
  ]);
  assert.equal(result.totalScore, 88);
});

test("Excluded criterion normalization", () => {
  const result = kpiCalculationService.calculate([
    { ...base, criterionCode: "A", weight: 50 },
    {
      ...base,
      criterionCode: "B",
      weight: 50,
      isApplicable: false,
    },
  ]);
  assert.equal(result.totalScore, 80);
  assert.equal(result.applicableCount, 1);
});

test("Missing data", () => {
  const result = kpiCalculationService.calculate([
    { ...base, actualValue: null },
  ]);
  assert.equal(result.totalScore, null);
});

test("No applicable criteria", () => {
  const result = kpiCalculationService.calculate([]);
  assert.equal(result.totalScore, null);
});

test("Duplicate criterion rejection", () => {
  assert.throws(() =>
    kpiCalculationService.calculate([base, base]),
  );
});

test("Invalid negative values", () => {
  assert.throws(() =>
    kpiCalculationService.calculate([
      { ...base, actualValue: -5 },
    ]),
  );
});

test("Invalid weight", () => {
  assert.throws(() =>
    kpiCalculationService.calculate([
      { ...base, weight: 150 },
    ]),
  );
});

test("Zero weight criterion", () => {
  const result = kpiCalculationService.calculate([
    { ...base, weight: 0 },
  ]);
  assert.equal(result.totalScore, null);
});

test("Zero positive target", () => {
  const result = kpiCalculationService.calculate([
    { ...base, targetValue: 0 },
  ]);
  assert.equal(result.totalScore, null);
});

console.log("ALL 15 KPI TESTS PASSED.");