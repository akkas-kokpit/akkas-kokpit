import type { z } from "zod";

import type { checkupBodySchema } from "../schemas/checkup.schema.js";
import type { CheckupReportSummary } from "./checkup-report.js";
import type { PersonSummary } from "./vehicle.js";

/** İstemciden gelen ham form gövdesi */
export type CheckupInput = z.input<typeof checkupBodySchema>;

/** Doğrulanmış ve temizlenmiş form verisi */
export type CheckupData = z.output<typeof checkupBodySchema>;

/** İşletme ortağı */
export type CheckupPartner = CheckupData["partners"][number];
/** Görüşülen kişi */
export type CheckupContactPerson = CheckupData["contactPersons"][number];

/** Liste ekranında gösterilen özet */
export type CheckupListItem = {
  id: number;
  companyName: string;
  naceCode: string | null;
  hazardClass: CheckupData["hazardClass"];
  contactPersons: CheckupContactPerson[];
  employeeCount: number | null;
  createdAt: string;
  updatedAt: string;
  createdBy: PersonSummary;
  updatedBy: PersonSummary;
  /** Formun doluluk oranı (0–100) */
  completionPercent: number;
  /** Firma analiz raporunun durumu */
  report: CheckupReportSummary;
};

/** Form ekranında açılan kaydın tamamı */
export type CheckupDetail = CheckupData & {
  id: number;
  createdAt: string;
  updatedAt: string;
  createdBy: PersonSummary;
  updatedBy: PersonSummary;
};