import { z } from "zod";

const teamName = z
  .string()
  .trim()
  .min(1, "Ekip adı zorunludur.")
  .max(50, "Ekip adı en fazla 50 karakter olabilir.");

const personId = z.number().int().positive("Geçersiz kişi.");

const roleIds = z.array(z.number().int().positive("Geçersiz rol.")).max(50);

// Ekip rolü bu üyeye geçmesin
const roleBlocks = z
  .array(
    z.object({
      userId: z.number().int().positive("Geçersiz kişi."),
      roleId: z.number().int().positive("Geçersiz rol."),
    }),
  )
  .max(5000);

const idParams = z.object({
  id: z.coerce.number().int().positive("Geçersiz numara."),
});

export const createTeamSchema = z.object({
  body: z.object({
    name: teamName,
    managerId: personId,
    memberIds: z.array(personId).max(500).optional(),
    roleIds: roleIds.optional(),
    roleBlocks: roleBlocks.optional(),
  }),
});

export const updateTeamSchema = z.object({
  params: idParams,
  body: z
    .object({
      name: teamName.optional(),
      managerId: personId.optional(),
      memberIds: z.array(personId).max(500).optional(),
      roleIds: roleIds.optional(),
      roleBlocks: roleBlocks.optional(),
    })
    .refine(
      (data) =>
        data.name !== undefined ||
        data.managerId !== undefined ||
        data.memberIds !== undefined ||
        data.roleIds !== undefined ||
        data.roleBlocks !== undefined,
      "Değiştirilecek bir alan gönderilmelidir.",
    ),
});

export const teamIdSchema = z.object({
  params: idParams,
});
