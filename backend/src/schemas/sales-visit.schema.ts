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

/** Türkiye sabit hat alan kodları (baştaki 0 olmadan; 392: KKTC) */
const AREA_CODES = new Set([
  "212", "216", "222", "224", "226", "228", "232", "236", "242", "246",
  "248", "252", "256", "258", "262", "264", "266", "272", "274", "276",
  "282", "284", "286", "288", "312", "318", "322", "324", "326", "328",
  "332", "338", "342", "344", "346", "348", "352", "354", "356", "358",
  "362", "364", "366", "368", "370", "372", "374", "376", "378", "380",
  "382", "384", "386", "388", "392", "412", "414", "416", "422", "424",
  "426", "428", "432", "434", "436", "438", "442", "446", "452", "454",
  "456", "458", "462", "464", "466", "472", "474", "476", "478", "482",
  "484", "486", "488",
]);

/** Cep (050x-055x, 0561), sabit hat alan kodu ya da 0850 mi? */
function isKnownPrefix(digits: string): boolean {
  const code = digits.slice(1, 4);
  return (
    /^5(?:0[1-7]|[345][0-9]|61)$/.test(code) ||
    code === "850" ||
    AREA_CODES.has(code)
  );
}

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
        "Telefon 11 haneli olmalıdır. Örnek: 0 532 123 45 67 veya 0 212 123 45 67",
    };
  }

  if (!/^0[0-9]{10}$/.test(digits) || !isKnownPrefix(digits)) {
    return {
      error:
        "Geçerli bir alan veya operatör kodu giriniz. Örnek: 0 532 123 45 67 veya 0 212 123 45 67",
    };
  }

  // 0532 333 33 33 gibi bütün rakamları aynı numaralar
  if (/^([0-9])\1{6}$/.test(digits.slice(4))) {
    return {
      error: "Telefon numarası geçerli görünmüyor. Örnek: 0 532 123 45 67",
    };
  }

  return {
    value: [
      digits.slice(0, 1),
      digits.slice(1, 4),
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
    "PROJE",
    "PATENT",
    "DIGER",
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
    .max(150, "Görüşülen kişi en fazla 150 karakter olabilir.")
    // En az iki kelime (ad ve soyad), her biri en az 2 harf
    .refine(
      (value) =>
        value.split(/\s+/).filter((word) => word.length >= 2).length >= 2,
      "Ad ve soyadı birlikte yazın (örn. Nazlı Yılmaz).",
    ),
  contactTitle: optionalText(150),
  phone: requiredPhone,
  // Zorunlu değil; yazıldıysa geçerli olmalı
  email: z.preprocess(
    (value) =>
      value === undefined ||
      (typeof value === "string" && value.trim() === "")
        ? null
        : value,
    z
      .string()
      .trim()
      .email("Geçerli bir e-posta adresi giriniz. Örnek: ad@firma.com")
      .max(254, "E-posta en fazla 254 karakter olabilir.")
      .nullable(),
  ),
  notes: z
    .string({ error: "Ziyaret notları zorunludur." })
    .trim()
    .min(1, "Ziyaret notları zorunludur.")
    .max(5000, "Ziyaret notları en fazla 5000 karakter olabilir."),
  potentialJobs: optionalText(5000),
  services: z.array(salesService),
  /** "Diğer" seçildiyse ne olduğu */
  otherService: optionalText(300).optional(),
  // Gönderilmezse değiştirilmez (eski sürüm ekranlar alanı bilmiyor)
  meetingType: meetingType.nullable().optional(),
  /** Firma listeden seçildiyse firma numarası (yoksa sunucu adla eşleştirir) */
  customerId: z.number().int().positive().nullable().optional(),
}).superRefine((data, ctx) => {
  if (data.services.includes("DIGER") && !data.otherService) {
    ctx.addIssue({
      code: "custom",
      message: "Diğer hizmeti yazın.",
      path: ["otherService"],
    });
  }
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

export const salesVisitAttachmentIdSchema = z.object({
  params: z.object({
    id: z.coerce.number().int().positive("Geçersiz dosya numarası."),
  }),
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

/** Satışçının kendi geçmiş görüşmeleri: en yeni üstte, sayfa sayfa */
export const myPastSalesVisitsSchema = z.object({
  query: z.object({
    q: z.string().trim().max(200).optional(),
    /** Ekranda zaten açık olan gün listede tekrar gösterilmez */
    exclude: dateString.optional(),
    offset: z.coerce.number().int().min(0).max(100000).optional(),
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
  query: z
    .object({
      date: dateString,
      /** Verilirse kişi başına bu aralıktaki (gönderilmiş) ziyaret sayısı da döner */
      from: dateString.optional(),
      to: dateString.optional(),
    })
    .refine((data) => !data.from || !data.to || data.from <= data.to, {
      message: "Başlangıç tarihi bitiş tarihinden sonra olamaz.",
      path: ["to"],
    }),
});
