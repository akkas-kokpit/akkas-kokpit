import { z } from "zod";

const dateTime = z.iso.datetime({
  offset: true,
  error: "Geçerli bir tarih ve saat girin.",
});

const noteDate = z.iso.date({
  error: "Geçerli bir yönetici notu tarihi girin.",
});


const note = z
  .string()
  .trim()
  .max(500, "Not en fazla 500 karakter olabilir.")
  .nullable()
  .optional();

const id = (label: string) =>
  z
    .number({ error: `${label} seçilmelidir.` })
    .int()
    .positive(`${label} seçilmelidir.`);

const assignmentIdParams = z.object({
  id: z.coerce.number().int().positive("Geçersiz atama numarası."),
});
const location = z.enum(["EUROPE", "ANATOLIA", "OTHER"], {
  error: "Geçerli bir araç konumu seçin.",
});

const city = z
  .string()
  .trim()
  .min(1, "Şehir seçilmelidir.")
  .max(60, "Şehir en fazla 60 karakter olabilir.")
  .nullable();

const MAX_RANGE_MS = 62 * 24 * 60 * 60 * 1000;

/** Ne için gidildiği: ekipler. Boş liste = ekip seçilmedi */
const teamIds = z.array(id("Ekip")).max(20, "En fazla 20 ekip seçilebilir.");
/** Bir araçta sürücü dışında en fazla 4 ilave kişi olabilir */
const passengerIds = z
  .array(id("İlave kişi"))
  .max(4, "Bir araca en fazla 4 ilave kişi eklenebilir.");

/** Geçici geri alma: dönüş günü ("2026-12-22"), açıklama ve "araç kullanılamaz" */
const returnDate = z.iso.date({ error: "Geçerli bir dönüş günü girin." });
const returnReason = z
  .string()
  .trim()
  .max(200, "Açıklama en fazla 200 karakter olabilir.")
  .nullable()
  .optional();
const vehicleUnavailable = z.boolean({
  error: "Araç kullanılamaz bilgisi geçersiz.",
});

export const listAssignmentsSchema = z.object({
  query: z
    .object({ from: dateTime, to: dateTime })
    .refine(
      (q) => new Date(q.to) > new Date(q.from),
      "Bitiş başlangıçtan sonra olmalıdır.",
    )
    .refine(
      (q) =>
        new Date(q.to).getTime() - new Date(q.from).getTime() <= MAX_RANGE_MS,
      "En fazla 62 günlük aralık sorgulanabilir.",
    ),
});

export const createAssignmentSchema = z.object({
  body: z
    .object({
      vehicleId: id("Araç"),
      userId: id("Kişi"),
      kind: z
        .enum(["REGULAR", "TEMPORARY"], { error: "Atama türü geçersiz." })
        .optional(),
      startedAt: dateTime,
      endedAt: dateTime.nullable().optional(),
      note,
      location: location.nullable().optional(),
      city: city.optional(),
      teamIds: teamIds.optional(),
      // Talep üzerine atama
      vehicleRequestId: id("Araç talebi").optional(),
    })
    .refine(
      (data) =>
        !data.endedAt || new Date(data.endedAt) > new Date(data.startedAt),
      {
        message: "İade zamanı teslim zamanından sonra olmalıdır.",
        path: ["endedAt"],
      },
    ),
});

export const updateAssignmentSchema = z.object({
  params: assignmentIdParams,
  body: z
    .object({
      userId: id("Kişi").optional(),
      startedAt: dateTime.optional(),
      endedAt: dateTime.nullable().optional(),
      note,
      noteDate: noteDate.optional(),
      location: location.nullable().optional(),
      city: city.optional(),
      teamIds: teamIds.optional(),
      passengerIds: passengerIds.optional(),
      // Sabit araçta sadece o güne ait ilave kişiler
      dayPassengers: z
        .object({ date: noteDate, userIds: passengerIds })
        .optional(),
    })
    .refine(
      (data) => Object.values(data).some((value) => value !== undefined),
      "Değiştirilecek bir alan gönderilmelidir.",
    ),
});

export const cancelAssignmentSchema = z.object({
  params: assignmentIdParams,
  body: z
    .object({
      reason: z
        .string()
        .trim()
        .max(300, "İptal sebebi en fazla 300 karakter olabilir.")
        .nullable()
        .optional(),
    })
    .optional(),
});

export const endAssignmentSchema = z.object({
  params: assignmentIdParams,
  body: z
    .object({
      mode: z
        .enum(["now", "for-day", "permanent"], {
          error: "Bitirme şekli geçersiz.",
        })
        .optional(),
      // Sadece "for-day" (geçici geri al) için
      returnDate: returnDate.optional(),
      reason: returnReason,
      vehicleUnavailable: vehicleUnavailable.optional(),
    })
    .optional(),
});

/** Bekleyen dönüş kaydı: dönüş günü, açıklama, "araç kullanılamaz" */
export const updateReturnHoldSchema = z.object({
  params: assignmentIdParams,
  body: z
    .object({
      returnDate: returnDate.optional(),
      reason: returnReason,
      vehicleUnavailable: vehicleUnavailable.optional(),
    })
    .refine(
      (data) => Object.values(data).some((value) => value !== undefined),
      "Değiştirilecek bir alan gönderilmelidir.",
    ),
});

/** Servis kayıtları: liste (en fazla 62 gün), servise alma */
export const listServiceHoldsSchema = listAssignmentsSchema;

export const createServiceHoldSchema = z.object({
  body: z.object({
    vehicleId: id("Araç"),
    // Boş ya da null: dönüş tarihi belli değil
    expectedReturnDate: returnDate.nullable().optional(),
    reason: returnReason,
  }),
});

export const serviceHoldIdSchema = z.object({
  params: z.object({
    id: z.coerce.number().int().positive("Geçersiz servis kaydı."),
  }),
});

export const assignmentIdSchema = z.object({
  params: assignmentIdParams,
});

export const getAssignmentManagerNoteSchema = z.object({
  params: assignmentIdParams,
  query: z.object({
    date: noteDate,
  }),
});