import assert from "node:assert/strict";

import {
  kpiPeriodService,
  type CreateKpiPeriodInput,
} from "../services/kpi-period.service.js";

const validate = (
  overrides: Partial<CreateKpiPeriodInput> = {},
) => kpiPeriodService.validateInput({
  name: "Kasim 2026",
  startDate: "2026-11-01",
  endDate: "2026-11-30",
  ...overrides,
});

let passed = 0;

function test(
  name: string,
  run: () => void,
) {
  run();
  passed++;
  console.log(`PASS: ${name}`);
}

test("Monthly period", () => {
  assert.equal(validate().durationDays, 30);
});

test("Quarterly period", () => {
  const result = validate({
    startDate: "2026-10-01",
    endDate: "2026-12-31",
  });

  assert.equal(result.durationDays, 92);
});

test("Annual period", () => {
  const result = validate({
    startDate: "2026-01-01",
    endDate: "2026-12-31",
  });

  assert.equal(result.durationDays, 365);
});

test("Leap year period", () => {
  const result = validate({
    startDate: "2028-01-01",
    endDate: "2028-12-31",
  });

  assert.equal(result.durationDays, 366);
});

test("Single day period", () => {
  assert.equal(
    validate({
      endDate: "2026-11-01",
    }).durationDays,
    1,
  );
});

test("Reversed dates rejected", () => {
  assert.throws(() => validate({
    endDate: "2026-10-01",
  }));
});

test("Invalid date rejected", () => {
  assert.throws(() => validate({
    startDate: "2026-02-30",
  }));
});

test("Invalid date format rejected", () => {
  assert.throws(() => validate({
    startDate: "01.11.2026",
  }));
});

test("Empty name rejected", () => {
  assert.throws(() => validate({
    name: "   ",
  }));
});

test("Long name rejected", () => {
  assert.throws(() => validate({
    name: "A".repeat(121),
  }));
});

test("Name trimmed", () => {
  assert.equal(
    validate({
      name: "  KPI Period  ",
    }).name,
    "KPI Period",
  );
});

test("Period above 366 days rejected", () => {
  assert.throws(() => validate({
    startDate: "2026-01-01",
    endDate: "2027-12-31",
  }));
});

console.log(
  `\n${passed} KPI period tests passed.`,
);