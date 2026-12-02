import assert from "node:assert/strict";
import {
  kpiAttendanceService,
  type KpiAttendanceDay,
} from "../services/kpi-attendance.service.js";

function test(name: string, run: () => void) {
  run();
  console.log(`PASS: ${name}`);
}

const base: KpiAttendanceDay = {
  date: "2026-11-23",
  expectedMinutes: 520,
  normalNetSeconds: 520 * 60,
  overtimeSeconds: 0,
  isEvaluable: true,
};

test("Full attendance", () => {
  const result = kpiAttendanceService.calculate([base]);

  assert.equal(result.completionRate, 100);
  assert.equal(result.participationRate, 100);
  assert.equal(result.missingMinutes, 0);
});

test("Partial attendance", () => {
  const result = kpiAttendanceService.calculate([
    { ...base, normalNetSeconds: 480 * 60 },
  ]);

  assert.equal(result.missingMinutes, 40);
  assert.equal(result.completionRate, 92.3077);
});

test("Absent employee", () => {
  const result = kpiAttendanceService.calculate([
    { ...base, normalNetSeconds: 0 },
  ]);

  assert.equal(result.completionRate, 0);
  assert.equal(result.participationRate, 0);
  assert.equal(result.missingMinutes, 520);
  assert.equal(result.absentDays, 1);
});

test("Full day leave", () => {
  const result = kpiAttendanceService.calculate([
    {
      ...base,
      expectedMinutes: 0,
      normalNetSeconds: 0,
    },
  ]);

  assert.equal(result.expectedDays, 0);
  assert.equal(result.completionRate, null);
  assert.equal(result.missingMinutes, null);
});

test("Partial leave", () => {
  const result = kpiAttendanceService.calculate([
    {
      ...base,
      expectedMinutes: 300,
      normalNetSeconds: 300 * 60,
    },
  ]);

  assert.equal(result.completionRate, 100);
  assert.equal(result.missingMinutes, 0);
});

test("Overtime does not compensate missing work", () => {
  const result = kpiAttendanceService.calculate([
    {
      ...base,
      normalNetSeconds: 480 * 60,
      overtimeSeconds: 60 * 60,
    },
  ]);

  assert.equal(result.missingMinutes, 40);
  assert.equal(result.overtimeMinutes, 60);
});

test("Daily excess does not compensate another day", () => {
  const result = kpiAttendanceService.calculate([
    {
      ...base,
      normalNetSeconds: 600 * 60,
    },
    {
      ...base,
      date: "2026-11-24",
      normalNetSeconds: 440 * 60,
    },
  ]);

  assert.equal(result.missingMinutes, 80);
  assert.equal(result.completionRate, 92.3077);
});

test("Excluded day", () => {
  const result = kpiAttendanceService.calculate([
    {
      ...base,
      isEvaluable: false,
      normalNetSeconds: 0,
    },
  ]);

  assert.equal(result.expectedDays, 0);
  assert.equal(result.excludedDays, 1);
  assert.equal(result.completionRate, null);
});

test("Duplicate date rejection", () => {
  assert.throws(() =>
    kpiAttendanceService.calculate([base, base]),
  );
});

test("Invalid negative duration", () => {
  assert.throws(() =>
    kpiAttendanceService.calculate([
      { ...base, normalNetSeconds: -60 },
    ]),
  );
});

test("Empty attendance period", () => {
  const result = kpiAttendanceService.calculate([]);

  assert.equal(result.completionRate, null);
  assert.equal(result.participationRate, null);
  assert.equal(result.missingMinutes, null);
});

test("Weekly attendance calculation", () => {
  const values = [520, 480, 400, 0, 600];

  const result = kpiAttendanceService.calculate(
    values.map((minutes, index) => ({
      ...base,
      date: `2026-11-${23 + index}`,
      normalNetSeconds: minutes * 60,
    })),
  );

  assert.equal(result.expectedDays, 5);
  assert.equal(result.attendedDays, 4);
  assert.equal(result.expectedMinutes, 2600);
  assert.equal(result.completedMinutes, 1920);
  assert.equal(result.missingMinutes, 680);
  assert.equal(result.completionRate, 73.8462);
  assert.equal(result.participationRate, 80);
});

console.log("ALL 12 KPI ATTENDANCE TESTS PASSED.");