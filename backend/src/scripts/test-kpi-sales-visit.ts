import assert from "node:assert/strict";

import {
  kpiSalesVisitService,
  type KpiSalesVisitInput,
} from "../services/kpi-sales-visit.service.js";

const date = new Date("2026-11-02T00:00:00Z");

const submittedDay = {
  userId: 75,
  date,
  status: "SUBMITTED" as const,
  submittedAt: new Date("2026-11-02T15:00:00Z"),
};

const visit = (
  id: number,
  meetingType: "IN_PERSON" | "ONLINE" | "PHONE" | null,
  repId = 75,
) => ({
  id,
  repId,
  date,
  meetingType,
});

const calculate = (
  overrides: Partial<KpiSalesVisitInput> = {},
) => kpiSalesVisitService.calculate({
  visits: [],
  visitDays: [],
  applicable: true,
  ...overrides,
});

let passed = 0;

function test(name: string, run: () => void) {
  run();
  passed++;
  console.log(`PASS: ${name}`);
}

test("Submitted visit counted", () => {
  const r = calculate({
    visits: [visit(1, "IN_PERSON")],
    visitDays: [submittedDay],
  });

  assert.equal(r.metrics.SALES_VISIT_TOTAL_COUNT, 1);
});

test("Draft visit excluded", () => {
  const r = calculate({
    visits: [visit(1, "ONLINE")],
    visitDays: [{
      ...submittedDay,
      status: "DRAFT",
      submittedAt: null,
    }],
  });

  assert.equal(r.observedUnsubmittedVisits, 1);
  assert.equal(r.metrics.SALES_VISIT_TOTAL_COUNT, 0);
});

test("Missing day status excluded", () => {
  const r = calculate({
    visits: [visit(1, "PHONE")],
  });

  assert.equal(r.observedUnsubmittedVisits, 1);
});

test("In-person meeting counted", () => {
  const r = calculate({
    visits: [visit(1, "IN_PERSON")],
    visitDays: [submittedDay],
  });

  assert.equal(r.metrics.SALES_VISIT_IN_PERSON_COUNT, 1);
});

test("Online meeting counted", () => {
  const r = calculate({
    visits: [visit(1, "ONLINE")],
    visitDays: [submittedDay],
  });

  assert.equal(r.metrics.SALES_VISIT_ONLINE_COUNT, 1);
});

test("Phone meeting counted", () => {
  const r = calculate({
    visits: [visit(1, "PHONE")],
    visitDays: [submittedDay],
  });

  assert.equal(r.metrics.SALES_VISIT_PHONE_COUNT, 1);
});

test("Unknown meeting type protects metrics", () => {
  const r = calculate({
    visits: [visit(1, null)],
    visitDays: [submittedDay],
  });

  assert.equal(r.unknownMeetingType, 1);
  assert.equal(r.metrics.SALES_VISIT_TOTAL_COUNT, 1);
  assert.equal(r.metrics.SALES_VISIT_PHONE_COUNT, null);
  assert.equal(r.metrics.SALES_VISIT_ONLINE_COUNT, null);
  assert.equal(r.metrics.SALES_VISIT_IN_PERSON_COUNT, null);
});

test("Duplicate visit ignored", () => {
  const r = calculate({
    visits: [
      visit(1, "PHONE"),
      visit(1, "PHONE"),
    ],
    visitDays: [submittedDay],
  });

  assert.equal(r.observedSubmittedVisits, 1);
  assert.equal(r.duplicateVisits, 1);
});

test("Multiple visits count as one daily report", () => {
  const r = calculate({
    visits: [
      visit(1, "IN_PERSON"),
      visit(2, "ONLINE"),
      visit(3, "PHONE"),
    ],
    visitDays: [submittedDay],
  });

  assert.equal(r.observedSubmittedVisits, 3);
  assert.equal(r.metrics.SALES_VISIT_REPORT_COUNT, 1);
});

test("Duplicate day ignored", () => {
  const r = calculate({
    visits: [visit(1, "PHONE")],
    visitDays: [submittedDay, submittedDay],
  });

  assert.equal(r.observedSubmittedReports, 1);
});

test("Different employee day cannot submit visit", () => {
  const r = calculate({
    visits: [visit(1, "PHONE", 58)],
    visitDays: [submittedDay],
  });

  assert.equal(r.observedSubmittedVisits, 0);
});

test("Invalid submission timestamp excluded", () => {
  const r = calculate({
    visits: [visit(1, "PHONE")],
    visitDays: [{
      ...submittedDay,
      submittedAt: null,
    }],
  });

  assert.equal(r.invalidSubmissionDays, 1);
  assert.equal(r.metrics.SALES_VISIT_TOTAL_COUNT, null);
  assert.equal(r.metrics.SALES_VISIT_REPORT_COUNT, null);
});

test("Empty submitted day requires review", () => {
  const r = calculate({
    visitDays: [submittedDay],
  });

  assert.equal(r.emptySubmittedDays, 1);
  assert.equal(r.metrics.SALES_VISIT_REPORT_COUNT, null);
});

test("Unverified obligation excluded", () => {
  const r = calculate({
    applicable: false,
    visits: [visit(1, "PHONE")],
    visitDays: [submittedDay],
  });

  assert.equal(r.observedSubmittedVisits, 1);

  for (const value of Object.values(r.metrics)) {
    assert.equal(value, null);
  }
});

test("Empty applicable period", () => {
  const r = calculate();

  for (const value of Object.values(r.metrics)) {
    assert.equal(value, 0);
  }
});

test("Meeting type totals reconcile", () => {
  const r = calculate({
    visits: [
      visit(1, "IN_PERSON"),
      visit(2, "ONLINE"),
      visit(3, "PHONE"),
      visit(4, null),
    ],
    visitDays: [submittedDay],
  });

  assert.equal(
    r.observedInPerson +
    r.observedOnline +
    r.observedPhone +
    r.unknownMeetingType,
    r.observedSubmittedVisits,
  );
});

console.log(`\n${passed} sales visit tests passed.`);