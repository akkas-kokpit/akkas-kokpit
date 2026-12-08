import assert from "node:assert/strict";

import {
  kpiWorkDayPlannerService,
  type KpiWorkDayPlannerInput,
} from "../services/kpi-work-day-planner.service.js";

import {
  kpiLeavePolicyService,
  type KpiLeavePolicyInput,
} from "../services/kpi-leave-policy.service.js";

import {
  kpiWorkDayService,
} from "../services/kpi-work-day.service.js";

let passed = 0;

function pass(name: string) {
  passed++;
  console.log(`PASS: ${name}`);
}

const context = {
  validFrom: "2026-04-01",
  validUntil: "2026-04-30",
  teams: [],
  permissions: [
    "pdks:manage",
    "my-report:write",
  ],
  workType: "FULL_TIME" as const,
  workingWeekdays: [1, 2, 3, 4, 5],
  dailyTargetMinutes: 520,
  evidence: "Synthetic verified historical schedule.",
};

const base: KpiWorkDayPlannerInput = {
  date: "2026-04-06",
  today: "2026-05-01",
  employmentStart: "2026-04-01",
  employmentEnd: null,
  context,
  attendanceObligation: true,
  reportObligation: true,
  leaves: [],
};

function plan(
  changes: Partial<KpiWorkDayPlannerInput> = {},
) {
  const result = kpiWorkDayPlannerService.planDay({
    ...base,
    ...changes,
  });

  kpiWorkDayService.validateInput(result.proposal);

  assert.equal(
    result.verificationStatus,
    "PENDING",
  );

  return result;
}

const regular = plan();

assert.equal(regular.proposal.expectedMinutes, 520);
assert.equal(regular.proposal.attendanceRequired, true);
assert.equal(regular.proposal.dailyReportRequired, true);

pass("Standard working day planned");

const custom = plan({
  context: {
    ...context,
    workType: "PART_TIME",
    dailyTargetMinutes: 260,
  },
});

assert.equal(custom.proposal.expectedMinutes, 260);

pass("Custom daily target supported");

const weekend = plan({
  date: "2026-04-05",
  reportObligation: false,
});

assert.equal(weekend.proposal.expectedMinutes, 0);
assert.equal(weekend.proposal.dailyReportRequired, false);

pass("Non-working weekday excluded");

const weekendReport = plan({
  date: "2026-04-05",
});

assert.equal(weekendReport.proposal.dailyReportRequired, null);
assert.equal(weekendReport.requiresReview, true);

pass("Explicit weekend report obligation requires review");

const holiday = plan({
  date: "2026-04-23",
  reportObligation: false,
});

assert.equal(holiday.proposal.expectedMinutes, 0);
assert.ok(
  holiday.reviewReasons.includes("PUBLIC_HOLIDAY"),
);

pass("Full public holiday excluded");

const future = plan({
  today: "2026-04-06",
});

assert.equal(future.proposal.expectedMinutes, null);

pass("Current day remains unevaluated");

const beforeEmployment = plan({
  employmentStart: "2026-04-07",
});

assert.equal(beforeEmployment.proposal.expectedMinutes, 0);
assert.equal(
  beforeEmployment.proposal.dailyReportRequired,
  false,
);

pass("Day before employment excluded");

const afterEmployment = plan({
  employmentEnd: "2026-04-05",
});

assert.equal(afterEmployment.proposal.expectedMinutes, 0);

pass("Day after employment excluded");

assert.equal(
  plan({ employmentStart: null }).requiresReview,
  true,
);

pass("Unknown employment requires review");

assert.equal(
  plan({ context: null }).requiresReview,
  true,
);

pass("Missing historical context requires review");

const unknown = plan({
  attendanceObligation: null,
  reportObligation: null,
});

assert.equal(unknown.proposal.attendanceRequired, null);
assert.equal(unknown.proposal.dailyReportRequired, null);

pass("Permissions alone do not create obligations");

const optional = plan({
  attendanceObligation: false,
  reportObligation: false,
});

assert.equal(optional.proposal.expectedMinutes, 0);
assert.equal(optional.proposal.dailyReportRequired, false);

pass("Explicit non-required obligations preserved");

const mismatch = plan({
  context: {
    ...context,
    permissions: [],
  },
});

assert.equal(mismatch.proposal.expectedMinutes, null);
assert.equal(mismatch.requiresReview, true);

pass("Historical permission mismatch requires review");

const leaveBase: KpiLeavePolicyInput = {
  id: 1,
  type: "ANNUAL",
  status: "APPROVED",
  period: "FULL_DAY",
  startDate: new Date("2026-04-06T00:00:00Z"),
  endDate: new Date("2026-04-06T00:00:00Z"),
  startTime: null,
  endTime: null,
  attendanceStatus: "OK",
};

function classify(
  changes: Partial<KpiLeavePolicyInput> = {},
) {
  return kpiLeavePolicyService.classify({
    ...leaveBase,
    ...changes,
  });
}

const approved = classify();

assert.equal(approved.leave?.decision, "APPLY");

pass("Approved checked leave accepted");

assert.equal(
  classify({ attendanceStatus: "VALID" }).leave?.decision,
  "APPLY",
);

pass("Manager-confirmed leave accepted");

assert.equal(
  classify({ attendanceStatus: "WORKED" }).leave?.decision,
  "WORKED",
);

pass("Worked leave not deducted");

assert.equal(
  classify({ attendanceStatus: "CONFLICT" }).leave?.decision,
  "REVIEW",
);

pass("Unresolved leave conflict requires review");

assert.equal(
  classify({ attendanceStatus: null }).leave?.decision,
  "REVIEW",
);

pass("Unchecked leave requires review");

assert.equal(
  classify({ status: "PENDING" }).leave?.decision,
  "REVIEW",
);

pass("Pending leave requires review");

assert.equal(
  classify({ status: "MANAGER_APPROVED" }).leave?.decision,
  "REVIEW",
);

pass("Leave awaiting final approval requires review");

assert.equal(
  classify({ status: "REJECTED" }).leave,
  null,
);

pass("Rejected leave ignored");

assert.equal(
  classify({ status: "CANCELLED" }).leave,
  null,
);

pass("Cancelled leave ignored");

assert.equal(
  classify({ type: "ABSENCE" }).leave?.decision,
  "REVIEW",
);

pass("Absence cannot automatically exempt attendance");

assert.equal(
  classify({ type: "DUTY" }).leave?.decision,
  "REVIEW",
);

pass("Duty leave requires separate policy");

assert.equal(
  classify({ type: null }).leave?.decision,
  "REVIEW",
);

pass("Unknown leave type requires review");

const fullLeave = plan({
  leaves: [approved.leave!],
  reportObligation: false,
});

assert.equal(fullLeave.proposal.expectedMinutes, 0);

pass("Verified full day leave deducted");

const partial = classify({
  period: "HOURS",
  startTime: "14:00",
  endTime: "16:00",
});

const partialDay = plan({
  leaves: [partial.leave!],
});

assert.equal(partialDay.proposal.expectedMinutes, 405);
assert.equal(partialDay.proposal.dailyReportRequired, null);

pass("Partial leave deducted without assuming report exemption");

const customPartial = plan({
  context: {
    ...context,
    dailyTargetMinutes: 260,
    workType: "PART_TIME",
  },
  leaves: [partial.leave!],
});

assert.equal(customPartial.proposal.expectedMinutes, null);
assert.equal(customPartial.requiresReview, true);

pass("Custom schedule partial leave requires review");

const conflictDay = plan({
  leaves: [
    classify({
      attendanceStatus: "CONFLICT",
    }).leave!,
  ],
});

assert.equal(conflictDay.proposal.expectedMinutes, null);
assert.equal(conflictDay.proposal.dailyReportRequired, null);

pass("Leave conflict prevents automatic obligation calculation");

const workedDay = plan({
  leaves: [
    classify({
      attendanceStatus: "WORKED",
    }).leave!,
  ],
});

assert.equal(workedDay.proposal.expectedMinutes, 520);

pass("Worked leave preserves normal attendance target");

const overlappingLeaves = plan({
  leaves: [
    partial.leave!,
    {
      ...partial.leave!,
      id: 2,
    },
  ],
});

assert.equal(
  overlappingLeaves.proposal.expectedMinutes,
  405,
);

pass("Overlapping leave intervals not deducted twice");

const invalidLeave = plan({
  leaves: [
    {
      ...partial.leave!,
      startTime: "16:00",
      endTime: "14:00",
    },
  ],
});

assert.equal(invalidLeave.proposal.expectedMinutes, null);
assert.equal(invalidLeave.requiresReview, true);

pass("Invalid leave interval requires review");

assert.throws(
  () => plan({ date: "2026-04-31" }),
);

pass("Invalid planner calendar date rejected");

assert.throws(
  () => plan({
    employmentStart: "2026-04-10",
    employmentEnd: "2026-04-01",
  }),
);

pass("Reversed employment dates rejected");

console.log(
  `\n${passed} KPI planner and leave policy checks passed.`,
);