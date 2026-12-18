import { z } from "zod";

import { PAYROLL_PARAMS } from "../constants/payroll-params.js";
import { isValidDateString } from "../utils/istanbul-date.js";

/** Tutarlar metin olarak gelir ("34000.00"): kuruş kaybı olmasın diye */
const amount = (label: string) =>
  z
    .string()
    .trim()
    .regex(/^\d{1,12}(\.\d{1,2})?$/, `${label} geçerli bir tutar olmalıdır.`);

const year = z.coerce
  .number()
  .int()
  .refine((value) => value in PAYROLL_PARAMS, "Bu yılın bordro parametreleri tanımlı değil.");

const date = (label: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${label} YYYY-AA-GG biçiminde olmalıdır.`)
    .refine(isValidDateString, `${label} geçerli bir tarih olmalıdır.`);

/** Aylık bordro: brütten nete ya da netten brüte */
export const monthlyPayrollSchema = z.object({
  body: z.object({
    mode: z.enum(["gross", "net"]),
    amount: amount("Tutar"),
    year,
    month: z.coerce.number().int().min(1).max(12),
    premiumDays: z.coerce.number().int().min(0).max(30).default(30),
    cumulativeTaxBaseBefore: amount("Önceki kümülatif matrah").default("0"),
    besEnrolled: z.boolean().default(false),
    disabilityDegree: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).default(0),
    treasuryDiscount: z.enum(["none", "standard", "manufacturing"]).default("standard"),
  }),
});

/** Kıdem ve ihbar tazminatı */
export const severanceSchema = z.object({
  body: z
    .object({
      startDate: date("Giriş tarihi"),
      endDate: date("Çıkış tarihi"),
      monthlyGross: amount("Aylık brüt ücret"),
      otherPayments: amount("Diğer ödemeler").default("0"),
      cumulativeTaxBase: amount("Kümülatif matrah").default("0"),
      unpaidLeaveDays: z.coerce.number().int().min(0).default(0),
      includeSeverance: z.boolean().default(true),
      includeNotice: z.boolean().default(true),
    })
    .refine((body) => Number(body.endDate.slice(0, 4)) in PAYROLL_PARAMS, {
      message: "Çıkış yılının bordro parametreleri (kıdem tavanı) tanımlı değil.",
      path: ["endDate"],
    })
    .refine((body) => body.endDate >= body.startDate, {
      message: "Çıkış tarihi giriş tarihinden önce olamaz.",
      path: ["endDate"],
    }),
});

export type MonthlyPayrollBody = z.infer<typeof monthlyPayrollSchema>["body"];
export type SeveranceBody = z.infer<typeof severanceSchema>["body"];
