
import { z } from "zod";

import { isValidPlate, normalizePlate } from "../utils/normalize-plate.js";
import { requestEnvelopeSchema } from "./shared.schema.js";

const vehicleIdParams = z.object({
  id: z.coerce.number().int().positive("Geçersiz araç numarası."),
});

const usageType = z.enum(["FIXED", "POOL"], {
  error: "Kullanım türü Sabit ya da Değişken olmalıdır.",
});

const location = z.enum(["EUROPE", "ANATOLIA", "OTHER"]);

const city = z.string().trim().min(1).max(60).nullable();

const validateLocation = (
  data: {
    location?: z.infer<typeof location> | null;
    city?: string | null;
  },
  ctx: z.RefinementCtx,
) => {
  if (data.location === "OTHER" && !data.city) {
    ctx.addIssue({
      code: "custom",
      path: ["city"],
      message: "Şehir Dışı seçildiğinde il seçilmelidir.",
    });
  }

  if (
    data.location !== undefined &&
    data.location !== "OTHER" &&
    data.city
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["city"],
      message: "İl yalnızca Şehir Dışı seçildiğinde girilebilir.",
    });
  }
};

const brandModel = z
  .string()
  .trim()
  .min(1, "Marka ve model zorunludur.")
  .max(80, "Marka ve model en fazla 80 karakter olabilir.");

export const createVehicleSchema = requestEnvelopeSchema(
  z
    .object({
      plate: z
        .string()
        .trim()
        .min(1, "Plaka zorunludur.")
        .transform(normalizePlate)
        .refine(isValidPlate, "Plaka biçimi geçersiz. Örnek: 34 ABC 123"),
      brandModel,
      usageType: usageType.nullable().optional(),
      location,
      city: city.optional(),
    })
    .superRefine(validateLocation),
);

export const updateVehicleSchema = z.object({
  params: vehicleIdParams,
  body: z
    .object({
      brandModel: brandModel.optional(),
      usageType: usageType.nullable().optional(),
      location: location.nullable().optional(),
      city: city.optional(),
      isActive: z.boolean().optional(),
    })
    .refine(
      (data) => Object.values(data).some((value) => value !== undefined),
      "Değiştirilecek bir alan gönderilmelidir.",
    )
    .superRefine(validateLocation),
});

export const vehicleIdSchema = z.object({
  params: vehicleIdParams,
});
