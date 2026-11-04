import { z } from "zod";

import { isValidDateString } from "../utils/istanbul-date.js";

const dateOnly = z
  .string({ error: "Tarih seçilmelidir." })
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG biçiminde olmalıdır.")
  .refine(isValidDateString, "Geçerli bir tarih girin.");

export const dailyReportSchema = z.object({
  query: z.object({ date: dateOnly }),
});

export const weeklyReportSchema = z.object({
  /** Haftanın herhangi bir günü; rapor o haftanın pazartesisinden başlar */
  query: z.object({ start: dateOnly }),
});
export const updateManagerNoteSchema = z.object({
  params: z.object({
    assignmentId: z.coerce
      .number()
      .int("Atama ID tam sayı olmalıdır.")
      .positive("Geçerli bir atama ID girilmelidir."),
  }),

  body: z.object({
    date: dateOnly,

    // Yönetici notu isteğe bağlıdır, boş bırakılabilir.
    note: z
      .string()
      .trim()
      .max(5000, "Yönetici notu en fazla 5000 karakter olabilir.")
      .default(""),
  }),
});