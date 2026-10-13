import { z } from "zod";

import { requestEnvelopeSchema } from "./shared.schema.js";

export const loginSchema = requestEnvelopeSchema(
  z.object({
    email: z.string().trim().min(1, "E-posta zorunludur."),
    password: z.string().min(1, "Şifre zorunludur."),
  }),
);

export const changePasswordSchema = requestEnvelopeSchema(
  z
    .object({
      currentPassword: z.string().min(1, "Mevcut şifre zorunludur."),
      newPassword: z
        .string()
        .min(8, "Yeni şifre en az 8 karakter olmalıdır.")
        .max(72, "Yeni şifre en fazla 72 karakter olabilir."),
    })
    .refine((data) => data.newPassword !== data.currentPassword, {
      message: "Yeni şifre mevcut şifreyle aynı olamaz.",
      path: ["newPassword"],
    }),
);
