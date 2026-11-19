import { OfferController } from "../../controllers/offer.controller.js";
import { OfferService } from "../../services/offer.service.js";

const offerService = new OfferService();

export const offerController = new OfferController(offerService);
