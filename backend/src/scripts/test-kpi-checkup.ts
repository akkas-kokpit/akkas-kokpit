import assert from "node:assert/strict";

import {
  kpiCheckupService,
  type KpiCheckupInput,
} from "../services/kpi-checkup.service.js";

const calculate = (
  overrides: Partial<KpiCheckupInput> = {},
) => kpiCheckupService.calculate({
  forms: [],
  reportFiles: [],
  approvals: [],
  formApplicable: true,
  reportApplicable: true,
  ...overrides,
});

let passed = 0;

function test(name: string, run: () => void) {
  run();
  passed++;
  console.log(`PASS: ${name}`);
}

test("Created forms", () => {
  const result = calculate({
    forms: [{ id: 1 }, { id: 2 }],
  });

  assert.equal(
    result.metrics.CHECKUP_CREATED_COUNT, 2,
  );
});

test("Duplicate form ignored", () => {
  const result = calculate({
    forms: [{ id: 1 }, { id: 1 }],
  });

  assert.equal(result.observedCreatedForms, 1);
});

test("Uploaded report counted", () => {
  const result = calculate({
    reportFiles: [
      { id: 1, checkupId: 10, kind: "UPLOADED" },
    ],
  });

  assert.equal(
    result.metrics.CHECKUP_REPORT_COUNT, 1,
  );
});

test("Generated file excluded", () => {
  const result = calculate({
    reportFiles: [
      { id: 1, checkupId: 10, kind: "GENERATED" },
    ],
  });

  assert.equal(result.observedGeneratedFiles, 1);
  assert.equal(
    result.metrics.CHECKUP_REPORT_COUNT, 0,
  );
});

test("Multiple versions counted as one report", () => {
  const result = calculate({
    reportFiles: [
      { id: 1, checkupId: 10, kind: "UPLOADED" },
      { id: 2, checkupId: 10, kind: "UPLOADED" },
      { id: 3, checkupId: 10, kind: "UPLOADED" },
    ],
  });

  assert.equal(result.observedUploadedFiles, 3);
  assert.equal(result.observedPreparedReports, 1);
  assert.equal(result.duplicateReportVersions, 2);
});

test("Different checkups counted separately", () => {
  const result = calculate({
    reportFiles: [
      { id: 1, checkupId: 10, kind: "UPLOADED" },
      { id: 2, checkupId: 11, kind: "UPLOADED" },
    ],
  });

  assert.equal(result.observedPreparedReports, 2);
});

test("Repeated file ID ignored", () => {
  const result = calculate({
    reportFiles: [
      { id: 1, checkupId: 10, kind: "UPLOADED" },
      { id: 1, checkupId: 10, kind: "UPLOADED" },
    ],
  });

  assert.equal(result.observedUploadedFiles, 1);
  assert.equal(result.duplicateReportVersions, 0);
});

test("Approvals are informational only", () => {
  const result = calculate({
    approvals: [
      { id: 1, checkupId: 10, sourceFileId: 5 },
    ],
  });

  assert.equal(result.observedApprovals, 1);
  assert.equal(
    result.metrics.CHECKUP_REPORT_COUNT, 0,
  );
});

test("Multiple approvals of same checkup", () => {
  const result = calculate({
    approvals: [
      { id: 1, checkupId: 10, sourceFileId: 5 },
      { id: 2, checkupId: 10, sourceFileId: 6 },
    ],
  });

  assert.equal(result.observedApprovals, 2);
  assert.equal(result.observedApprovedCheckups, 1);
});

test("Form obligation not applicable", () => {
  const result = calculate({
    forms: [{ id: 1 }],
    formApplicable: false,
  });

  assert.equal(result.observedCreatedForms, 1);
  assert.equal(
    result.metrics.CHECKUP_CREATED_COUNT, null,
  );
});

test("Report obligation not applicable", () => {
  const result = calculate({
    reportApplicable: false,
    reportFiles: [
      { id: 1, checkupId: 10, kind: "UPLOADED" },
    ],
  });

  assert.equal(result.observedPreparedReports, 1);
  assert.equal(
    result.metrics.CHECKUP_REPORT_COUNT, null,
  );
});

test("Independent applicability", () => {
  const result = calculate({
    formApplicable: true,
    reportApplicable: false,
  });

  assert.equal(
    result.metrics.CHECKUP_CREATED_COUNT, 0,
  );

  assert.equal(
    result.metrics.CHECKUP_REPORT_COUNT, null,
  );
});

test("Empty applicable period", () => {
  const result = calculate();

  assert.equal(
    result.metrics.CHECKUP_CREATED_COUNT, 0,
  );

  assert.equal(
    result.metrics.CHECKUP_REPORT_COUNT, 0,
  );
});

test("No applicable obligations", () => {
  const result = calculate({
    formApplicable: false,
    reportApplicable: false,
  });

  assert.equal(
    result.metrics.CHECKUP_CREATED_COUNT, null,
  );

  assert.equal(
    result.metrics.CHECKUP_REPORT_COUNT, null,
  );
});

console.log(`\n${passed} checkup tests passed.`);