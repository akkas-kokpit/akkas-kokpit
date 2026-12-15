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
  // Boş olabilir; doluysa 0 ile başlayan 11 rakam (sabit hat ya da cep)
  .refine(
    (value) => {
      const digits = value.replace(/\D/g, "");
      return digits.length === 0 || /^0[1-9]\d{9}$/.test(digits);
    },
    "Telefon 11 haneli olmalı (0 212 123 45 67 gibi).",
  )
  .nullable()
  .optional();

/**
 * OSGB (web/mobil) giriş kullanıcı adı. OSGB'den gelen ziyaret, not ve
 * iletişim hareketleri bu kullanıcı adıyla kişinin günlük raporuna eşleşir.
 * Boş bırakılırsa (veya null) eşleştirme kaldırılır.
 */
const osgbUsername = z
  .string()
  .trim()
  .max(100, "OSGB kullanıcı adı en fazla 100 karakter olabilir.")
  .nullable()
  .optional();

const role = z.enum(["ADMIN", "VEHICLE_MANAGER", "USER"], {
  error: "Geçersiz rol.",
});

/**
 * Kişinin üyesi olduğu ekipler (modüller). Gönderilmezse ekipler değişmez,
 * boş liste üyeliklerin hepsini kaldırır. Yöneticisi olduğu ekipler bu
 * listeden etkilenmez; onlar ekip ekranından değiştirilir.
 */
const teamIds = z
  .array(z.number().int().positive("Geçersiz ekip."))
  .max(50, "En fazla 50 ekip seçilebilir.")
  .optional();

const userIdParams = z.object({
  id: z.coerce.number().int().positive("Geçersiz kişi numarası."),
});

export const createUserSchema = z.object({
  body: z.object({
    firstName: name("Ad"),
    lastName: name("Soyad"),
    email,
    phone,
    osgbUsername,
    role: role.optional(),
    teamIds,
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
      osgbUsername,
      role: role.optional(),
      isActive: z.boolean().optional(),
      teamIds,
    })
    .refine(
      (data) => Object.values(data).some((value) => value !== undefined),
      "Değiştirilecek bir alan gönderilmelidir.",
    ),
});

export const userIdSchema = z.object({
  params: userIdParams,
});