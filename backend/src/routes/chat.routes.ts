import { Router, type NextFunction, type Request, type Response } from "express";

import { AppError } from "../errors/app-error.js";
import { authenticate, requirePasswordChanged, requirePermission } from "../middlewares/auth.js";
import { chatMessageUpload, chatPhotoUpload } from "../middlewares/chat-upload.js";
import { validate } from "../middlewares/validate.js";
import { chatController } from "../modules/chat/chat.module.js";
import {
  chatAddMembersSchema,
  chatClearSchema,
  chatConversationIdSchema,
  chatDirectSchema,
  chatEditMessageSchema,
  chatForwardSchema,
  chatGroupCreateSchema,
  chatGroupRenameSchema,
  chatMemberAdminSchema,
  chatMemberSchema,
  chatMessageIdSchema,
  chatPinSchema,
  chatReactionSchema,
  chatReadSchema,
  chatSettingsSchema,
  chatStarSchema,
} from "../schemas/chat.schema.js";
import { HTTP_STATUS } from "../utils/http-status.js";

/**
 * KİS – Kokpit İletişim Sistemi. Yetkilendirme'de:
 * - "KİS'i görüntüle" (chat:use): KİS'i görür, birebir yazışır. Yoksa KİS'i hiç
 *   kullanamaz; kimse de ona yazamaz.
 * - "KİS'te grup kur" (chat:create-group): yeni grup kurabilir.
 * - "KİS'te toplu mesaj gönder" (chat:broadcast).
 * Bir sohbeti yalnızca üyeleri görür; grup yönetimi (kişi ekle/çıkar, ad
 * değiştir) grup yöneticisine aittir. Ayrıntılı kontroller serviste yapılır.
 */
export const chatRouter = Router();

/* ---------- Oturumsuz: süreli bağlantıyla dosya ---------- */

// <img> ve yeni sekmedeki PDF "Authorization" başlığı gönderemez; bağlantı
// mesaj listesinde yalnızca sohbetin üyelerine verilir.
chatRouter.get("/files/:token", chatController.serveFile);
chatRouter.get("/photos/:token", chatController.servePhoto);

/* ---------- Oturum gerekli ---------- */

chatRouter.use(authenticate, requirePasswordChanged);

// "KİS'i görüntüle" izni olmayan kişi: menü rozeti sessizce 0 alır, diğer her istek reddedilir
chatRouter.use((req: Request, res: Response, next: NextFunction) => {
  if (req.user!.permissions.includes("chat:use")) return next();
  if (req.method === "GET" && req.path === "/unread-count") {
    res.status(HTTP_STATUS.OK).json({ count: 0 });
    return;
  }
  next(
    new AppError("KİS'i görüntüleme yetkiniz yok.", {
      statusCode: HTTP_STATUS.FORBIDDEN,
      code: "CHAT_BLOCKED",
    }),
  );
});

chatRouter.get("/people", chatController.people);
chatRouter.get("/unread-count", chatController.unreadCount);

// Bütün sohbetlerde mesaj arama ve kişinin yıldızladıkları
chatRouter.get("/search", chatController.searchAll);
chatRouter.get("/starred", chatController.starred);

chatRouter.get("/conversations", chatController.list);
chatRouter.post("/conversations/direct", validate(chatDirectSchema), chatController.openDirect);
chatRouter.post(
  "/conversations/group",
  requirePermission("chat:create-group"),
  validate(chatGroupCreateSchema),
  chatController.createGroup,
);
chatRouter.get("/conversations/:id", validate(chatConversationIdSchema), chatController.detail);
chatRouter.patch("/conversations/:id", validate(chatGroupRenameSchema), chatController.updateGroup);
chatRouter.patch("/conversations/:id/settings", validate(chatSettingsSchema), chatController.updateSettings);
chatRouter.post("/conversations/:id/clear", validate(chatClearSchema), chatController.clear);
chatRouter.post("/conversations/:id/photo", validate(chatConversationIdSchema), chatPhotoUpload, chatController.setPhoto);
chatRouter.delete("/conversations/:id/photo", validate(chatConversationIdSchema), chatController.removePhoto);
chatRouter.get("/conversations/:id/search", validate(chatConversationIdSchema), chatController.search);
chatRouter.get("/conversations/:id/media", validate(chatConversationIdSchema), chatController.media);
chatRouter.post("/conversations/:id/typing", validate(chatConversationIdSchema), chatController.typing);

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
// Toplu mesaj: Yetkilendirme'de "KİS'te toplu mesaj gönder"
chatRouter.post("/broadcast", requirePermission("chat:broadcast"), chatMessageUpload, chatController.broadcast);
chatRouter.post("/conversations/:id/read", validate(chatReadSchema), chatController.markRead);

chatRouter.patch("/messages/:messageId", validate(chatEditMessageSchema), chatController.editMessage);
chatRouter.delete("/messages/:messageId", validate(chatMessageIdSchema), chatController.deleteMessage);
chatRouter.post("/messages/:messageId/hide", validate(chatMessageIdSchema), chatController.hideMessage);
chatRouter.put("/messages/:messageId/reaction", validate(chatReactionSchema), chatController.react);
chatRouter.put("/messages/:messageId/star", validate(chatStarSchema), chatController.star);
chatRouter.put("/messages/:messageId/pin", validate(chatPinSchema), chatController.pin);
chatRouter.post("/messages/:messageId/forward", validate(chatForwardSchema), chatController.forward);
