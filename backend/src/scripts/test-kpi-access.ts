import assert from "node:assert/strict";

import type { Prisma } from "../generated/prisma/client.js";

import { AppError } from "../errors/app-error.js";

import {
  kpiAccessService,
} from "../services/kpi-access.service.js";

type TestActor = {
  id: number;
  isActive: boolean;
  mustChangePassword: boolean;
  roleAssignments: {
    role: {
      isSystem: boolean;
      permissions: { permission: string }[];
    };
  }[];
  extraPermissions: { permission: string }[];
  managedTeams: { id: number }[];
  profile: { workType: string | null } | null;
};

function actor(
  permissions: string[] = [],
  isSystem = false,
): TestActor {
  return {
    id: 1,
    isActive: true,
    mustChangePassword: false,
    roleAssignments: [{
      role: {
        isSystem,
        permissions: permissions.map(
          (permission) => ({ permission }),
        ),
      },
    }],
    extraPermissions: [],
    managedTeams: [],
    profile: null,
  };
}

function transaction(
  user: TestActor | null,
): Prisma.TransactionClient {
  return {
    user: {
      findUnique: async () => user,
    },
  } as unknown as Prisma.TransactionClient;
}

async function main() {
  let passed = 0;

  const pass = (name: string) => {
    passed++;
    console.log(`PASS: ${name}`);
  };

  const expectError = (code: string) =>
    (error: unknown) =>
      error instanceof AppError &&
      error.code === code;

  const viewer = actor(["kpi:view"]);

  await kpiAccessService.assertPermission(
    transaction(viewer), 1, "kpi:view",
  );

  pass("KPI page access granted");

  await assert.rejects(
    () => kpiAccessService.assertPermission(
      transaction(viewer),
      1, "kpi:verify", 2,
    ),
    expectError("KPI_PERMISSION_REQUIRED"),
  );

  pass("View permission cannot verify");

  await assert.rejects(
    () => kpiAccessService.assertPermission(
      transaction(actor(["kpi:verify"])),
      1, "kpi:verify", 2,
    ),
    expectError("KPI_PERMISSION_REQUIRED"),
  );

  pass("Action permission requires page access");

  const verifier = actor([
    "kpi:view", "kpi:verify",
  ]);

  const result =
    await kpiAccessService.assertPermission(
      transaction(verifier),
      1, "kpi:verify", 2,
    );

  assert.equal(result.actorId, 1);

  pass("Authorized verification granted");

  await assert.rejects(
    () => kpiAccessService.assertPermission(
      transaction(verifier),
      1, "kpi:verify", 1,
    ),
    expectError("KPI_SELF_APPROVAL_FORBIDDEN"),
  );

  pass("Self verification rejected");

  const finalizer = actor([
    "kpi:view", "kpi:finalize",
  ]);

  await assert.rejects(
    () => kpiAccessService.assertPermission(
      transaction(finalizer),
      1, "kpi:finalize", 1,
    ),
    expectError("KPI_SELF_APPROVAL_FORBIDDEN"),
  );

  pass("Self finalization rejected");

  const adjuster = actor([
    "kpi:view", "kpi:adjust",
  ]);

  await assert.rejects(
    () => kpiAccessService.assertPermission(
      transaction(adjuster),
      1, "kpi:adjust", 1,
    ),
    expectError("KPI_SELF_APPROVAL_FORBIDDEN"),
  );

  pass("Self score adjustment rejected");

  await assert.rejects(
    () => kpiAccessService.assertPermission(
      transaction({
        ...verifier,
        isActive: false,
      }),
      1, "kpi:verify", 2,
    ),
    expectError("KPI_ACTOR_INACTIVE"),
  );

  pass("Inactive employee rejected");

  await assert.rejects(
    () => kpiAccessService.assertPermission(
      transaction(null),
      1, "kpi:verify", 2,
    ),
    expectError("KPI_ACTOR_INACTIVE"),
  );

  pass("Missing employee rejected");

  await assert.rejects(
    () => kpiAccessService.assertPermission(
      transaction({
        ...verifier,
        mustChangePassword: true,
      }),
      1, "kpi:verify", 2,
    ),
    expectError("PASSWORD_CHANGE_REQUIRED"),
  );

  pass("Password change requirement enforced");

  await assert.rejects(
    () => kpiAccessService.assertPermission(
      transaction(verifier),
      0, "kpi:verify", 2,
    ),
    expectError("KPI_INVALID_ACTOR"),
  );

  pass("Invalid actor ID rejected");

  const adminWithoutPermission =
    actor(["kpi:view"], true);

  await assert.rejects(
    () => kpiAccessService.assertPermission(
      transaction(adminWithoutPermission),
      1, "kpi:verify", 2,
    ),
    expectError("KPI_PERMISSION_REQUIRED"),
  );

  pass("Admin cannot bypass KPI permissions");

  const authorizedAdmin = actor([
    "kpi:view", "kpi:verify",
  ], true);

  await kpiAccessService.assertPermission(
    transaction(authorizedAdmin),
    1, "kpi:verify", 2,
  );

  pass("Explicitly authorized admin accepted");

  const extraPermissionActor = actor(["kpi:view"]);

  extraPermissionActor.extraPermissions = [
    { permission: "kpi:verify" },
  ];

  await kpiAccessService.assertPermission(
    transaction(extraPermissionActor),
    1, "kpi:verify", 2,
  );

  pass("Individual permission recognized");

  await assert.rejects(
    () => kpiAccessService.assertPermission(
      transaction(verifier),
      1, "kpi:finalize", 2,
    ),
    expectError("KPI_PERMISSION_REQUIRED"),
  );

  pass("Verification cannot finalize");

  await assert.rejects(
    () => kpiAccessService.assertPermission(
      transaction(viewer),
      1, "kpi:view-all",
    ),
    expectError("KPI_PERMISSION_REQUIRED"),
  );

  pass("Personal access cannot view all employees");

  console.log(
    `\n${passed} KPI access checks passed.`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});