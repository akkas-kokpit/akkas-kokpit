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
