import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";

import {
  kpiPeriodService,
} from "../services/kpi-period.service.js";

import {
  kpiAssignmentService,
} from "../services/kpi-assignment.service.js";

import {
  kpiPersonnelSnapshotService,
} from "../services/kpi-personnel-snapshot.service.js";

import {
  kpiObligationService,
} from "../services/kpi-obligation.service.js";

import {
  kpiVerificationService,
} from "../services/kpi-verification.service.js";

async function main() {
  const database = new URL(
    process.env.DATABASE_URL ?? "",
  );

  if (
    !["localhost", "127.0.0.1"].includes(database.hostname) ||
    database.port !== "5435" ||
    database.pathname !== "/akkas_kokpit_test"
  ) {
    throw new Error("Only local test database is allowed.");
  }

  const userId = 75;
  const name = `KPI VERIFICATION TEST ${randomUUID()}`;

  let periodId: number | undefined;
  let passed = 0;

  const pass = (name: string) => {
    passed++;
    console.log(`PASS: ${name}`);
  };

  const expectError = (code: string) =>
    (error: unknown) =>
      error instanceof AppError &&
      error.code === code;

  const note =
    "Local integration test historical verification.";

  try {
    const period = await kpiPeriodService.create({
      name,
      startDate: "2026-07-01",
      endDate: "2026-07-31",
    });

    periodId = period.id;

    const assignments =
      await kpiAssignmentService.replaceAssignments(
        userId,
        period.id,
        [{
          criterionCode: "SALES_VISIT_TOTAL_COUNT",
          targetValue: 20,
          weight: 100,
        }],
      );

    assert.equal(assignments.length, 1);

    const assignment = assignments[0]!;

    const snapshot =
      await kpiPersonnelSnapshotService.createPending(
        userId,
        period.id,
      );

    const obligation =
      await kpiObligationService.createPending(
        snapshot.id,
        {
          assignmentId: assignment.id,
          validFrom: "2026-07-01",
          validUntil: "2026-07-31",
          obligationStatus: "REQUIRED",
        },
      );

    assert.equal(
      snapshot.verificationStatus,
      "PENDING",
    );

    assert.equal(
      obligation.verificationStatus,
      "PENDING",
    );

    pass("Historical records start as pending");

    assert.throws(
      () =>
        kpiVerificationService.validateNote(""),
      expectError("KPI_INVALID_VERIFICATION_NOTE"),
    );

    pass("Empty verification note rejected");

    assert.throws(
      () =>
        kpiVerificationService.validateNote("short"),
      expectError("KPI_INVALID_VERIFICATION_NOTE"),
    );

    pass("Short verification note rejected");

    assert.throws(
      () =>
        kpiVerificationService.validateNote(
          "a".repeat(2001),
        ),
      expectError("KPI_INVALID_VERIFICATION_NOTE"),
    );

    pass("Oversized verification note rejected");

    assert.equal(
      kpiVerificationService.validateNote(
        `  ${note}  `,
      ),
      note,
    );

    pass("Verification note trimmed");

    await assert.rejects(
      () =>
        kpiVerificationService.verifySnapshot(
          0,
          snapshot.id,
          note,
        ),
      expectError("KPI_INVALID_ACTOR"),
    );

    pass("Invalid verification actor rejected");

    await assert.rejects(
      () =>
        kpiVerificationService.verifySnapshot(
          1,
          0,
          note,
        ),
      expectError("KPI_INVALID_ID"),
    );

    pass("Invalid snapshot ID rejected");

    await assert.rejects(
      () =>
        kpiVerificationService.verifyObligation(
          1,
          0,
          note,
        ),
      expectError("KPI_INVALID_ID"),
    );

    pass("Invalid obligation ID rejected");

    await assert.rejects(
      () =>
        kpiAssignmentService.replaceAssignments(
          userId,
          period.id,
          [{
            criterionCode: "SALES_VISIT_TOTAL_COUNT",
            targetValue: 50,
            weight: 100,
          }],
        ),
      /Existing historical obligations prevent assignment changes/,
    );

    pass("Historical obligation protects target changes");

    await assert.rejects(
      () =>
        kpiAssignmentService.replaceAssignments(
          userId,
          period.id,
          [],
        ),
      /Existing historical obligations prevent assignment changes/,
    );

    pass("Historical obligation protects assignment removal");

    const preserved =
      await prisma.kpiAssignment.findUniqueOrThrow({
        where: { id: assignment.id },
      });

    assert.equal(
      Number(preserved.targetValue),
      20,
    );

    assert.equal(
      Number(preserved.weight),
      100,
    );

    assert.equal(preserved.isActive, true);

    pass("Original target and weight preserved");

    const pendingSnapshot =
      await prisma.kpiPersonnelSnapshot.findUniqueOrThrow({
        where: { id: snapshot.id },
      });

    const pendingObligation =
      await prisma.kpiObligation.findUniqueOrThrow({
        where: { id: obligation.id },
      });

    for (const record of [
      pendingSnapshot,
      pendingObligation,
    ]) {
      assert.equal(
        record.verificationStatus,
        "PENDING",
      );

      assert.equal(record.verifiedAt, null);
      assert.equal(record.verifiedById, null);
    }

    pass("Rejected operations preserve verification state");

  } finally {
    if (periodId !== undefined) {
      const temporaryPeriod =
        await prisma.kpiPeriod.findUnique({
          where: { id: periodId },
        });

      if (temporaryPeriod?.name === name) {
        await prisma.$transaction(async (tx) => {
          await tx.kpiObligation.deleteMany({
            where: {
              snapshot: { periodId },
            },
          });

          await tx.kpiWorkDay.deleteMany({
            where: {
              snapshot: { periodId },
            },
          });

          await tx.kpiPersonnelSnapshot.deleteMany({
            where: { periodId },
          });

          await tx.kpiAssignment.deleteMany({
            where: { periodId },
          });

          await tx.kpiPeriod.delete({
            where: { id: periodId },
          });
        });

        console.log(
          "Temporary verification test records cleaned up.",
        );
      }
    }
  }

  console.log(
    `\n${passed} KPI verification checks passed.`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });