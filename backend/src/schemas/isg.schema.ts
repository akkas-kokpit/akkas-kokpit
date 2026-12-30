import { z } from "zod";

/*
 * İSG (uzman firmaları ve ziyaret takvimi) uçlarının istek kontrolleri.
 * validate() middleware'i { body, params, query } biçiminde şema bekler.
 * Sorgu ve parametreler controller'da ayrıca sayıya çevrilir.
 */

const id = (message: string) =>
  z.coerce.number({ error: message }).int(message).positive(message);

const date = z
  .string({ error: "Tarih seçin." })
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih YYYY-AA-GG biçiminde olmalı.");

const month = z
  .string({ error: "Ay seçin." })
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Ay YYYY-AA biçiminde olmalı.");

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} en fazla ${max} karakter olabilir.`)
    .nullable()
    .optional();

const firmName = z
  .string({ error: "Firma adını yazın." })
  .trim()
  .min(2, "Firma adı en az 2 karakter olmalı.")
  .max(200, "Firma adı en fazla 200 karakter olabilir.");

const monthlyVisits = z.coerce
  .number({ error: "Aylık ziyaret sayısını yazın." })
  .int("Aylık ziyaret sayısı tam sayı olmalı.")
  .min(0, "Aylık ziyaret sayısı 0'dan küçük olamaz.")
  .max(31, "Aylık ziyaret sayısı en fazla 31 olabilir.");

const expertQuery = z
  .object({ expertId: id("Uzman seçimi geçersiz.").optional() })
  .loose();

const idParams = z.object({ id: id("Kayıt numarası geçersiz.") });

export const isgExpertQuerySchema = z.object({ query: expertQuery });

export const isgCalendarSchema = z.object({
  query: z.object({ month, expertId: id("Uzman seçimi geçersiz.").optional() }).loose(),
});

/** Tek firma ya da alt alta yazılmış birden çok firma adı (toplu ekleme) */
export const createIsgFirmsSchema = z.object({
  body: z.object({
    /** Atama izni olan uzman seçer; boş = atanmamış. Uzmanın eklediği firma kendisinindir. */
    expertId: id("Uzman seçimi geçersiz.").nullable().optional(),
    /** Takvimden ekleme: atanmaz, uzmanın listesine girer */
    list: z.boolean().optional(),
    names: z
      .array(firmName, { error: "Firma adlarını yazın." })
      .min(1, "En az bir firma adı yazın.")
      .max(200, "Bir seferde en fazla 200 firma eklenebilir."),
    /** Takvimde görünen kısa ad (tek firma) */
    shortName: optionalText(60, "Kısa ad"),
    /** Tek firma eklenirken listeden seçilen cari */
    customerId: id("Firma seçimi geçersiz.").nullable().optional(),
    district: optionalText(80, "İlçe"),
    physicianName: optionalText(120, "İşyeri hekimi"),
    monthlyVisits: monthlyVisits.optional(),
    note: optionalText(500, "Not"),
  }),
});

export const updateIsgFirmSchema = z.object({
  params: idParams,
  body: z.object({
    name: firmName.optional(),
    shortName: optionalText(60, "Kısa ad"),
    customerId: id("Firma seçimi geçersiz.").nullable().optional(),
    district: optionalText(80, "İlçe"),
    physicianName: optionalText(120, "İşyeri hekimi"),
    monthlyVisits: monthlyVisits.optional(),
    note: optionalText(500, "Not"),
    status: z.enum(["ACTIVE", "ENDED"], { error: "Durum geçersiz." }).optional(),
    /** Firmayı uzmana ata; null = atamayı kaldır (isg-firms:assign) */
    expertId: id("Uzman seçimi geçersiz.").nullable().optional(),
  }),
});

export const isgIdSchema = z.object({ params: idParams });

/** Eşleşme önerisine cevap: true = aynı firma (birleşir), false = farklı firma */
export const answerIsgFirmMatchSchema = z.object({
  params: idParams,
  body: z.object({ same: z.boolean({ error: "Cevap geçersiz." }) }),
});

/** Uzmanın eklediği firmayı Kokpit'ten gelmiş firmayla elle eşleştirme */
export const linkIsgFirmSchema = z.object({
  params: idParams,
  body: z.object({ officialFirmId: id("Firma seçimi geçersiz.") }),
});

const entryKind = z.enum(
  ["VISIT", "OFFICE", "HOME_OFFICE", "TRAINING", "LEAVE", "OTHER"],
  { error: "Kayıt türü geçersiz." },
);

export const createIsgEntrySchema = z.object({
  body: z.object({
    expertId: id("Uzman seçimi geçersiz.").optional(),
    date,
    kind: entryKind.default("VISIT"),
    firmId: id("Firma seçimi geçersiz.").nullable().optional(),
    withPhysician: z.boolean().optional(),
    physicianName: optionalText(120, "İşyeri hekimi"),
    note: optionalText(300, "Not"),
  }),
});

export const updateIsgEntrySchema = z.object({
  params: idParams,
  body: z.object({
    date: date.optional(),
    status: z.enum(["PLANNED", "DONE", "MISSED"], { error: "Durum geçersiz." }).optional(),
    withPhysician: z.boolean().optional(),
    physicianName: optionalText(120, "İşyeri hekimi"),
    note: optionalText(300, "Not"),
    sortOrder: z.coerce.number().int().min(0).max(1000).optional(),
  }),
});

export const saveIsgDayNoteSchema = z.object({
  body: z.object({
    expertId: id("Uzman seçimi geçersiz.").optional(),
    date,
    // Gönderilmeyen alan değişmez
    text: z.string().trim().max(120, "Bölge notu en fazla 120 karakter olabilir.").optional(),
    companion: z.string().trim().max(60, "Kiminle alanı en fazla 60 karakter olabilir.").optional(),
  }),
});

export const moveIsgDaySchema = z.object({
  body: z.object({
    fromExpertId: id("Kaynak uzman geçersiz."),
    fromDate: date,
    toExpertId: id("Hedef uzman geçersiz."),
    toDate: date,
    /** Verilmezse günün bütün kayıtları taşınır */
    entryIds: z.array(id("Kayıt geçersiz.")).max(100).optional(),
  }),
});

export const copyIsgMonthSchema = z.object({
  body: z.object({
    expertId: id("Uzman seçimi geçersiz.").optional(),
    /** Planın yazılacağı ay */
    month,
    /** Kopyalanan ay; yoksa bir önceki ay */
    from: month.optional(),
  }),
});

export const submitIsgPlanSchema = z.object({
  body: z.object({
    expertId: id("Uzman seçimi geçersiz.").optional(),
    month,
    note: optionalText(500, "Not"),
  }),
});

export const isgMonthQuerySchema = z.object({
  query: z.object({ month, expertId: id("Uzman seçimi geçersiz.").optional() }).loose(),
});

export const setIsgPhysicianSchema = z.object({
  body: z.object({
    firmIds: z.array(id("Firma seçimi geçersiz."), { error: "Firma seçin." }).min(1, "Firma seçin.").max(2000),
    physicianName: optionalText(120, "İşyeri hekimi"),
  }),
});

/** Uzmanın kendi takvimindeki kısa ad; boş = ortak ad */
export const setIsgNicknameSchema = z.object({
  params: idParams,
  body: z.object({
    expertId: id("Uzman seçimi geçersiz.").optional(),
    shortName: optionalText(60, "Kısa ad"),
  }),
});

export const assignIsgFirmsSchema = z.object({
  body: z.object({
    firmIds: z
      .array(id("Firma seçimi geçersiz."), { error: "Firma seçin." })
      .min(1, "En az bir firma seçin.")
      .max(2000, "Bir seferde en fazla 2000 firma atanabilir."),
    /** null = atamayı kaldır */
    expertId: id("Uzman seçimi geçersiz.").nullable(),
    /** Giden uzman da bu kişi olsun */
    alsoVisitor: z.boolean().optional(),
  }),
});

/** Atama, giden uzman ya da hekim değişikliğini geri alma (cevaptaki "changes" geri gönderilir) */
export const restoreIsgFirmsSchema = z.object({
  body: z.object({
    changes: z
      .array(
        z.object({
          firmId: id("Firma seçimi geçersiz."),
          field: z.enum(["expert", "visitor", "physician"]),
          from: z.union([z.number().int().positive(), z.string().max(200), z.null()]),
          to: z.union([z.number().int().positive(), z.string().max(200), z.null()]),
          lists: z.array(z.object({ expertId: id("Uzman seçimi geçersiz."), listed: z.boolean() })).max(2).optional(),
        }),
      )
      .min(1, "Geri alınacak değişiklik yok.")
      .max(4000),
  }),
});

export const addIsgCheckNoteSchema = z.object({
  body: z.object({
    expertId: id("Uzman seçimi geçersiz.").optional(),
    month,
    category: z.enum(
      ["MUKERRER", "OP_OLAN_BURADA_OLMAYAN", "OP_BULUNAMAYAN", "OP_FARKLI_UZMANDA", "GIDEN_VE_ATALI", "IPTAL"],
      { error: "Tablo seçimi geçersiz." },
    ),
    firmId: id("Firma seçimi geçersiz.").nullable().optional(),
    text: z
      .string({ error: "Firma ya da not yazın." })
      .trim()
      .min(1, "Firma ya da not yazın.")
      .max(300, "En fazla 300 karakter yazılabilir."),
    note: z.string().trim().max(300, "Açıklama en fazla 300 karakter olabilir.").nullable().optional(),
  }),
});

export const updateIsgCheckNoteSchema = z.object({
  params: idParams,
  body: z.object({
    note: z.string().trim().max(300, "Açıklama en fazla 300 karakter olabilir.").nullable(),
  }),
});

/* ---------- Excel'den yükle ---------- */

const importKey = z.string().min(1).max(200);

/** Formdaki "choices" alanı (JSON): Excel'deki her ad için karar */
const importChoices = z
  .string()
  .max(500_000)
  .transform((value, context) => {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      context.addIssue({ code: "custom", message: "Firma seçimleri okunamadı." });
      return z.NEVER;
    }
  })
  .pipe(
    z
      .array(
        z.discriminatedUnion("action", [
          z.object({ key: importKey, action: z.literal("firm"), firmId: id("Firma seçimi geçersiz.") }),
          z.object({ key: importKey, action: z.literal("new"), name: firmName.optional() }),
          z.object({ key: importKey, action: z.literal("same"), as: importKey }),
          z.object({ key: importKey, action: z.literal("skip") }),
        ]),
      )
      .max(1000),
  );

/** Dosya "file" alanında; choices yoksa yalnız önizleme döner */
export const importIsgCalendarSchema = z.object({
  body: z.object({
    expertId: id("Uzman seçimi geçersiz.").optional(),
    month,
    choices: importChoices.optional(),
    /** "1": gidilen firmalar uzmanın listesine de eklenir (atama değildir) */
    list: z.enum(["0", "1"]).optional(),
    /** "1": eşleşmeyen firmalar sorulmaz, Excel'deki adıyla uzmanın listesine yazılır */
    quick: z.enum(["0", "1"]).optional(),
  }),
});

const idList = z.array(id("Kayıt geçersiz.")).max(2000);

export const undoIsgImportSchema = z.object({
  body: z.object({
    expertId: id("Uzman seçimi geçersiz.").optional(),
    month,
    undo: z.object({
      entryIds: idList,
      checkNoteIds: idList,
      createdFirmIds: idList,
      claimedFirmIds: idList,
      listedFirmIds: idList.optional(),
      noteDates: z.array(date).max(31),
      shortNames: z
        .array(z.object({ firmId: z.number().int().positive(), shortName: z.string().max(60) }))
        .max(1000)
        .optional(),
      nicknames: z
        .array(z.object({ firmId: z.number().int().positive(), shortName: z.string().max(60) }))
        .max(1000)
        .optional(),
    }),
  }),
});
