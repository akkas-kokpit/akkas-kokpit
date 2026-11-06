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

type PhoneResult = { value: string } | { error: string };

function parsePhone(input: string): PhoneResult {
  const text = input.trim();
  const hasPlus = text.startsWith("+");
  const body = hasPlus ? text.slice(1) : text;

  if (!/^[0-9\s().-]+$/.test(body)) {
    return {
      error:
        "Telefon yalnızca rakam, boşluk, parantez, nokta ve tire içerebilir.",
    };
  }

  let digits = body.replace(/\D/g, "");

  if (hasPlus) {
    if (!digits.startsWith("90")) {
      return { error: "Yalnızca +90 ile başlayan Türkiye numaraları kabul edilir." };
    }
    digits = "0" + digits.slice(2);
  } else if (digits.length === 12 && digits.startsWith("90")) {
    digits = "0" + digits.slice(2);
  } else if (digits.length === 10) {
    digits = "0" + digits;
  }

  if (digits.length !== 11) {
    return {
      error:
        "Telefon 11 haneli olmalıdır. Örnek: 0532 123 45 67 veya 0212 123 45 67",
    };
  }

  if (!/^0[2-5][0-9]{9}$/.test(digits)) {
    return {
      error:
        "Geçerli bir alan veya operatör kodu giriniz. Örnek: 0532 123 45 67",
    };
  }

  return {
    value: [
      digits.slice(0, 4),
      digits.slice(4, 7),
      digits.slice(7, 9),
      digits.slice(9),
    ].join(" "),
  };
}

const requiredPhone = z
  .string({ error: "Telefon zorunludur." })
  .trim()
  .min(1, "Telefon zorunludur.")
  .transform((value, ctx) => {
    const result = parsePhone(value);
    if ("error" in result) {
      ctx.addIssue({ code: "custom", message: result.error });
      return z.NEVER;
    }
    return result.value;
  });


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

const meetingType = z.enum(["IN_PERSON", "ONLINE", "PHONE"], {
  error: "Görüşme şekli Yüz yüze, Online ya da Telefon olmalıdır.",
});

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
  address: z
    .string({ error: "Adres zorunludur." })
    .trim()
    .min(1, "Adres zorunludur.")
    .min(10, "Adres en az 10 karakter olmalıdır (mahalle, cadde/sokak, ilçe/il).")
    .max(500, "Adres en fazla 500 karakter olabilir."),
  employeeCount: z.number().int().min(0).nullable(),
  contactName: z
    .string()
    .trim()
    .min(1, "Görüşülen kişi zorunludur.")
    .max(150, "Görüşülen kişi en fazla 150 karakter olabilir."),
  contactTitle: optionalText(150),
  phone: requiredPhone,
  email: z
    .string({ error: "E-posta zorunludur." })
    .trim()
    .min(1, "E-posta zorunludur.")
    .email("Geçerli bir e-posta adresi giriniz. Örnek: ad@firma.com")
    .max(254, "E-posta en fazla 254 karakter olabilir."),
  notes: z
    .string({ error: "Ziyaret notları zorunludur." })
    .trim()
    .min(1, "Ziyaret notları zorunludur.")
    .max(5000, "Ziyaret notları en fazla 5000 karakter olabilir."),
  potentialJobs: optionalText(5000),
  services: z.array(salesService),
  // Gönderilmezse değiştirilmez (eski sürüm ekranlar alanı bilmiyor)
  meetingType: meetingType.nullable().optional(),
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
