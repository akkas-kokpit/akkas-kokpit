import { z } from "zod";

import { isValidDateString } from "../utils/istanbul-date.js";

export const dailyOverviewSchema = z.object({
  query: z.object({
    date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG biçiminde olmalıdır.")
      .refine(isValidDateString, "Geçerli bir tarih girin.")
      .optional(),
  }),
});
