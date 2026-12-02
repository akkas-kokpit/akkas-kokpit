import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { prisma } from "../config/env.js";
import { AppError } from "../errors/app-error.js";
import { hashPassword } from "../utils/password.js";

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

  const token = randomUUID();
  const name = `KPI APPROVAL TEST ${token}`;

  const userId = 75;

  const temporaryUsers: {
    id: number;
    email: string;
  }[] = [];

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
    "Historical verification using isolated local test data.";

  async function createActor(
    label: string,
    permissions: string[],
  ) {
    const email =
      `kpi-test-${label}-${token}@example.invalid`;

    const passwordHash =
      await hashPassword(randomUUID());

    const actor = await prisma.$transaction(
      async (tx) => {
        const user = await tx.user.create({
          data: {
            firstName: "KPI",
            lastName: `Test ${label}`,
            email,
            passwordHash,
            role: "USER",
            isActive: true,
            mustChangePassword: false,
          },
          select: {
            id: true,
            email: true,
          },
        });

        for (const permission of permissions) {
          await tx.userPermission.create({
            data: {
              userId: user.id,
              permission,
            },
          });
        }

        return user;
      },
    );

    temporaryUsers.push(actor);

    return actor;
  }

  try {
    const verifier = await createActor(
      "verifier",
      ["kpi:view", "kpi:verify"],
    );

    const viewer = await createActor(
      "viewer",
      ["kpi:view"],
    );

    const period = await kpiPeriodService.create({
      name,
      startDate: "2026-06-01",
      endDate: "2026-06-30",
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
          validFrom: "2026-06-01",
          validUntil: "2026-06-15",
          obligationStatus: "REQUIRED",
        },
      );

    const secondObligation =
      await kpiObligationService.createPending(
        snapshot.id,
        {
          assignmentId: assignment.id,
          validFrom: "2026-06-16",
          validUntil: "2026-06-30",
          obligationStatus: "NOT_REQUIRED",
        },
      );

    await assert.rejects(
      () => kpiVerificationService.verifySnapshot(
        viewer.id,
        snapshot.id,
        note,
      ),
      expectError("KPI_PERMISSION_REQUIRED"),
    );

    pass("Unauthorized snapshot verification rejected");

    await assert.rejects(
      () => kpiVerificationService.verifyObligation(
        viewer.id,
        obligation.id,
        note,
      ),
      expectError("KPI_PERMISSION_REQUIRED"),
    );

    pass("Unauthorized obligation verification rejected");

    await assert.rejects(
      () => kpiVerificationService.verifyObligation(
        verifier.id,
        obligation.id,
        note,
      ),
      expectError("KPI_SNAPSHOT_NOT_VERIFIED"),
    );

    pass("Obligation requires verified snapshot");

    await prisma.kpiPersonnelSnapshot.update({
      where: { id: snapshot.id },
      data: {
        employmentStartDate: null,
        workType: null,
      },
    });

    await assert.rejects(
      () => kpiVerificationService.verifySnapshot(
        verifier.id,
        snapshot.id,
        note,
      ),
      expectError("KPI_EMPLOYMENT_DATA_INCOMPLETE"),
    );

    pass("Incomplete employment data rejected");

    // Synthetic data for this temporary snapshot only.
    await prisma.kpiPersonnelSnapshot.update({
      where: { id: snapshot.id },
      data: {
        employmentStartDate:
          new Date("2026-01-01T00:00:00Z"),
        employmentEndDate: null,
        workType: "FULL_TIME",
      },
    });

    const verifiedSnapshot =
      await kpiVerificationService.verifySnapshot(
        verifier.id,
        snapshot.id,
        note,
      );

    assert.equal(
      verifiedSnapshot.verificationStatus,
      "VERIFIED",
    );

    pass("Authorized snapshot verification succeeds");

    assert.equal(
      verifiedSnapshot.verifiedById,
      verifier.id,
    );

    pass("Snapshot verifier recorded");

    assert.ok(
      verifiedSnapshot.verifiedAt instanceof Date,
    );

    pass("Snapshot verification timestamp recorded");

    assert.equal(
      verifiedSnapshot.verificationNote,
      note,
    );

    pass("Snapshot verification note recorded");

    await assert.rejects(
      () => kpiVerificationService.verifySnapshot(
        verifier.id,
        snapshot.id,
        note,
      ),
      expectError("KPI_ALREADY_VERIFIED"),
    );

    pass("Duplicate snapshot verification rejected");

    const verifiedObligation =
      await kpiVerificationService.verifyObligation(
        verifier.id,
        obligation.id,
        note,
      );

    assert.equal(
      verifiedObligation.verificationStatus,
      "VERIFIED",
    );

    pass("Authorized obligation verification succeeds");

    assert.equal(
      verifiedObligation.verifiedById,
      verifier.id,
    );

    pass("Obligation verifier recorded");

    assert.ok(
      verifiedObligation.verifiedAt instanceof Date,
    );

    pass("Obligation verification timestamp recorded");

    assert.equal(
      verifiedObligation.verificationNote,
      note,
    );

    pass("Obligation verification note recorded");

    await assert.rejects(
      () => kpiVerificationService.verifyObligation(
        verifier.id,
        obligation.id,
        note,
      ),
      expectError("KPI_ALREADY_VERIFIED"),
    );

    pass("Duplicate obligation verification rejected");

    await prisma.kpiPeriod.update({
      where: { id: period.id },
      data: { status: "CLOSED" },
    });

    await assert.rejects(
      () => kpiVerificationService.verifyObligation(
        verifier.id,
        secondObligation.id,
        note,
      ),
      expectError("KPI_PERIOD_NOT_EDITABLE"),
    );

    pass("Closed period verification rejected");

    await prisma.kpiPeriod.update({
      where: { id: period.id },
      data: {
        status: "LOCKED",
        lockedAt: new Date(),
      },
    });

    await assert.rejects(
      () => kpiVerificationService.verifyObligation(
        verifier.id,
        secondObligation.id,
        note,
      ),
      expectError("KPI_PERIOD_NOT_EDITABLE"),
    );

    pass("Locked period verification rejected");

    const unchanged =
      await prisma.kpiObligation.findUniqueOrThrow({
        where: { id: secondObligation.id },
      });

    assert.equal(
      unchanged.verificationStatus,
      "PENDING",
    );

    assert.equal(unchanged.verifiedById, null);
    assert.equal(unchanged.verifiedAt, null);

    pass("Rejected verification preserves pending state");

    const preserved =
      await prisma.kpiObligation.findUniqueOrThrow({
        where: { id: obligation.id },
      });

    assert.equal(
      preserved.verificationStatus,
      "VERIFIED",
    );

    assert.equal(
      preserved.verifiedById,
      verifier.id,
    );

    pass("Verified obligation preserved after locking");

  } finally {
    if (periodId !== undefined) {
      const period = await prisma.kpiPeriod.findUnique({
        where: { id: periodId },
      });

      if (period?.name === name) {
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
      }
    }

    for (const actor of temporaryUsers) {
      await prisma.$transaction(async (tx) => {
        const current = await tx.user.findUnique({
          where: { id: actor.id },
          select: { email: true },
        });

        if (current?.email !== actor.email) {
          return;
        }

        await tx.userPermission.deleteMany({
          where: { userId: actor.id },
        });

        await tx.user.delete({
          where: { id: actor.id },
        });
      });
    }

    console.log(
      "Temporary verification records and users cleaned up.",
    );
  }

  console.log(
    `\n${passed} KPI successful verification checks passed.`,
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