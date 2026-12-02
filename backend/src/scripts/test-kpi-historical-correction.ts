import assert from "node:assert/strict";
import { AppError } from "../errors/app-error.js";

import {
  kpiHistoricalCorrectionService,
  type KpiEmploymentCorrectionInput,
} from "../services/kpi-historical-correction.service.js";

let passed = 0;

function pass(name: string) {
  passed++;
  console.log(`PASS: ${name}`);
}

const base: KpiEmploymentCorrectionInput = {
  employmentStartDate: "2026-01-01",
  employmentEndDate: null,
  workType: "FULL_TIME",
  reason: "Employment history corrected using personnel records.",
};

function validate(
  changes: Partial<KpiEmploymentCorrectionInput>,
) {
  return kpiHistoricalCorrectionService.validateInput({
    ...base,
    ...changes,
  });
}

function reject(
  changes: Partial<KpiEmploymentCorrectionInput>,
  name: string,
) {
  assert.throws(
    () => validate(changes),
    (error: unknown) =>
      error instanceof AppError &&
      error.code === "KPI_INVALID_HISTORICAL_CORRECTION",
  );

  pass(name);
}

const standard = validate({});

assert.equal(
  standard.employmentStartDate.toISOString(),
  "2026-01-01T00:00:00.000Z",
);

pass("Valid employment start date accepted");

assert.equal(standard.employmentEndDate, null);

pass("Explicitly open-ended employment accepted");

assert.equal(standard.workType, "FULL_TIME");

pass("Full-time employment accepted");

assert.equal(
  validate({ workType: "PART_TIME" }).workType,
  "PART_TIME",
);

pass("Part-time employment accepted");

assert.equal(
  validate({ workType: "CONSULTANT" }).workType,
  "CONSULTANT",
);

pass("Consultant employment accepted");

assert.equal(
  validate({
    employmentEndDate: "2026-11-30",
  }).employmentEndDate?.toISOString(),
  "2026-11-30T00:00:00.000Z",
);

pass("Valid employment end date accepted");

assert.equal(
  validate({
    employmentEndDate: "2026-01-01",
  }).employmentEndDate?.getTime(),
  standard.employmentStartDate.getTime(),
);

pass("Same-day employment range accepted");

assert.equal(
  validate({
    reason: `  ${base.reason}  `,
  }).reason,
  base.reason,
);

pass("Correction reason trimmed");

reject(
  { employmentStartDate: "" },
  "Missing start date rejected",
);

reject(
  { employmentStartDate: "01.01.2026" },
  "Invalid date format rejected",
);

reject(
  { employmentStartDate: "2026-02-30" },
  "Invalid calendar date rejected",
);

reject(
  { employmentEndDate: "2026-13-01" },
  "Invalid end date rejected",
);

reject(
  { employmentEndDate: "2025-12-31" },
  "Reversed employment range rejected",
);

reject(
  {
    employmentEndDate:
      undefined as unknown as null,
  },
  "Unspecified employment end rejected",
);

reject(
  {
    workType:
      "UNKNOWN" as unknown as KpiEmploymentCorrectionInput["workType"],
  },
  "Invalid work type rejected",
);

reject(
  { reason: "" },
  "Empty correction reason rejected",
);

reject(
  { reason: "   " },
  "Blank correction reason rejected",
);

reject(
  { reason: "short" },
  "Short correction reason rejected",
);

reject(
  { reason: "a".repeat(2001) },
  "Oversized correction reason rejected",
);

reject(
  { reason: 123 as unknown as string },
  "Invalid correction reason type rejected",
);

console.log(
  `\n${passed} KPI historical correction validation checks passed.`,
);