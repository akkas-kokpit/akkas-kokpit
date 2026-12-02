import assert from "node:assert/strict";
import { AppError } from "../errors/app-error.js";

import {
  kpiHistoricalContextService,
  type KpiHistoricalContextSlice,
  type KpiHistoricalContextInput,
} from "../services/kpi-historical-context.service.js";

let passed = 0;

function pass(name: string) {
  passed++;
  console.log(`PASS: ${name}`);
}

const base: KpiHistoricalContextSlice = {
  validFrom: "2026-11-01",
  validUntil: "2026-11-30",
  teams: [
    {
      id: 1,
      name: "Sales",
      managerId: 10,
    },
  ],
  permissions: [
    "pdks:manage",
    "sales-visits:write",
    "my-report:write",
  ],
  workType: "FULL_TIME",
  workingWeekdays: [1, 2, 3, 4, 5],
  dailyTargetMinutes: 520,
  evidence: "Historical personnel records and approved work schedule.",
};

const reason =
  "Historical context reviewed using personnel records.";

function validate(
  slices: KpiHistoricalContextSlice[],
  changes: Partial<KpiHistoricalContextInput> = {},
) {
  return kpiHistoricalContextService.validateInput(
    {
      slices,
      reason,
      ...changes,
    },
    "2026-11-01",
    "2026-11-30",
  );
}

function reject(
  changes: Partial<KpiHistoricalContextSlice>,
  name: string,
) {
  assert.throws(
    () => validate([{ ...base, ...changes }]),
    (error: unknown) =>
      error instanceof AppError &&
      error.code === "KPI_INVALID_HISTORICAL_CONTEXT",
  );

  pass(name);
}

function rejectInput(
  slices: KpiHistoricalContextSlice[],
  name: string,
  changes: Partial<KpiHistoricalContextInput> = {},
) {
  assert.throws(
    () => validate(slices, changes),
    (error: unknown) =>
      error instanceof AppError &&
      error.code === "KPI_INVALID_HISTORICAL_CONTEXT",
  );

  pass(name);
}

const complete = validate([base]);

assert.equal(complete.hasFullCoverage, true);
assert.equal(complete.coveredDayCount, 30);
assert.equal(complete.missingDates.length, 0);

pass("Complete monthly context accepted");

const firstHalf = {
  ...base,
  validUntil: "2026-11-15",
};

const secondHalf: KpiHistoricalContextSlice = {
  ...base,
  validFrom: "2026-11-16",
  teams: [
    {
      id: 2,
      name: "Incentives",
      managerId: 20,
    },
  ],
  permissions: ["pdks:manage", "checkup:manage"],
  workType: "PART_TIME",
  dailyTargetMinutes: 260,
};

const transition = validate([
  secondHalf,
  firstHalf,
]);

assert.equal(transition.hasFullCoverage, true);
assert.equal(transition.slices[0]?.teams[0]?.id, 1);
assert.equal(transition.slices[1]?.teams[0]?.id, 2);

pass("Mid-period team change supported");

assert.equal(
  transition.slices[1]?.dailyTargetMinutes,
  260,
);

pass("Mid-period schedule change supported");

assert.equal(
  transition.slices[1]?.workType,
  "PART_TIME",
);

pass("Mid-period work type change supported");

assert.ok(
  !transition.slices[1]?.permissions.includes(
    "sales-visits:write",
  ),
);

pass("Mid-period permission change preserved");

const incomplete = validate([firstHalf]);

assert.equal(incomplete.hasFullCoverage, false);
assert.equal(incomplete.coveredDayCount, 15);
assert.equal(incomplete.missingDates.length, 15);
assert.equal(
  incomplete.missingDates[0],
  "2026-11-16",
);

pass("Incomplete historical coverage detected");

const gap = validate([
  firstHalf,
  {
    ...secondHalf,
    validFrom: "2026-11-18",
  },
]);

assert.deepEqual(
  gap.missingDates,
  ["2026-11-16", "2026-11-17"],
);

pass("Internal date gaps detected");

const multipleTeams = validate([{
  ...base,
  teams: [
    ...base.teams,
    {
      id: 2,
      name: "Incentives",
      managerId: 20,
    },
  ],
}]);

assert.equal(
  multipleTeams.slices[0]?.teams.length,
  2,
);

pass("Multiple simultaneous teams supported");

assert.equal(
  validate([{ ...base, teams: [] }])
    .slices[0]?.teams.length,
  0,
);

pass("Explicit no-team context accepted");

assert.equal(
  validate([{ ...base, permissions: [] }])
    .slices[0]?.permissions.length,
  0,
);

pass("Explicit empty permission list accepted");

assert.equal(
  validate([{
    ...base,
    workingWeekdays: [],
    dailyTargetMinutes: 0,
  }]).slices[0]?.dailyTargetMinutes,
  0,
);

pass("Explicit non-working schedule accepted");

const normalized = validate([{
  ...base,
  workingWeekdays: [5, 3, 1, 4, 2],
  evidence: `  ${base.evidence}  `,
}]);

assert.deepEqual(
  normalized.slices[0]?.workingWeekdays,
  [1, 2, 3, 4, 5],
);

assert.equal(
  normalized.slices[0]?.evidence,
  base.evidence,
);

pass("Historical context normalized");

reject(
  { validFrom: "01.11.2026" },
  "Invalid date format rejected",
);

reject(
  { validUntil: "2026-11-31" },
  "Invalid calendar date rejected",
);

reject(
  {
    validFrom: "2026-11-20",
    validUntil: "2026-11-10",
  },
  "Reversed date range rejected",
);

reject(
  { validFrom: "2026-10-31" },
  "Context before KPI period rejected",
);

reject(
  { validUntil: "2026-12-01" },
  "Context after KPI period rejected",
);

rejectInput(
  [
    firstHalf,
    {
      ...secondHalf,
      validFrom: "2026-11-15",
    },
  ],
  "Overlapping historical ranges rejected",
);

rejectInput(
  [],
  "Empty historical context rejected",
);

reject(
  {
    teams: [
      base.teams[0]!,
      base.teams[0]!,
    ],
  },
  "Duplicate historical team rejected",
);

reject(
  {
    teams: [{
      id: 0,
      name: "Sales",
      managerId: 10,
    }],
  },
  "Invalid team ID rejected",
);

reject(
  {
    teams: [{
      id: 1,
      name: "Sales",
      managerId: -1,
    }],
  },
  "Invalid team manager ID rejected",
);

reject(
  {
    teams: [{
      id: 1,
      name: "   ",
      managerId: 10,
    }],
  },
  "Blank team name rejected",
);

reject(
  { permissions: ["invalid:permission"] },
  "Unknown permission rejected",
);

reject(
  {
    permissions: [
      "pdks:manage",
      "pdks:manage",
    ],
  },
  "Duplicate permission rejected",
);

reject(
  {
    workType:
      "UNKNOWN" as KpiHistoricalContextSlice["workType"],
  },
  "Invalid work type rejected",
);

reject(
  { workingWeekdays: [1, 2, 7] },
  "Invalid working weekday rejected",
);

reject(
  { workingWeekdays: [1, 1] },
  "Duplicate working weekday rejected",
);

reject(
  { workingWeekdays: [1.5] },
  "Fractional working weekday rejected",
);

reject(
  { dailyTargetMinutes: -10 },
  "Negative daily target rejected",
);

reject(
  { dailyTargetMinutes: 1441 },
  "Excessive daily target rejected",
);

reject(
  { dailyTargetMinutes: 520.5 },
  "Fractional daily target rejected",
);

reject(
  {
    workingWeekdays: [],
    dailyTargetMinutes: 520,
  },
  "Target without working days rejected",
);

reject(
  { dailyTargetMinutes: 0 },
  "Working days without target rejected",
);

reject(
  { evidence: "" },
  "Missing historical evidence rejected",
);

reject(
  { evidence: "short" },
  "Insufficient historical evidence rejected",
);

reject(
  { evidence: "a".repeat(2001) },
  "Oversized historical evidence rejected",
);

rejectInput(
  [base],
  "Empty correction reason rejected",
  { reason: "" },
);

rejectInput(
  [base],
  "Oversized correction reason rejected",
  { reason: "a".repeat(2001) },
);

console.log(
  `\n${passed} KPI historical context validation checks passed.`,
);