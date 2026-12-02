import {
  kpiCheckupDataRepository,
} from "../repositories/kpi-checkup-data.repository.js";

import {
  kpiCheckupService,
} from "./kpi-checkup.service.js";

export class KpiCheckupEvaluationService {
  async evaluate(
    userId: number,
    startDate: string,
    endDate: string,
    obligations: {
      formVerified: boolean;
      reportVerified: boolean;
    } = {
      formVerified: false,
      reportVerified: false,
    },
  ) {
    const data =
      await kpiCheckupDataRepository.getEmployeeData(
        userId,
        startDate,
        endDate,
      );

    const result = kpiCheckupService.calculate({
      forms: data.forms,
      reportFiles: data.reportFiles,
      approvals: data.approvals,
      formApplicable: obligations.formVerified,
      reportApplicable: obligations.reportVerified,
    });

    return {
      userId,
      startDate,
      endDate,
      preview: true,
      canFinalize: false,
      ...result,
    };
  }
}

export const kpiCheckupEvaluationService =
  new KpiCheckupEvaluationService();