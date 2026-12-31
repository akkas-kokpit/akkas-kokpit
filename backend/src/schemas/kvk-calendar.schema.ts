import { z } from "zod";

import { isValidDateString } from "../utils/istanbul-date.js";

/* KVK ziyaret takvimi isteklerinin kontrolleri */

const month = z.string({ error: "Ay seçin." }).regex(/^20\d{2}-(0[1-9]|1[0-2])$/, "Ay geçersiz.");

/** ?uzman=5: başkasının listesi ve Excel'i */
export const kvkOwnerQuery = z.object({ uzman: z.coerce.number({ error: "Uzman seçin." }).int().positive().optional() });

/** ?ay=2026-12&uzman=5 (uzman: başkasının takvimi, "kvk-calendar:view-all" ister) */
export const kvkCalendarQuery = z.object({
  ay: month,
  uzman: z.coerce.number({ error: "Uzman seçin." }).int().positive().optional(),
});
export const submitKvkPlanBody = z.object({ month });
export const seenKvkPlanBody = z.object({ month, expertId: z.number().int().positive() });
export const seenKvkPlanSchema = z.object({ body: seenKvkPlanBody });
export const submitKvkPlanSchema = z.object({ body: submitKvkPlanBody });
export const kvkCalendarQuerySchema = z.object({ query: kvkCalendarQuery });

/** Yazısı boş gelen hücre silinir */
export const saveKvkCellsBody = z.object({
  cells: z
    .array(
      z.object({
        /** Kimin takvimi; yoksa kendisi. Başkasınınki "kvk-calendar:view-all" ister */
        expertId: z.number().int().positive().optional(),
        /** Ekranda görünen eski yazı: arada başkası değiştirdiyse üstüne yazılmaz */
        was: z.string().optional(),
        date: z.string({ error: "Gün seçin." }).refine(isValidDateString, "Tarih geçersiz."),
        row: z.number().int().min(0).max(29, "Bir güne en fazla 30 satır yazılabilir."),
        text: z.string().trim().max(120, "Bir hücreye en fazla 120 karakter yazılabilir."),
        status: z.enum(["PLANNED", "DONE", "MISSED"], { error: "Durum geçersiz." }).default("PLANNED"),
        note: z.string().trim().max(500, "Not en fazla 500 karakter olabilir.").nullable().default(null),
      }),
    )
    .min(1)
    .max(1000, "Bir seferde en fazla 1000 hücre yazılabilir."),
});
export const saveKvkCellsSchema = z.object({ body: saveKvkCellsBody });

const firmId = z.coerce.number({ error: "Firma seçin." }).int("Firma seçin.").positive("Firma seçin.");
const shortName = z
  .string()
  .trim()
  .max(60, "Kısa ad en fazla 60 karakter olabilir.")
  .transform((value) => value || null)
  .nullable();

/** Boş gönderilirse otomatik ada dönülür */
export const renameKvkFirmBody = z.object({ shortName });
export const renameKvkFirmSchema = z.object({ params: z.object({ id: firmId }), body: renameKvkFirmBody });

export const listKvkFirmsBody = z.object({ firms: z.array(z.object({ id: firmId, shortName })).min(1).max(500) });
export const listKvkFirmsSchema = z.object({ body: listKvkFirmsBody });
