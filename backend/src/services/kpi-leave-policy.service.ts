import type {
  KpiPlannerLeave,
} from "./kpi-work-day-planner.service.js";

export interface KpiLeavePolicyInput {
  id: number;
  type: string | null;
  status: string;
  period: "FULL_DAY" | "MORNING" | "AFTERNOON" | "HOURS";
  startDate: Date;
  endDate: Date;
  startTime: string | null;
  endTime: string | null;
  attendanceStatus: string | null;
}

export class KpiLeavePolicyService {
  classify(input: KpiLeavePolicyInput) {
    let decision: KpiPlannerLeave["decision"];
    let reason: string;

    if (
      input.status === "REJECTED" ||
      input.status === "CANCELLED"
    ) {
      return {
        leave: null,
        reason: "INACTIVE_LEAVE",
      };
    }

    if (
      input.status === "PENDING" ||
      input.status === "MANAGER_APPROVED"
    ) {
      decision = "REVIEW";
      reason = "LEAVE_APPROVAL_PENDING";
    } else if (input.status !== "APPROVED") {
      decision = "REVIEW";
      reason = "UNKNOWN_LEAVE_STATUS";
    } else if (input.attendanceStatus === "CONFLICT") {
      decision = "REVIEW";
      reason = "UNRESOLVED_LEAVE_CONFLICT";
    } else if (input.attendanceStatus === "WORKED") {
      decision = "WORKED";
      reason = "LEAVE_CANCELLED_DUE_TO_WORK";
    } else if (input.type === "ABSENCE") {
      decision = "REVIEW";
      reason = "ABSENCE_POLICY_REQUIRES_REVIEW";
    } else if (
      input.type === null ||
      ![
        "ANNUAL",
        "SICK",
        "UNPAID",
        "UNPAID_MATERNITY",
        "OTHER_UNPAID",
        "DISABLED_CHILD",
        "EXCUSE",
      ].includes(input.type)
    ) {
      decision = "REVIEW";
      reason = "LEAVE_TYPE_REQUIRES_REVIEW";
    } else if (
      input.attendanceStatus === "OK" ||
      input.attendanceStatus === "VALID"
    ) {
      decision = "APPLY";
      reason = "VERIFIED_APPROVED_LEAVE";
    } else {
      decision = "REVIEW";
      reason = "LEAVE_ATTENDANCE_NOT_VERIFIED";
    }

    const leave: KpiPlannerLeave = {
      id: input.id,
      startDate:
        input.startDate.toISOString().slice(0, 10),
      endDate:
        input.endDate.toISOString().slice(0, 10),
      period: input.period,
      startTime: input.startTime,
      endTime: input.endTime,
      decision,
    };

    return { leave, reason };
  }
}

export const kpiLeavePolicyService =
  new KpiLeavePolicyService();