import { z } from "zod";

const id = z.coerce.number().int().positive("Geçersiz numara.");

const conversationParams = z.object({ id });

const userIds = z
  .array(z.number().int().positive("Geçersiz kişi."), { error: "Kişi seçin." })
  .min(1, "En az bir kişi seçin.")
  .max(200, "Bir seferde en fazla 200 kişi eklenebilir.")
  .transform((list) => Array.from(new Set(list)));

const groupName = z
  .string({ error: "Grup adı zorunludur." })
  .trim()
  .min(1, "Grup adı zorunludur.")
  .max(80, "Grup adı en fazla 80 karakter olabilir.");

/** Mesaj metni sınırı (dosyasız mesajda metin zorunlu; serviste kontrol edilir) */
export const CHAT_MESSAGE_MAX_LENGTH = 4000;

export const chatConversationIdSchema = z.object({ params: conversationParams });

export const chatDirectSchema = z.object({
  body: z.object({ userId: z.number({ error: "Kişi seçin." }).int().positive("Kişi seçin.") }),
});

export const chatGroupCreateSchema = z.object({
  body: z.object({ name: groupName, memberIds: userIds }),
});

export const chatGroupRenameSchema = z.object({
  params: conversationParams,
  body: z.object({ name: groupName }),
});

export const chatAddMembersSchema = z.object({
  params: conversationParams,
  body: z.object({ userIds }),
});

export const chatMemberSchema = z.object({
  params: z.object({ id, userId: id }),
});

export const chatMemberAdminSchema = z.object({
  params: z.object({ id, userId: id }),
  body: z.object({ isAdmin: z.boolean({ error: "Geçersiz değer." }) }),
});

export const chatReadSchema = z.object({
  params: conversationParams,
  body: z.object({ messageId: z.number().int().nonnegative("Geçersiz mesaj.") }),
});

export const chatMessageIdSchema = z.object({
  params: z.object({ messageId: id }),
});

export const chatEditMessageSchema = z.object({
  params: z.object({ messageId: id }),
  body: z.object({
    body: z
      .string({ error: "Mesaj boş olamaz." })
      .trim()
      .min(1, "Mesaj boş olamaz.")
      .max(CHAT_MESSAGE_MAX_LENGTH, `Mesaj en fazla ${CHAT_MESSAGE_MAX_LENGTH} karakter olabilir.`),
  }),
});

/** Mesaj listesi: before = daha eski sayfa, after + since = yeni ve değişen mesajlar */
export const chatMessagesQuerySchema = z.object({
  before: z.coerce.number().int().positive().optional(),
  after: z.coerce.number().int().nonnegative().optional(),
  since: z.iso.datetime({ offset: true }).optional(),
});

export type ChatMessagesQuery = z.infer<typeof chatMessagesQuerySchema>;
