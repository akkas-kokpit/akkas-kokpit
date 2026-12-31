import { z } from "zod";

const id = z.coerce.number().int().positive("Geçersiz numara.");

const conversationParams = z.object({ id });

const userIds = z
  .array(z.number().int().positive("Geçersiz kişi."), { error: "Kişi seçin." })
  .min(1, "En az bir kişi seçin.")
  .max(1000, "Bir seferde en fazla 1000 kişi eklenebilir.")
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

/** Grup adı ve/veya açıklaması (en az biri) */
export const chatGroupRenameSchema = z.object({
  params: conversationParams,
  body: z
    .object({
      name: groupName.optional(),
      description: z
        .string()
        .trim()
        .max(500, "Açıklama en fazla 500 karakter olabilir.")
        .nullable()
        .optional(),
    })
    .refine((data) => data.name !== undefined || data.description !== undefined, {
      message: "Değiştirilecek bilgi yok.",
    }),
});

/** Kişiye özel sohbet ayarları: sessize alma, sabitleme */
export const chatSettingsSchema = z.object({
  params: conversationParams,
  body: z
    .object({ muted: z.boolean().optional(), pinned: z.boolean().optional() })
    .refine((data) => data.muted !== undefined || data.pinned !== undefined, {
      message: "Değiştirilecek ayar yok.",
    }),
});

export const chatForwardSchema = z.object({
  params: z.object({ messageId: id }),
  body: z.object({
    conversationIds: z
      .array(z.number().int().positive(), { error: "Sohbet seçin." })
      .min(1, "En az bir sohbet seçin.")
      .max(20, "Bir seferde en fazla 20 sohbete iletilebilir.")
      .transform((list) => Array.from(new Set(list))),
  }),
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

/** "Sohbeti sil": ekrandaki son mesaja kadar */
export const chatClearSchema = z.object({
  params: conversationParams,
  body: z.object({ messageId: z.number({ error: "Geçersiz mesaj." }).int().positive("Geçersiz mesaj.") }),
});

export const chatStarSchema = z.object({
  params: z.object({ messageId: id }),
  body: z.object({ starred: z.boolean({ error: "Geçersiz değer." }) }),
});

export const chatPinSchema = z.object({
  params: z.object({ messageId: id }),
  body: z.object({ pinned: z.boolean({ error: "Geçersiz değer." }) }),
});

export const chatMessageIdSchema = z.object({
  params: z.object({ messageId: id }),
});

export const chatReactionSchema = z.object({
  params: z.object({ messageId: id }),
  body: z.object({
    // null: tepkiyi kaldır
    emoji: z.string().trim().min(1).max(16, "Geçersiz emoji.").nullable(),
  }),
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
