import { z } from "zod";

import { isValidDateString } from "../utils/istanbul-date.js";

const dateString = z
  .string()
  .refine(isValidDateString, "Tarih YYYY-AA-GG biçiminde olmalıdır.");

const timeString = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Saat SS:DD biçiminde olmalıdır.");

/** Boş ya da yalnızca boşluk olan metni null yapar */
const optionalText = (max: number) =>
  z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? null : value,
    z.string().trim().max(max).nullable(),
  );

const salesService = z.enum(
  [
    "YTB",
    "STS",
    "OSGB",
    "MARKA",
    "YURT_DISI_MARKA",
    "ISO",
    "CE_TSE",
    "KVKK",
    "KOSGEB",
    "KARBON",
  ],
  { error: "Geçerli bir hizmet seçilmelidir." },
);

const visitIdParams = z.object({
  id: z.coerce.number().int().positive("Geçersiz ziyaret numarası."),
});

const visitInput = z.object({
  date: dateString,
  time: timeString,
  firmName: z
    .string()
    .trim()
    .min(1, "Firma adı zorunludur.")
    .max(200, "Firma adı en fazla 200 karakter olabilir."),
  address: optionalText(500),
  employeeCount: z.number().int().min(0).nullable(),
  contactName: z
    .string()
    .trim()
    .min(1, "Görüşülen kişi zorunludur.")
    .max(150, "Görüşülen kişi en fazla 150 karakter olabilir."),
  contactTitle: optionalText(150),
  phone: optionalText(50),
   email: z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? null : value,
    z
      .string()
      .trim()
      .email("E-posta adresi geçerli olmalıdır.")
      .max(254)
      .nullable(),
  ),
  notes: optionalText(5000),
  potentialJobs: optionalText(5000),
  services: z.array(salesService),
});

export const mySalesVisitDaySchema = z.object({
  query: z.object({
    date: dateString.optional(),
  }),
});

export const createSalesVisitSchema = z.object({
  body: visitInput,
});

export const updateSalesVisitSchema = z.object({
  params: visitIdParams,
  body: visitInput,
});

export const submitSalesVisitDaySchema = z.object({
  body: z.object({
    date: dateString,
  }),
});

export const salesVisitIdSchema = z.object({
  params: visitIdParams,
});

export const listSalesVisitsSchema = z.object({
  query: z
    .object({
      from: dateString,
      to: dateString,
    })
    .refine((data) => data.from <= data.to, {
      message: "Başlangıç tarihi bitiş tarihinden sonra olamaz.",
      path: ["to"],
    }),
});

export const searchSalesVisitsSchema = z.object({
  query: z.object({
    q: z.string().trim().min(1, "Arama metni zorunludur.").max(200),
  }),
});

export const salesVisitFirmHistorySchema = z.object({
  query: z.object({
    firmName: z.string().trim().min(1, "Firma adı zorunludur.").max(200),
  }),
});
export const teamSalesVisitDaySchema = z.object({
  query: z.object({
    date: dateString,
  }),
});