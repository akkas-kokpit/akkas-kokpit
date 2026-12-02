export interface KpiOfferEvent {
  id: number;
  offerId: number;
  actorId: number | null;
  type: string;
  document: string | null;
  createdAt: Date;
}

export interface KpiOfferInput {
  userId: number;

  offers: readonly {
    id: number;
    deactivatedAt: Date | null;
    deactivationReason: string | null;
  }[];

  events: readonly KpiOfferEvent[];
  history: readonly KpiOfferEvent[];

  applicable: boolean;
}

export class KpiOfferService {
  calculate(input: KpiOfferInput) {
    const offers = [
      ...new Map(
        input.offers.map((offer) => [offer.id, offer]),
      ).values(),
    ];

    const excludedOffers = offers.filter(
      (offer) =>
        offer.deactivatedAt !== null &&
        (
          offer.deactivationReason === "Deneme" ||
          offer.deactivationReason === "Hatalı oluşturuldu"
        ),
    );

    const excludedIds = new Set(
      excludedOffers.map((offer) => offer.id),
    );

    const validOffers = offers.filter(
      (offer) => !excludedIds.has(offer.id),
    );

    const events = [
      ...new Map(
        input.events
          .filter((event) => event.actorId === input.userId)
          .map((event) => [event.id, event]),
      ).values(),
    ];

    const history = [
      ...new Map(
        [...input.history, ...events].map(
          (event) => [event.id, event],
        ),
      ).values(),
    ].sort(
      (a, b) =>
        a.createdAt.getTime() - b.createdAt.getTime() ||
        a.id - b.id,
    );

    const isOfferSend = (event: KpiOfferEvent) =>
      event.document === "offer" &&
      (
        event.type === "EMAILED" ||
        event.type === "WHATSAPP_SHARED"
      );

    const firstSend = new Map<number, KpiOfferEvent>();
    const firstContract = new Map<number, KpiOfferEvent>();

    for (const event of history) {
      if (
        isOfferSend(event) &&
        !firstSend.has(event.offerId)
      ) {
        firstSend.set(event.offerId, event);
      }

      if (
        event.type === "CONTRACT_CREATED" &&
        !firstContract.has(event.offerId)
      ) {
        firstContract.set(event.offerId, event);
      }
    }

    const sentIds = new Set<number>();
    const contractedIds = new Set<number>();

    let repeatedSends = 0;
    let contractUpdates = 0;
    let emailEvents = 0;
    let whatsappEvents = 0;
    let unattributedEvents = 0;

    for (const event of events) {
      if (isOfferSend(event)) {
        if (event.type === "EMAILED") {
          emailEvents++;
        } else {
          whatsappEvents++;
        }

        const first = firstSend.get(event.offerId);

        if (first?.id === event.id) {
          sentIds.add(event.offerId);
        } else {
          repeatedSends++;
        }
      }

      if (
        event.type === "CONTRACT_CREATED" &&
        firstContract.get(event.offerId)?.id === event.id
      ) {
        contractedIds.add(event.offerId);
      }

      if (event.type === "CONTRACT_UPDATED") {
        contractUpdates++;
      }
    }

    for (const event of history) {
      if (
        event.actorId === null &&
        (
          isOfferSend(event) ||
          event.type === "CONTRACT_CREATED"
        )
      ) {
        unattributedEvents++;
      }
    }

    const reviewReasons: string[] = [];

    if (!input.applicable) {
      reviewReasons.push("OFFER_OBLIGATION_NOT_VERIFIED");
    }

    if (excludedOffers.length > 0) {
      reviewReasons.push("EXCLUDED_TEST_OR_INVALID_OFFERS");
    }

    if (unattributedEvents > 0) {
      reviewReasons.push("UNATTRIBUTED_OFFER_EVENTS");
    }

    if (offers.some((offer) => offer.deactivatedAt !== null)) {
      reviewReasons.push("DEACTIVATION_POLICY_NOT_VERIFIED");
    }

    if (sentIds.size > 0) {
      reviewReasons.push("DELIVERY_NOT_VERIFIED");
    }

    if (contractedIds.size > 0) {
      reviewReasons.push("CONTRACT_SIGNATURE_NOT_VERIFIED");
    }

    return {
      observedCreatedOffers: offers.length,
      observedEligibleCreatedOffers: validOffers.length,
      observedExcludedOffers: excludedOffers.length,

      observedFirstSendRecords: sentIds.size,
      observedContractCreations: contractedIds.size,

      observedEmailEvents: emailEvents,
      observedWhatsappEvents: whatsappEvents,
      repeatedSends,
      contractUpdates,
      unattributedEvents,

      reviewReasons,

      metrics: {
        OFFER_CREATED_COUNT:
          input.applicable &&
          !offers.some((offer) => offer.deactivatedAt !== null)
            ? validOffers.length
            : null,

        OFFER_SENT_COUNT: null,
        OFFER_CONTRACTED_COUNT: null,
      },
    };
  }
}

export const kpiOfferService =
  new KpiOfferService();