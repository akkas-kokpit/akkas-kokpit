
import { z } from "zod";

import { isValidDateString } from "../utils/istanbul-date.js";

const dateString = z
  .string()
  .refine(isValidDateString, "Tarih YYYY-AA-GG biçiminde olmalıdır.");

const description = z
  .string()
  .trim()
  .min(1, "Açıklama zorunludur.")
  .max(2000, "Açıklama en fazla 2000 karakter olabilir.");

const entryIdParams = z.object({
  id: z.coerce.number().int().positive("Geçersiz kayıt numarası."),
});

export const myDaySchema = z.object({
  query: z.object({
    date: dateString.optional(),
  }),
});

export const createDailyEntrySchema = z.object({
  body: z.object({
    entryDate: dateString,
    description,
  }),
});

export const updateDailyEntrySchema = z.object({
  params: entryIdParams,
  body: z.object({
    description,
  }),
});

export const dailyEntryIdSchema = z.object({
  params: entryIdParams,
});
