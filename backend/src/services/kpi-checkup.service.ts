export interface KpiCheckupInput {
  forms: readonly {
    id: number;
  }[];

  reportFiles: readonly {
    id: number;
    checkupId: number;
    kind: "GENERATED" | "UPLOADED";
  }[];

  approvals: readonly {
    id: number;
    checkupId: number;
    sourceFileId: number;
  }[];

  formApplicable: boolean;
  reportApplicable: boolean;
}

export class KpiCheckupService {
  calculate(input: KpiCheckupInput) {
    const formIds = new Set(
      input.forms.map((form) => form.id),
    );

    const uploadedFiles = input.reportFiles.filter(
      (file) => file.kind === "UPLOADED",
    );

    const uploadedFileIds = new Set(
      uploadedFiles.map((file) => file.id),
    );

    const reportIds = new Set(
      uploadedFiles.map((file) => file.checkupId),
    );

    const approvalIds = new Set(
      input.approvals.map((approval) => approval.id),
    );

    const approvedCheckupIds = new Set(
      input.approvals.map(
        (approval) => approval.checkupId,
      ),
    );

    return {
      observedCreatedForms: formIds.size,

      observedUploadedFiles: uploadedFileIds.size,

      observedPreparedReports: reportIds.size,

      duplicateReportVersions:
        uploadedFileIds.size - reportIds.size,

      observedGeneratedFiles: new Set(
        input.reportFiles
          .filter((file) => file.kind === "GENERATED")
          .map((file) => file.id),
      ).size,

      observedApprovals: approvalIds.size,

      observedApprovedCheckups:
        approvedCheckupIds.size,

      formApplicable: input.formApplicable,

      reportApplicable: input.reportApplicable,

      metrics: {
        CHECKUP_CREATED_COUNT:
          input.formApplicable
            ? formIds.size
            : null,

        CHECKUP_REPORT_COUNT:
          input.reportApplicable
            ? reportIds.size
            : null,
      },
    };
  }
}

export const kpiCheckupService =
  new KpiCheckupService();