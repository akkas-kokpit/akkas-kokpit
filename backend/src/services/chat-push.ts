import { prisma } from "../config/env.js";
import { CHAT_USE, type ChatMessageRow } from "../repositories/chat.repository.js";
import { collectPermissions, PERMISSION_SOURCES } from "../utils/effective-permissions.js";
import { pushConfigured, sendPushToUser } from "./push.service.js";

/**
 * KİS: yeni mesaj gelen kişilerin telefonuna bildirim.
 *
 * - Gönderen kendisi, sohbeti sessize alanlar, pasif kişiler ve KİS yetkisi
 *   olmayanlar bildirim almaz.
 * - Birebir sohbette başlık gönderenin adı; grupta grup adı, metin
 *   "Ali: mesaj".
 * - Grupta @ ile etiketlenen kişi, sohbet sessizde olsa da bildirim alır.
 * - Bildirime dokununca o sohbet açılır (/kis?sohbet=…).
 * - Aynı sohbetin bildirimleri telefonda tek satırda toplanır; her yeni
 *   mesajda yine sesli uyarı verir.
 *
 * Arka planda çalışır; hata mesaj gönderimini etkilemez.
 */
export function pushChatMessage(message: ChatMessageRow): void {
  if (!pushConfigured()) return;
  void send(message).catch((error) => {
    console.error("[kis bildirimi] Gönderilemedi:", error);
  });
}

function preview(message: ChatMessageRow): string {
  const text = (message.body ?? "").replace(/\s+/g, " ").trim();
  if (text) return text.length > 160 ? `${text.slice(0, 159)}…` : text;

  const files = message.attachments;
  if (files.length === 0) return "Yeni mesaj";
  if (files.some((file) => file.isVoice)) return "🎤 Sesli mesaj";
  if (files.every((file) => file.mimeType.startsWith("image/"))) {
    return files.length > 1 ? `📷 ${files.length} fotoğraf` : "📷 Fotoğraf";
  }
  return files.length > 1 ? `📎 ${files.length} dosya` : "📎 Dosya";
}

async function send(message: ChatMessageRow): Promise<void> {
  const mentioned = new Set(message.mentions.map((item) => item.userId));
  const conversation = await prisma.chatConversation.findUnique({
    where: { id: message.conversationId },
    select: {
      id: true,
      type: true,
      name: true,
      members: {
        where: { userId: { not: message.senderId ?? 0 }, OR: [{ muted: false }, { userId: { in: [...mentioned] } }] },
        select: { userId: true },
      },
    },
  });
  if (!conversation || conversation.members.length === 0) return;

  // Yalnız aktif ve KİS kullanma yetkisi olanlar
  const users = await prisma.user.findMany({
    where: {
      id: { in: conversation.members.map((member) => member.userId) },
      isActive: true,
      pushSubscriptions: { some: {} },
    },
    select: { id: true, ...PERMISSION_SOURCES },
  });
  const recipients = users
    .filter((user) => (collectPermissions(user) as string[]).includes(CHAT_USE))
    .map((user) => user.id);
  if (recipients.length === 0) return;

  const sender = message.sender ? `${message.sender.firstName} ${message.sender.lastName}` : "KİS";
  const text = preview(message);
  const isGroup = conversation.type !== "DIRECT";
  const payload = {
    title: isGroup ? (conversation.name ?? "KİS grubu") : sender,
    body: isGroup ? `${sender}: ${text}` : text,
    url: `/kis?sohbet=${conversation.id}`,
    tag: `kis-${conversation.id}`,
  };

  for (const userId of recipients) {
    await sendPushToUser(
      userId,
      mentioned.has(userId) ? { ...payload, body: `${sender} sizden bahsetti: ${text}` } : payload,
    );
  }
}
