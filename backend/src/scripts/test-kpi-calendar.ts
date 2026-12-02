import assert from "node:assert/strict";
import {
  kpiCalendarService,
  type KpiCalendarInput,
} from "../services/kpi-calendar.service.js";

const base: KpiCalendarInput = {
  date: "2026-12-01",
  today: "2026-12-02",
  employmentStart: "2026-01-01",
  employmentEnd: null,
  workingWeekdays: [1, 2, 3, 4, 5],
  dailyTargetMinutes: 520,
  leaves: [],
};

let passed = 0;

function test(
  name: string,
  overrides: Partial<KpiCalendarInput>,
  expected: number,
  reason?: string,
) {
  const result = kpiCalendarService.calculateDay({
    ...base,
    ...overrides,
  });

  assert.equal(result.expectedMinutes, expected, name);
  assert.equal(result.isEvaluable, expected > 0, name);

  if (reason) {
    assert.equal(result.exclusionReason, reason, name);
  }

  passed++;
  console.log(`PASS: ${name}`);
}

const leave = {
  startDate: base.date,
  endDate: base.date,
};

test("Normal workday", {}, 520);

test("Full day leave", {
  leaves: [{ ...leave, period: "FULL_DAY" }],
}, 0, "NO_WORK_OBLIGATION");

test("Morning leave", {
  leaves: [{ ...leave, period: "MORNING" }],
}, 300);

test("Afternoon leave", {
  leaves: [{ ...leave, period: "AFTERNOON" }],
}, 220);

test("Hourly leave", {
  leaves: [{
    ...leave,
    period: "HOURS",
    startTime: "14:00",
    endTime: "16:00",
  }],
}, 405);

test("Leave during scheduled break", {
  leaves: [{
    ...leave,
    period: "HOURS",
    startTime: "12:20",
    endTime: "13:00",
  }],
}, 520);

test("Overlapping leaves", {
  leaves: [
    { ...leave, period: "MORNING" },
    { ...leave, period: "MORNING" },
  ],
}, 300);

test("Morning and afternoon leaves", {
  leaves: [
    { ...leave, period: "MORNING" },
    { ...leave, period: "AFTERNOON" },
  ],
}, 0);

test("Weekend", {
  date: "2026-11-29",
}, 0, "NON_WORKING_DAY");

test("Public holiday", {
  date: "2026-10-29",
}, 0, "PUBLIC_HOLIDAY");

test("Half public holiday", {
  date: "2026-10-28",
}, 220);

test("Today excluded", {
  date: "2026-12-02",
}, 0, "DAY_NOT_COMPLETED");

test("Future day excluded", {
  date: "2026-12-03",
}, 0, "DAY_NOT_COMPLETED");

test("Before employment", {
  employmentStart: "2026-12-02",
}, 0, "BEFORE_EMPLOYMENT");

test("After employment", {
  employmentEnd: "2026-11-30",
}, 0, "AFTER_EMPLOYMENT");

test("Unknown employment start", {
  employmentStart: null,
}, 0, "EMPLOYMENT_START_UNKNOWN");

test("Custom work schedule", {
  dailyTargetMinutes: 480,
}, 0, "CUSTOM_SCHEDULE_REQUIRES_REVIEW");

test("Unverified holiday calendar", {
  date: "2025-12-01",
  employmentStart: "2025-01-01",
}, 0, "HOLIDAY_CALENDAR_NOT_VERIFIED");

assert.throws(() =>
  kpiCalendarService.calculateDay({
    ...base,
    date: "2026-02-30",
  }),
);
passed++;
console.log("PASS: Invalid calendar date");

assert.throws(() =>
  kpiCalendarService.calculateDay({
    ...base,
    leaves: [{
      ...leave,
      period: "HOURS",
      startTime: "16:00",
      endTime: "14:00",
    }],
  }),
);
passed++;
console.log("PASS: Invalid leave interval");

console.log(`\n${passed} calendar tests passed.`);