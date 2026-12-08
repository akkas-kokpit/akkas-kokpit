import {
  kpiSalesVisitDataRepository,
} from "../repositories/kpi-sales-visit-data.repository.js";

import {
  kpiSalesVisitService,
} from "./kpi-sales-visit.service.js";

export class KpiSalesVisitEvaluationService {
  async evaluate(
    userId: number,
    startDate: string,
    endDate: string,
    obligationVerified = false,
  ) {
    const data =
      await kpiSalesVisitDataRepository.getEmployeeData(
        userId,
        startDate,
        endDate,
      );

    const result = kpiSalesVisitService.calculate({
      visits: data.visits,
      visitDays: data.visitDays,
      applicable: obligationVerified,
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

export const kpiSalesVisitEvaluationService =
  new KpiSalesVisitEvaluationService();