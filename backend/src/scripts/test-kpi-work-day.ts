import assert from "node:assert/strict";
import { AppError } from "../errors/app-error.js";

import {
  kpiWorkDayService,
  type KpiWorkDayInput,
} from "../services/kpi-work-day.service.js";

let passed = 0;

function pass(name: string) {
  passed++;
  console.log(`PASS: ${name}`);
}

const base: KpiWorkDayInput = {
  date: "2026-11-02",
  attendanceRequired: true,
  expectedMinutes: 520,
  dailyReportRequired: true,
};

function validate(changes: Partial<KpiWorkDayInput>) {
  return kpiWorkDayService.validateInput({
    ...base,
    ...changes,
  });
}

function reject(
  changes: Partial<KpiWorkDayInput>,
  name: string,
) {
  assert.throws(
    () => validate(changes),
    (error: unknown) =>
      error instanceof AppError &&
      error.code === "KPI_INVALID_WORK_DAY",
  );

  pass(name);
}

const standard = validate({});

assert.equal(standard.expectedMinutes, 520);
assert.equal(standard.attendanceRequired, true);
assert.equal(standard.dailyReportRequired, true);

pass("Standard work day accepted");

assert.equal(
  validate({ expectedMinutes: 260 }).expectedMinutes,
  260,
);

pass("Partial work day accepted");

const holiday = validate({
  attendanceRequired: false,
  expectedMinutes: 0,
  dailyReportRequired: false,
  exclusionReason: "Public holiday",
});

assert.equal(holiday.expectedMinutes, 0);

pass("Non-working holiday accepted");

const unknown = validate({
  attendanceRequired: null,
  expectedMinutes: null,
  dailyReportRequired: null,
});

assert.equal(unknown.expectedMinutes, null);
assert.equal(unknown.attendanceRequired, null);

pass("Unknown obligations preserved");

const reportOnly = validate({
  attendanceRequired: false,
  expectedMinutes: 0,
  dailyReportRequired: true,
  exclusionReason: "Attendance not required",
});

assert.equal(reportOnly.dailyReportRequired, true);

pass("Report obligation independent from attendance");

const attendanceOnly = validate({
  dailyReportRequired: false,
  exclusionReason: "Daily report exemption",
});

assert.equal(attendanceOnly.attendanceRequired, true);

pass("Attendance obligation independent from report");

assert.equal(
  validate({
    dailyReportRequired: false,
    exclusionReason: "  Exemption  ",
  }).exclusionReason,
  "Exemption",
);

pass("Exclusion reason trimmed");

reject(
  { date: "02.11.2026" },
  "Invalid date format rejected",
);

reject(
  { date: "2026-02-30" },
  "Invalid calendar date rejected",
);

reject(
  { expectedMinutes: -1 },
  "Negative expected minutes rejected",
);

reject(
  { expectedMinutes: 1441 },
  "Excessive expected minutes rejected",
);

reject(
  { expectedMinutes: 520.5 },
  "Fractional expected minutes rejected",
);

reject(
  { expectedMinutes: 0 },
  "Required attendance with zero minutes rejected",
);

reject(
  { expectedMinutes: null },
  "Required attendance with unknown minutes rejected",
);

reject(
  {
    attendanceRequired: false,
    exclusionReason: "Exemption",
  },
  "Non-required attendance with positive minutes rejected",
);

reject(
  {
    attendanceRequired: null,
    expectedMinutes: 520,
  },
  "Unknown attendance with known minutes rejected",
);

reject(
  {
    attendanceRequired: false,
    expectedMinutes: 0,
  },
  "Attendance exemption without reason rejected",
);

reject(
  { dailyReportRequired: false },
  "Report exemption without reason rejected",
);

reject(
  {
    dailyReportRequired: false,
    exclusionReason: "   ",
  },
  "Blank exclusion reason rejected",
);

reject(
  { exclusionReason: "a".repeat(1001) },
  "Oversized exclusion reason rejected",
);

reject(
  { attendanceRequired: "yes" as unknown as boolean },
  "Invalid attendance flag rejected",
);

reject(
  { dailyReportRequired: 1 as unknown as boolean },
  "Invalid daily report flag rejected",
);

console.log(
  `\n${passed} KPI work day validation checks passed.`,
);