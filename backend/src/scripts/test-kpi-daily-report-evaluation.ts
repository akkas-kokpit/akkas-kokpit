import assert from "node:assert/strict";
import { prisma } from "../config/env.js";

import {
  kpiDailyReportEvaluationService,
} from "../services/kpi-daily-report-evaluation.service.js";

async function main() {
  const database = new URL(
    process.env.DATABASE_URL ?? "",
  );

  if (
    !["localhost", "127.0.0.1"].includes(
      database.hostname,
    ) ||
    database.pathname !== "/akkas_kokpit_test"
  ) {
    throw new Error("Only local test database is allowed.");
  }

  const result =
    await kpiDailyReportEvaluationService.evaluate(
      75,
      "2026-11-01",
      "2026-11-30",
    );

  assert.equal(result.days.length, 30);
  console.log("PASS: Date range");

  assert.equal(result.observedSubmittedReports, 2);
  console.log("PASS: Submitted reports");

  assert.equal(result.observedDraftReports, 1);
  console.log("PASS: Draft reports");

  assert.equal(result.observedSubmittedDays, 1);
  console.log("PASS: Duplicate reports counted as one day");

  assert.equal(result.invalidSubmissionCount, 0);
  console.log("PASS: Submission timestamps");

  assert.equal(result.expectedDays, 0);
  assert.equal(result.submissionRate, null);
  assert.equal(result.missingDays, null);

  console.log("PASS: Unverified obligations excluded");

  assert.equal(result.canFinalize, false);
  console.log("PASS: Final evaluation protection");

  console.log({
    userId: result.userId,
    expectedDays: result.expectedDays,
    observedSubmittedReports:
      result.observedSubmittedReports,
    observedSubmittedDays:
      result.observedSubmittedDays,
    observedDraftReports:
      result.observedDraftReports,
    lateReportCount: result.lateReportCount,
    invalidSubmissionCount:
      result.invalidSubmissionCount,
    excludedDays: result.excludedDays,
    submissionRate: result.submissionRate,
    missingDays: result.missingDays,
    canFinalize: result.canFinalize,
  });

  console.log("\nDaily report evaluation test passed.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });