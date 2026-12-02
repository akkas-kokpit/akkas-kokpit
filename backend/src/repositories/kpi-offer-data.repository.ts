import { prisma } from "../config/env.js";
import { getDayRange } from "../services/pdks.service.js";

export class KpiOfferDataRepository {
  async getEmployeeData(
    userId: number,
    startDate: string,
    endDate: string,
  ) {
    if (!Number.isSafeInteger(userId) || userId < 1) {
      throw new Error("Invalid user ID.");
    }

    const { start } = getDayRange(startDate);
    const { end } = getDayRange(endDate);

    if (startDate > endDate) {
      throw new Error("Invalid offer date range.");
    }

    const rangeDays =
      (end.getTime() - start.getTime()) / 86_400_000;

    if (rangeDays > 366) {
      throw new Error("Offer range exceeds 366 days.");
    }

    return prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          isActive: true,
        },
      });

      if (!user) {
        throw new Error("Employee not found.");
      }

      const offers = await tx.offer.findMany({
        where: {
          createdById: userId,
          createdAt: {
            gte: start,
            lt: end,
          },
        },
        select: {
          id: true,
          createdById: true,
          createdAt: true,
          offerDate: true,
          status: true,
          deactivatedAt: true,
          deactivationReason: true,
        },
        orderBy: [
          { createdAt: "asc" },
          { id: "asc" },
        ],
      });

      const events = await tx.offerEvent.findMany({
        where: {
          actorId: userId,
          createdAt: {
            gte: start,
            lt: end,
          },
        },
        select: {
          id: true,
          offerId: true,
          actorId: true,
          type: true,
          document: true,
          createdAt: true,

          offer: {
            select: {
              id: true,
              createdById: true,
              createdAt: true,
              status: true,
              deactivatedAt: true,
              deactivationReason: true,
            },
          },
        },
        orderBy: [
          { createdAt: "asc" },
          { id: "asc" },
        ],
      });

      const offerIds = [
        ...new Set([
          ...offers.map((offer) => offer.id),
          ...events.map((event) => event.offerId),
        ]),
      ];

      const history = await tx.offerEvent.findMany({
        where: {
          offerId: { in: offerIds },
          createdAt: { lt: end },
          type: {
            in: [
              "EMAILED",
              "WHATSAPP_SHARED",
              "CONTRACT_CREATED",
              "CONTRACT_UPDATED",
              "DEACTIVATED",
              "REACTIVATED",
            ],
          },
        },
        select: {
          id: true,
          offerId: true,
          actorId: true,
          type: true,
          document: true,
          createdAt: true,
        },
        orderBy: [
          { createdAt: "asc" },
          { id: "asc" },
        ],
      });

      const contracts = await tx.offerContract.findMany({
        where: {
          offerId: { in: offerIds },
        },
        select: {
          id: true,
          offerId: true,
          createdById: true,
          createdAt: true,
          updatedAt: true,
          contractDate: true,
        },
        orderBy: [
          { createdAt: "asc" },
          { id: "asc" },
        ],
      });

      return {
        user,
        startDate,
        endDate,
        offers,
        events,
        history,
        contracts,
      };
    }, {
      isolationLevel: "RepeatableRead",
    });
  }
}

export const kpiOfferDataRepository =
  new KpiOfferDataRepository();