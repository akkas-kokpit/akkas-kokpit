import { z } from "zod";

const teamName = z
  .string()
  .trim()
  .min(1, "Ekip adı zorunludur.")
  .max(50, "Ekip adı en fazla 50 karakter olabilir.");

const personId = z.number().int().positive("Geçersiz kişi.");

const roleIds = z.array(z.number().int().positive("Geçersiz rol.")).max(50);

const idParams = z.object({
  id: z.coerce.number().int().positive("Geçersiz numara."),
});

export const createTeamSchema = z.object({
  body: z.object({
    name: teamName,
    managerId: personId,
    memberIds: z.array(personId).max(500).optional(),
    roleIds: roleIds.optional(),
    noRoleMemberIds: z.array(personId).max(500).optional(),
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
      noRoleMemberIds: z.array(personId).max(500).optional(),
    })
    .refine(
      (data) =>
        data.name !== undefined ||
        data.managerId !== undefined ||
        data.memberIds !== undefined ||
        data.roleIds !== undefined ||
        data.noRoleMemberIds !== undefined,
      "Değiştirilecek bir alan gönderilmelidir.",
    ),
});

export const teamIdSchema = z.object({
  params: idParams,
});
