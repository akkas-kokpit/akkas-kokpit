import { Router } from "express";

import { authenticate, requirePasswordChanged } from "../middlewares/auth.js";
import { chatMessageUpload } from "../middlewares/chat-upload.js";
import { validate } from "../middlewares/validate.js";
import { chatController } from "../modules/chat/chat.module.js";
import {
  chatAddMembersSchema,
  chatConversationIdSchema,
  chatDirectSchema,
  chatEditMessageSchema,
  chatGroupCreateSchema,
  chatGroupRenameSchema,
  chatMemberAdminSchema,
  chatMemberSchema,
  chatMessageIdSchema,
  chatReadSchema,
} from "../schemas/chat.schema.js";

/**
 * KİS – Kokpit İletişim Sistemi. Ayrı izin gerekmez: Kokpit'e giren herkes
 * birebir yazar ve grup kurar. Bir sohbeti yalnızca üyeleri görür; grup
 * yönetimi (kişi ekle/çıkar, ad değiştir) grup yöneticisine aittir.
 * Ayrıntılı kontroller serviste yapılır.
 */
export const chatRouter = Router();

/* ---------- Oturumsuz: süreli bağlantıyla dosya ---------- */

// <img> ve yeni sekmedeki PDF "Authorization" başlığı gönderemez; bağlantı
// mesaj listesinde yalnızca sohbetin üyelerine verilir.
chatRouter.get("/files/:token", chatController.serveFile);

/* ---------- Oturum gerekli ---------- */

chatRouter.use(authenticate, requirePasswordChanged);

chatRouter.get("/people", chatController.people);
chatRouter.get("/unread-count", chatController.unreadCount);

chatRouter.get("/conversations", chatController.list);
chatRouter.post("/conversations/direct", validate(chatDirectSchema), chatController.openDirect);
chatRouter.post("/conversations/group", validate(chatGroupCreateSchema), chatController.createGroup);
chatRouter.get("/conversations/:id", validate(chatConversationIdSchema), chatController.detail);
chatRouter.patch("/conversations/:id", validate(chatGroupRenameSchema), chatController.renameGroup);

chatRouter.post("/conversations/:id/members", validate(chatAddMembersSchema), chatController.addMembers);
chatRouter.delete("/conversations/:id/members/:userId", validate(chatMemberSchema), chatController.removeMember);
chatRouter.patch("/conversations/:id/members/:userId", validate(chatMemberAdminSchema), chatController.setAdmin);

chatRouter.get("/conversations/:id/messages", validate(chatConversationIdSchema), chatController.messages);
chatRouter.post(
  "/conversations/:id/messages",
  validate(chatConversationIdSchema),
  chatMessageUpload,
  chatController.send,
);
chatRouter.post("/conversations/:id/read", validate(chatReadSchema), chatController.markRead);

chatRouter.patch("/messages/:messageId", validate(chatEditMessageSchema), chatController.editMessage);
chatRouter.delete("/messages/:messageId", validate(chatMessageIdSchema), chatController.deleteMessage);
chatRouter.post("/messages/:messageId/hide", validate(chatMessageIdSchema), chatController.hideMessage);
