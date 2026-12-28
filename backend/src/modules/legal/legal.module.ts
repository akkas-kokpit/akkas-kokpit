import { LegalDebtController } from "../../controllers/legal-debt.controller.js";
import { LegalController } from "../../controllers/legal.controller.js";
import { LegalDebtRepository } from "../../repositories/legal-debt.repository.js";
import { LegalRepository } from "../../repositories/legal.repository.js";
import { LegalDebtService } from "../../services/legal-debt.service.js";
import { LegalService } from "../../services/legal.service.js";

const service = new LegalService(new LegalRepository());

export const legalController = new LegalController(service);
/** Özel Dosyalar: aynı işlemler, yalnızca özel dosyalarda */
export const legalPrivateController = new LegalController(service, true);

export const legalDebtController = new LegalDebtController(
    new LegalDebtService(new LegalDebtRepository(), service),
);
