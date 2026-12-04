import assert from "node:assert/strict";

import {
  kpiOfferService,
  type KpiOfferInput,
  type KpiOfferEvent,
} from "../services/kpi-offer.service.js";

const offer = (id: number) => ({
  id,
  deactivatedAt: null,
  deactivationReason: null,
});

const event = (
  id: number,
  offerId: number,
  type: string,
  document: string | null = "offer",
  actorId: number | null = 75,
): KpiOfferEvent => ({
  id,
  offerId,
  type,
  document,
  actorId,
  createdAt: new Date("2026-11-10T10:00:00Z"),
});

const calculate = (
  overrides: Partial<KpiOfferInput> = {},
) => kpiOfferService.calculate({
  userId: 75,
  offers: [],
  events: [],
  history: [],
  applicable: true,
  ...overrides,
});

let passed = 0;

function test(name: string, run: () => void) {
  run();
  passed++;
  console.log(`PASS: ${name}`);
}

test("Created offers counted", () => {
  const r = calculate({
    offers: [offer(1), offer(2)],
  });

  assert.equal(r.metrics.OFFER_CREATED_COUNT, 2);
});

test("Duplicate offer ignored", () => {
  const r = calculate({
    offers: [offer(1), offer(1)],
  });

  assert.equal(r.observedCreatedOffers, 1);
});

test("Offer update not counted", () => {
  const r = calculate({
    events: [event(1, 10, "UPDATED")],
  });

  assert.equal(r.observedCreatedOffers, 0);
});

test("Email send record counted", () => {
  const r = calculate({
    events: [event(1, 10, "EMAILED")],
  });

  assert.equal(r.observedFirstSendRecords, 1);
  assert.equal(r.observedEmailEvents, 1);
});

test("WhatsApp share record counted", () => {
  const r = calculate({
    events: [event(1, 10, "WHATSAPP_SHARED")],
  });

  assert.equal(r.observedFirstSendRecords, 1);
  assert.equal(r.observedWhatsappEvents, 1);
});

test("Repeated sending counted once", () => {
  const r = calculate({
    events: [
      event(1, 10, "EMAILED"),
      event(2, 10, "WHATSAPP_SHARED"),
    ],
  });

  assert.equal(r.observedFirstSendRecords, 1);
  assert.equal(r.repeatedSends, 1);
});

test("Previous period sending not counted twice", () => {
  const previous = {
    ...event(1, 10, "EMAILED"),
    createdAt: new Date("2026-10-10T10:00:00Z"),
  };

  const r = calculate({
    events: [event(2, 10, "EMAILED")],
    history: [previous],
  });

  assert.equal(r.observedFirstSendRecords, 0);
  assert.equal(r.repeatedSends, 1);
});

test("First sender attribution", () => {
  const r = calculate({
    history: [
      event(1, 10, "EMAILED", "offer", 58),
    ],
    events: [
      event(2, 10, "EMAILED"),
    ],
  });

  assert.equal(r.observedFirstSendRecords, 0);
});

test("Contract document email excluded", () => {
  const r = calculate({
    events: [
      event(1, 10, "EMAILED", "contract"),
    ],
  });

  assert.equal(r.observedFirstSendRecords, 0);
});

test("Download not counted", () => {
  const r = calculate({
    events: [
      event(1, 10, "PDF_DOWNLOADED"),
      event(2, 10, "WORD_DOWNLOADED"),
    ],
  });

  assert.equal(r.observedFirstSendRecords, 0);
});

test("Contract creation counted", () => {
  const r = calculate({
    events: [
      event(1, 10, "CONTRACT_CREATED", "contract"),
    ],
  });

  assert.equal(r.observedContractCreations, 1);
});

test("Contract update excluded", () => {
  const r = calculate({
    events: [
      event(1, 10, "CONTRACT_UPDATED", "contract"),
    ],
  });

  assert.equal(r.observedContractCreations, 0);
  assert.equal(r.contractUpdates, 1);
});

test("Repeated contract creation counted once", () => {
  const r = calculate({
    events: [
      event(1, 10, "CONTRACT_CREATED", "contract"),
      event(2, 10, "CONTRACT_CREATED", "contract"),
    ],
  });

  assert.equal(r.observedContractCreations, 1);
});

test("Test offer excluded from preview", () => {
  const r = calculate({
    offers: [{
      id: 1,
      deactivatedAt: new Date(),
      deactivationReason: "Deneme",
    }],
  });

  assert.equal(r.observedExcludedOffers, 1);
  assert.equal(r.observedEligibleCreatedOffers, 0);
  assert.equal(r.metrics.OFFER_CREATED_COUNT, null);
});

test("Invalid offer excluded from preview", () => {
  const r = calculate({
    offers: [{
      id: 1,
      deactivatedAt: new Date(),
      deactivationReason: "Hatalı oluşturuldu",
    }],
  });

  assert.equal(r.observedExcludedOffers, 1);
});

test("Reactivation is not new offer", () => {
  const r = calculate({
    events: [
      event(1, 10, "REACTIVATED"),
    ],
  });

  assert.equal(r.observedCreatedOffers, 0);
});

test("Duplicate event ignored", () => {
  const e = event(1, 10, "EMAILED");

  const r = calculate({
    events: [e, e],
  });

  assert.equal(r.observedEmailEvents, 1);
});

test("Unknown actor requires review", () => {
  const r = calculate({
    history: [
      event(1, 10, "EMAILED", "offer", null),
    ],
  });

  assert.equal(r.unattributedEvents, 1);
});

test("Unverified obligations excluded", () => {
  const r = calculate({
    applicable: false,
    offers: [offer(1)],
  });

  for (const value of Object.values(r.metrics)) {
    assert.equal(value, null);
  }
});

test("Delivery and signature not assumed", () => {
  const r = calculate({
    events: [
      event(1, 10, "EMAILED"),
      event(2, 10, "CONTRACT_CREATED", "contract"),
    ],
  });

  assert.equal(r.metrics.OFFER_SENT_COUNT, null);
  assert.equal(r.metrics.OFFER_CONTRACTED_COUNT, null);
});

test("Empty period", () => {
  const r = calculate();

  assert.equal(r.observedCreatedOffers, 0);
  assert.equal(r.observedFirstSendRecords, 0);
  assert.equal(r.observedContractCreations, 0);
  assert.equal(r.metrics.OFFER_CREATED_COUNT, 0);
});

console.log(`\n${passed} offer tests passed.`);