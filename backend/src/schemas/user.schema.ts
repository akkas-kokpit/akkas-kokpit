import { z } from "zod";

const name = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `${label} zorunludur.`)
    .max(50, `${label} en fazla 50 karakter olabilir.`);

const email = z.string().trim().email("Geçerli bir e-posta adresi girin.");

const phone = z
  .string()
  .trim()
  .max(20, "Telefon en fazla 20 karakter olabilir.")
  .regex(
    /^[0-9+()\s-]*$/,
    "Telefon sadece rakam, boşluk ve + ( ) - içerebilir.",
  )
  .nullable()
  .optional();

const role = z.enum(["ADMIN", "VEHICLE_MANAGER", "USER"], {
  error: "Geçersiz rol.",
});

const userIdParams = z.object({
  id: z.coerce.number().int().positive("Geçersiz kişi numarası."),
});

export const createUserSchema = z.object({
  body: z.object({
    firstName: name("Ad"),
    lastName: name("Soyad"),
    email,
    phone,
    role: role.optional(),
  }),
});

export const updateUserSchema = z.object({
  params: userIdParams,
  body: z
    .object({
      firstName: name("Ad").optional(),
      lastName: name("Soyad").optional(),
      email: email.optional(),
      phone,
      role: role.optional(),
      isActive: z.boolean().optional(),
    })
    .refine(
      (data) => Object.values(data).some((value) => value !== undefined),
      "Değiştirilecek bir alan gönderilmelidir.",
    ),
});

export const userIdSchema = z.object({
  params: userIdParams,
});
