import { z } from "zod";

import { PERMISSIONS } from "../constants/permissions.js";

const roleName = z
  .string()
  .trim()
  .min(1, "Rol adı zorunludur.")
  .max(50, "Rol adı en fazla 50 karakter olabilir.");

// Not: validate() sadece kontrol eder; tekrarları servis temizler
const permissionList = z
  .array(z.enum(PERMISSIONS, { error: "Geçersiz izin." }))
  .max(PERMISSIONS.length * 2);

const idParams = z.object({
  id: z.coerce.number().int().positive("Geçersiz numara."),
});

export const createRoleSchema = z.object({
  body: z.object({
    name: roleName,
    permissions: permissionList.optional(),
  }),
});

export const updateRoleSchema = z.object({
  params: idParams,
  body: z
    .object({
      name: roleName.optional(),
      permissions: permissionList.optional(),
    })
    .refine(
      (data) => data.name !== undefined || data.permissions !== undefined,
      "Değiştirilecek bir alan gönderilmelidir.",
    ),
});

export const roleIdSchema = z.object({
  params: idParams,
});

export const updateUserAccessSchema = z.object({
  params: idParams,
  body: z.object({
    roleIds: z.array(z.number().int().positive()).max(50),
    extraPermissions: permissionList,
    // Gönderilmezse kişinin kapatılan izinlerine dokunulmaz (eski ekranlar)
    deniedPermissions: permissionList.optional(),
  }),
});

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Geçersiz tarih.").refine(
  (value) => !Number.isNaN(Date.parse(value)),
  "Geçersiz tarih.",
);
const optionalId = z.coerce.number().int().positive("Geçersiz numara.").optional();

/** Yetkilendirme → Geçmiş süzgeçleri */
export const permissionHistorySchema = z.object({
  query: z.object({
    kind: z.enum(["people", "roles", "teams", "denied", "export"]).optional(),
    actorId: optionalId,
    personId: optionalId,
    from: day.optional(),
    to: day.optional(),
    before: optionalId,
  }),
});
