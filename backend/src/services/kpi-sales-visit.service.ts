export interface KpiSalesVisitInput {
  visits: readonly {
    id: number;
    repId: number;
    date: Date;
    meetingType: "IN_PERSON" | "ONLINE" | "PHONE" | null;
  }[];

  visitDays: readonly {
    userId: number;
    date: Date;
    status: "DRAFT" | "SUBMITTED";
    submittedAt: Date | null;
  }[];

  applicable: boolean;
}

export class KpiSalesVisitService {
  calculate(input: KpiSalesVisitInput) {
    const key = (userId: number, date: Date) =>
      `${userId}|${date.toISOString().slice(0, 10)}`;

    const submittedDays = new Set<string>();
    const draftDays = new Set<string>();
    const invalidDays = new Set<string>();

    for (const day of input.visitDays) {
      const dayKey = key(day.userId, day.date);

      if (day.status === "SUBMITTED") {
        if (
          day.submittedAt === null ||
          !Number.isFinite(day.submittedAt.getTime())
        ) {
          invalidDays.add(dayKey);
        } else {
          submittedDays.add(dayKey);
        }
      } else {
        draftDays.add(dayKey);
      }
    }

    const seen = new Set<number>();
    const visitedSubmittedDays = new Set<string>();

    let submittedVisits = 0;
    let unsubmittedVisits = 0;
    let inPerson = 0;
    let online = 0;
    let phone = 0;
    let unknownMeetingType = 0;
    let duplicateVisits = 0;

    for (const visit of input.visits) {
      if (seen.has(visit.id)) {
        duplicateVisits++;
        continue;
      }

      seen.add(visit.id);

      const visitKey = key(visit.repId, visit.date);

      if (!submittedDays.has(visitKey)) {
        unsubmittedVisits++;
        continue;
      }

      submittedVisits++;
      visitedSubmittedDays.add(visitKey);

      switch (visit.meetingType) {
        case "IN_PERSON":
          inPerson++;
          break;

        case "ONLINE":
          online++;
          break;

        case "PHONE":
          phone++;
          break;

        default:
          unknownMeetingType++;
      }
    }

    const emptySubmittedDays =
      [...submittedDays].filter(
        (day) => !visitedSubmittedDays.has(day),
      ).length;

    const reviewReasons: string[] = [];

    if (!input.applicable) {
      reviewReasons.push(
        "SALES_OBLIGATION_NOT_VERIFIED",
      );
    }

    if (unknownMeetingType > 0) {
      reviewReasons.push("UNKNOWN_MEETING_TYPE");
    }

    if (invalidDays.size > 0) {
      reviewReasons.push("INVALID_SUBMISSION_DATA");
    }

    if (emptySubmittedDays > 0) {
      reviewReasons.push("EMPTY_SUBMITTED_DAY");
    }

    const totalsApplicable =
      input.applicable && invalidDays.size === 0;

    const typeApplicable =
      totalsApplicable && unknownMeetingType === 0;

    const reportsApplicable =
      totalsApplicable && emptySubmittedDays === 0;

    return {
      observedTotalVisits: seen.size,
      observedSubmittedVisits: submittedVisits,
      observedUnsubmittedVisits: unsubmittedVisits,

      observedInPerson: inPerson,
      observedOnline: online,
      observedPhone: phone,
      unknownMeetingType,

      observedSubmittedReports: submittedDays.size,
      observedDraftReports: draftDays.size,

      duplicateVisits,
      invalidSubmissionDays: invalidDays.size,
      emptySubmittedDays,

      reviewReasons,

      metrics: {
        SALES_VISIT_TOTAL_COUNT:
          totalsApplicable ? submittedVisits : null,

        SALES_VISIT_IN_PERSON_COUNT:
          typeApplicable ? inPerson : null,

        SALES_VISIT_ONLINE_COUNT:
          typeApplicable ? online : null,

        SALES_VISIT_PHONE_COUNT:
          typeApplicable ? phone : null,

        SALES_VISIT_REPORT_COUNT:
          reportsApplicable ? submittedDays.size : null,
      },
    };
  }
}

export const kpiSalesVisitService =
  new KpiSalesVisitService();