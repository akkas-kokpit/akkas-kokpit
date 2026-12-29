import { z } from "zod";

import { isValidDateString } from "../utils/istanbul-date.js";

const dateString = z
  .string()
  .refine(isValidDateString, "Tarih YYYY-AA-GG biçiminde olmalıdır.");

export const myReportSchema = z.object({
  query: z.object({
    date: dateString.optional(),
    // Belirli bir taslağı aç (mail gibi: birden fazla taslak olabilir)
    draftId: z.coerce.number().int().positive().optional(),
    // Taslak açmadan boş "Yeni rapor"
    fresh: z.enum(["1"]).optional(),
  }),
});

/** Rapor takvimi: en fazla 62 günlük aralık */
export const reportCalendarSchema = z.object({
  query: z
    .object({
      from: dateString,
      to: dateString,
    })
    .refine((value) => value.from <= value.to, {
      message: "Başlangıç tarihi bitişten sonra olamaz.",
      path: ["from"],
    })
    .refine(
      (value) =>
        (Date.parse(value.to) - Date.parse(value.from)) / 86_400_000 <= 62,
      { message: "En fazla 62 günlük aralık seçilebilir.", path: ["to"] },
    ),
});

/** Kendi raporlarında arama (Gmail'deki gibi: başlık, içerik ve ek adları) */
export const searchMyReportsSchema = z.object({
  query: z.object({
    q: z
      .string()
      .trim()
      .min(2, "Aramak için en az 2 harf yazın.")
      .max(100, "Arama en fazla 100 karakter olabilir."),
  }),
});

/** Taslağı sil: DELETE /daily-reports/me/draft?id= */
export const deleteDraftSchema = z.object({
  query: z.object({
    id: z.coerce.number().int().positive("Geçersiz taslak numarası."),
  }),
});

/** Silinenlerdeki taslak: /daily-reports/me/trash/:id */
export const trashIdSchema = z.object({
  params: z.object({
    id: z.coerce.number().int().positive("Geçersiz taslak numarası."),
  }),
});

export const saveReportSchema = z.object({
  body: z.object({
    reportDate: dateString,
    title: z
      .string()
      .trim()
      .max(120, "Başlık en fazla 120 karakter olabilir."),
    // Biçim etiketleriyle birlikte üst sınır; düz metin sınırı serviste kontrol edilir.
    body: z.string().max(900_000, "Rapor metni çok uzun."),
    recipientIds: z
      .array(z.number().int().positive())
      .max(20, "En fazla 20 kişi seçilebilir."),
    // Yazan "Önemli" olarak işaretledi
    isImportant: z.boolean().optional(),
    // Düzenlenen taslak; yoksa yeni rapor/taslak açılır
    draftId: z.number().int().positive().optional(),
  }),
});

/** Rapora yapıştırılan resim linki: sunucu indirip dosya olarak ekler */
export const attachmentFromUrlSchema = z.object({
  body: z.object({
    url: z.string().trim().min(1).max(2000),
    reportDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Rapor tarihi geçersiz."),
    draftId: z.number().int().positive().nullish(),
  }),
});

export const attachmentIdSchema = z.object({
  params: z.object({
    id: z.coerce.number().int().positive("Geçersiz dosya numarası."),
  }),
});

export const reportIdSchema = z.object({
  params: z.object({
    id: z.coerce.number().int().positive("Geçersiz rapor numarası."),
  }),
});

/** Rapora cevap yazma */
export const addCommentSchema = z.object({
  params: z.object({
    id: z.coerce.number().int().positive("Geçersiz rapor numarası."),
  }),
  body: z.object({
    body: z
      .string()
      .trim()
      .min(1, "Cevap boş olamaz.")
      .max(2000, "Cevap en fazla 2000 karakter olabilir."),
    // Eski sürümle uyum için alınır; yeni mesajlar ortaktır
    toUserId: z.number().int().positive("Cevabın kime yazıldığı seçilmeli."),
    // Mesajı göremeyecek kişiler (yazan seçer)
    hiddenFromIds: z
      .array(z.number().int().positive())
      .max(50, "En fazla 50 kişi seçilebilir.")
      .optional(),
  }),
});

const timeString = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Saat SS:DD biçiminde olmalıdır.");

const leaveFields = {
  /**
   * İzin türü (kodlu). Zorunluluğu ve eski türlerin (EXCUSE, DUTY, OTHER)
   * seçilemeyeceği serviste kontrol edilir; anlaşılır hata mesajı oradan döner.
   */
  type: z
    .enum([
      "ANNUAL",
      "SICK",
      "UNPAID",
      "PART_TIME",
      "MULTIPLE",
      "OTHER_REASONS",
      "ABSENCE",
      "UNPAID_MATERNITY",
      "OTHER_UNPAID",
      "DISABLED_CHILD",
      "EXCUSE",
      "DUTY",
      "OTHER",
    ])
    .optional(),
  period: z.enum(["FULL_DAY", "MORNING", "AFTERNOON", "HOURS"]),
  startDate: dateString,
  endDate: dateString,
  startTime: timeString.optional(),
  endTime: timeString.optional(),
  note: z.string().trim().max(300, "Açıklama en fazla 300 karakter olabilir.").optional(),
  /** İşaretliyse iş günü sayısı yıllık izinden düşülür */
  deductAnnual: z.boolean().optional(),
  /** Mazeret izninde doktor randevusu (doktor raporu sonradan yüklenir) */
  isDoctorVisit: z.boolean().optional(),
  /** Mazeret izninin nedeni */
  excuseReason: z
    .enum(["MARRIAGE", "DEATH", "PATERNITY", "ADOPTION", "CHILD_CARE", "OTHER"])
    .optional(),
};

/** Yönetici / Admin izin girer */
export const createLeaveSchema = z.object({
  body: z.object({
    userId: z.number().int().positive(),
    ...leaveFields,
  }),
});

/** Çalışan kendisi için izin talep eder */
export const requestLeaveSchema = z.object({
  body: z.object(leaveFields),
});

/** Talebi onayla / reddet */
export const decideLeaveSchema = z.object({
  params: z.object({
    id: z.coerce.number().int().positive("Geçersiz izin numarası."),
  }),
  body: z.object({
    approve: z.boolean(),
    note: z.string().trim().max(300).optional(),
  }),
});

export const leaveIdSchema = z.object({
  params: z.object({
    id: z.coerce.number().int().positive("Geçersiz izin numarası."),
  }),
});

/** İzinli günde PDKS kaydı: yönetici kararı */
export const attendanceDecisionSchema = z.object({
  params: z.object({
    id: z.coerce.number().int().positive("Geçersiz izin numarası."),
  }),
  body: z.object({
    decision: z.enum(["VALID", "WORKED"]),
  }),
});

/** Kişi kartı › İzinler */
const personIdParams = z.object({
  id: z.coerce.number().int().positive("Geçersiz kişi numarası."),
});

export const personLeavesSchema = z.object({
  params: personIdParams,
});

/** Kişi kartı › İzinler: Excel'den devir (days null → devir kaldırılır) */
export const leaveOpeningSchema = z.object({
  params: personIdParams,
  body: z.object({
    days: z
      .number()
      .min(-60, "Gün sayısı -60'tan küçük olamaz.")
      .max(400, "Gün sayısı 400'den büyük olamaz.")
      .refine((value) => Number.isInteger(value * 2), "Gün sayısı tam ya da yarım gün olmalıdır.")
      .nullable(),
    date: dateString.nullable().optional(),
    note: z.string().trim().max(300, "Not en fazla 300 karakter olabilir.").nullable().optional(),
  }),
});

/** İzin listesi: tarih aralığı */
export const listLeavesSchema = z.object({
  query: z.object({
    from: dateString,
    to: dateString,
    /** team: yalnızca yönettiğim ekip · all (varsayılan): görebildiğim herkes */
    scope: z.enum(["team", "all"]).optional(),
  }),
});
