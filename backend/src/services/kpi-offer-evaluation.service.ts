import {
  kpiOfferDataRepository,
} from "../repositories/kpi-offer-data.repository.js";

import {
  kpiOfferService,
} from "./kpi-offer.service.js";

export class KpiOfferEvaluationService {
  async evaluate(
    userId: number,
    startDate: string,
    endDate: string,
    obligationVerified = false,
  ) {
    const data =
      await kpiOfferDataRepository.getEmployeeData(
        userId,
        startDate,
        endDate,
      );

    const result = kpiOfferService.calculate({
      userId,
      offers: data.offers,
      events: data.events,
      history: data.history,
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

export const kpiOfferEvaluationService =
  new KpiOfferEvaluationService();