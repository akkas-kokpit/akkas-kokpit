import { prisma } from "../config/env.js";
import { collectPermissions, PERMISSION_SOURCES } from "../utils/effective-permissions.js";
import type { Prisma } from "../generated/prisma/client.js";

/** Yetkilendirme'de "KİS'i görüntüle" */
export const CHAT_USE = "chat:use";

/** Kişi listesi ve üyelerde gösterilen bilgiler */
export const chatPersonSelect = {
  id: true,
  firstName: true,
  lastName: true,
  isActive: true,
  profile: {
    select: {
      jobTitle: { select: { nameTr: true } },
      company: { select: { name: true } },
    },
  },
} satisfies Prisma.UserSelect;

export type ChatPersonRow = Prisma.UserGetPayload<{ select: typeof chatPersonSelect }>;

const messageInclude = {
  sender: { select: { id: true, firstName: true, lastName: true } },
  attachments: { orderBy: { id: "asc" } },
  reactions: {
    select: { userId: true, emoji: true, user: { select: { firstName: true, lastName: true } } },
    orderBy: { createdAt: "asc" },
  },
  mentions: { select: { userId: true, user: { select: { firstName: true, lastName: true } } } },
  starredBy: { select: { userId: true } },
  // Yanıtlanan mesajın kısa önizlemesi
  replyTo: {
    select: {
      id: true,
      senderId: true,
      kind: true,
      body: true,
      deletedAt: true,
      sender: { select: { firstName: true, lastName: true } },
      attachments: {
        select: { fileName: true, mimeType: true, isVoice: true, durationSec: true },
        orderBy: { id: "asc" },
      },
    },
  },
} satisfies Prisma.ChatMessageInclude;

export type ChatMessageRow = Prisma.ChatMessageGetPayload<{ include: typeof messageInclude }>;

const conversationInclude = {
  members: {
    include: { user: { select: chatPersonSelect } },
    orderBy: { joinedAt: "asc" },
  },
} satisfies Prisma.ChatConversationInclude;

export type ChatConversationRow = Prisma.ChatConversationGetPayload<{
  include: typeof conversationInclude;
}>;

/** Sohbete bakan kişi: "Sohbeti sil" dediği yere kadarki mesajları görmez */
export type ChatViewer = { id: number; clearedMessageId: number };

/** Kişinin "Benden sil" dediği mesajlar ve sildiği sohbet geçmişi hariç */
const visibleTo = (viewer: ChatViewer) =>
  ({
    hiddenBy: { none: { userId: viewer.id } },
    AND: [{ id: { gt: viewer.clearedMessageId } }],
  }) satisfies Prisma.ChatMessageWhereInput;

/** Aramada Türkçe harf ve büyük/küçük harf farkı sayılmaz (iki taraf da aynı çevrilir) */
const SEARCH_FROM = "İIıŞşĞğÜüÖöÇçÂâÎîÛû";
const SEARCH_TO = "iiissgguuooccaaiiuu";

export function chatSearchKey(text: string): string {
  return [...text]
    .map((char) => {
      const index = SEARCH_FROM.indexOf(char);
      return index < 0 ? char : SEARCH_TO[index];
    })
    .join("")
    .toLowerCase();
}

/** Bir sayfada gelen mesaj sayısı */
export const CHAT_PAGE_SIZE = 50;

/** Okunmamış mesaj sayısı ve bunlardan kişinin etiketlendikleri */
export type ChatUnread = { count: number; mentions: number };

type Tx = Prisma.TransactionClient;

export class ChatRepository {
  /* ---------- Kişiler ---------- */

  findActivePeople(): Promise<ChatPersonRow[]> {
    return prisma.user.findMany({
      where: { isActive: true },
      select: chatPersonSelect,
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    });
  }

  findActiveUsers(ids: number[]): Promise<ChatPersonRow[]> {
    return prisma.user.findMany({
      where: { id: { in: ids }, isActive: true },
      select: chatPersonSelect,
    });
  }

  /**
   * KİS'i kullanamayan aktif kişiler: rolü, ekip rolü ya da kişiye özel
   * izinlerinde "KİS'i görüntüle" (chat:use) olmayanlar. Bunlar kişi listesinde
   * görünmez ve onlara yazılamaz.
   */
  async findChatBlockedUserIds(): Promise<Set<number>> {
    const rows = await prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, ...PERMISSION_SOURCES },
    });
    return new Set(
      rows.filter((row) => !(collectPermissions(row) as string[]).includes(CHAT_USE)).map((row) => row.id),
    );
  }

  /* ---------- Sohbetler ---------- */

  /** Kişinin üyesi olduğu bütün sohbetler, son mesaja göre */
  findConversationsOf(userId: number): Promise<ChatConversationRow[]> {
    return prisma.chatConversation.findMany({
      where: { members: { some: { userId } } },
      include: conversationInclude,
      orderBy: [{ lastMessageAt: { sort: "desc", nulls: "last" } }, { id: "desc" }],
    });
  }

  findConversation(id: number): Promise<ChatConversationRow | null> {
    return prisma.chatConversation.findUnique({ where: { id }, include: conversationInclude });
  }

  findByDirectKey(directKey: string): Promise<ChatConversationRow | null> {
    return prisma.chatConversation.findUnique({ where: { directKey }, include: conversationInclude });
  }

  findMember(conversationId: number, userId: number) {
    return prisma.chatMember.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
    });
  }

  /** Her sohbetin son mesajı (liste önizlemesi) */
  async findLastMessages(conversationIds: number[], viewerId: number): Promise<Map<number, ChatMessageRow>> {
    if (conversationIds.length === 0) return new Map();
    const ids = await prisma.$queryRaw<{ id: number }[]>`
      SELECT MAX(m."id") AS "id"
      FROM "ChatMessage" m
      JOIN "ChatMember" cm
        ON cm."conversationId" = m."conversationId" AND cm."userId" = ${viewerId}
      WHERE m."conversationId" = ANY(${conversationIds})
        AND m."id" > cm."clearedMessageId"
        AND NOT EXISTS (
          SELECT 1 FROM "ChatHiddenMessage" h WHERE h."messageId" = m."id" AND h."userId" = ${viewerId}
        )
      GROUP BY m."conversationId"`;
    const rows = await this.findMessages(ids.map((row) => row.id));
    return new Map(rows.map((row) => [row.conversationId, row]));
  }

  /**
   * Kişinin okumadığı mesaj sayıları (sohbet başına) ve bunlardan kaçında
   * etiketlendiği. Kendi mesajları, sistem satırları ve silinmiş mesajlar sayılmaz.
   */
  async unreadCounts(userId: number): Promise<Map<number, ChatUnread>> {
    const rows = await prisma.$queryRaw<{ conversationId: number; count: bigint; mentions: bigint }[]>`
      SELECT m."conversationId", COUNT(*)::bigint AS "count", COUNT(mt."id")::bigint AS "mentions"
      FROM "ChatMessage" m
      JOIN "ChatMember" cm
        ON cm."conversationId" = m."conversationId" AND cm."userId" = ${userId}
      LEFT JOIN "ChatMention" mt ON mt."messageId" = m."id" AND mt."userId" = ${userId}
      WHERE m."id" > cm."lastReadMessageId"
        AND m."id" > cm."clearedMessageId"
        AND m."kind" = 'TEXT'
        AND m."deletedAt" IS NULL
        AND (m."senderId" IS NULL OR m."senderId" <> ${userId})
        AND NOT EXISTS (
          SELECT 1 FROM "ChatHiddenMessage" h WHERE h."messageId" = m."id" AND h."userId" = ${userId}
        )
      GROUP BY m."conversationId"`;
    return new Map(
      rows.map((row) => [row.conversationId, { count: Number(row.count), mentions: Number(row.mentions) }]),
    );
  }

  createDirect(directKey: string, creatorId: number, otherId: number): Promise<ChatConversationRow> {
    return prisma.chatConversation.create({
      data: {
        type: "DIRECT",
        directKey,
        createdById: creatorId,
        members: { create: [{ userId: creatorId }, { userId: otherId }] },
      },
      include: conversationInclude,
    });
  }

  createGroup(
    name: string,
    creatorId: number,
    memberIds: number[],
    systemText: string,
  ): Promise<ChatConversationRow> {
    return prisma.$transaction(async (tx) => {
      const now = new Date();
      const conversation = await tx.chatConversation.create({
        data: {
          type: "GROUP",
          name,
          createdById: creatorId,
          lastMessageAt: now,
          members: {
            create: [
              { userId: creatorId, isAdmin: true },
              ...memberIds.map((userId) => ({ userId })),
            ],
          },
        },
      });
      const message = await tx.chatMessage.create({
        data: { conversationId: conversation.id, kind: "SYSTEM", body: systemText, createdAt: now },
      });
      // Kuran kişi kendi sistem satırını okumuş sayılır
      await tx.chatMember.update({
        where: { conversationId_userId: { conversationId: conversation.id, userId: creatorId } },
        data: { lastReadMessageId: message.id },
      });
      return tx.chatConversation.findUniqueOrThrow({
        where: { id: conversation.id },
        include: conversationInclude,
      });
    });
  }

  /** Grup adı ve/veya açıklaması; her değişiklik bir bilgi satırı bırakır */
  updateGroup(id: number, data: { name?: string; description?: string | null }, systemTexts: string[]) {
    return prisma.$transaction(async (tx) => {
      await tx.chatConversation.update({ where: { id }, data });
      for (const text of systemTexts) await this.addSystemMessage(tx, id, text);
    });
  }

  /** Grup fotoğrafını değiştirir; eski dosyanın adını döner (diskten silinsin diye) */
  setPhoto(id: number, storedName: string | null, systemText: string): Promise<string | null> {
    return prisma.$transaction(async (tx) => {
      const current = await tx.chatConversation.findUnique({ where: { id }, select: { photoStoredName: true } });
      await tx.chatConversation.update({ where: { id }, data: { photoStoredName: storedName } });
      await this.addSystemMessage(tx, id, systemText);
      return current?.photoStoredName ?? null;
    });
  }

  /** Kişiye özel ayarlar: sessize alma, sabitleme */
  updateSettings(conversationId: number, userId: number, data: { muted?: boolean; pinnedAt?: Date | null }) {
    return prisma.chatMember.update({
      where: { conversationId_userId: { conversationId, userId } },
      data,
    });
  }

  async mutedConversationIds(userId: number): Promise<Set<number>> {
    const rows = await prisma.chatMember.findMany({
      where: { userId, muted: true },
      select: { conversationId: true },
    });
    return new Set(rows.map((row) => row.conversationId));
  }

  /**
   * Mesaj metninde arama: kişinin üyesi olduğu bütün sohbetlerde ya da tek
   * sohbette (silinmemiş, gizlenmemiş metin mesajları; yeniden eskiye).
   */
  async searchMessages(viewerId: number, query: string, conversationId: number | null): Promise<ChatMessageRow[]> {
    const rows = await prisma.$queryRaw<{ id: number }[]>`
      SELECT m."id"
      FROM "ChatMessage" m
      JOIN "ChatMember" cm
        ON cm."conversationId" = m."conversationId" AND cm."userId" = ${viewerId}
      WHERE (${conversationId}::int IS NULL OR m."conversationId" = ${conversationId}::int)
        AND m."id" > cm."clearedMessageId"
        AND m."kind" = 'TEXT'
        AND m."deletedAt" IS NULL
        AND POSITION(${chatSearchKey(query)} IN LOWER(TRANSLATE(m."body", ${SEARCH_FROM}, ${SEARCH_TO}))) > 0
        AND NOT EXISTS (
          SELECT 1 FROM "ChatHiddenMessage" h WHERE h."messageId" = m."id" AND h."userId" = ${viewerId}
        )
      ORDER BY m."id" DESC
      LIMIT 50`;
    return this.findMessages(rows.map((row) => row.id));
  }

  /** Kişinin yıldızladığı mesajlar (son yıldızlanan önce) */
  async findStarred(viewerId: number): Promise<ChatMessageRow[]> {
    const rows = await prisma.$queryRaw<{ id: number }[]>`
      SELECT m."id"
      FROM "ChatStarredMessage" s
      JOIN "ChatMessage" m ON m."id" = s."messageId"
      JOIN "ChatMember" cm
        ON cm."conversationId" = m."conversationId" AND cm."userId" = ${viewerId}
      WHERE s."userId" = ${viewerId}
        AND m."id" > cm."clearedMessageId"
        AND m."deletedAt" IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM "ChatHiddenMessage" h WHERE h."messageId" = m."id" AND h."userId" = ${viewerId}
        )
      ORDER BY s."createdAt" DESC, s."id" DESC
      LIMIT 200`;
    return this.findMessages(rows.map((row) => row.id));
  }

  /** Mesajlar, verilen sırayla */
  private async findMessages(ids: number[]): Promise<ChatMessageRow[]> {
    if (ids.length === 0) return [];
    const rows = await prisma.chatMessage.findMany({ where: { id: { in: ids } }, include: messageInclude });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.map((id) => byId.get(id)).filter((row): row is ChatMessageRow => row !== undefined);
  }

  /** "Sohbeti sil": bu mesaja kadar olanlar yalnız bu kişiden kalkar, geriye gitmez */
  clearConversation(conversationId: number, userId: number, messageId: number) {
    return prisma.chatMember.updateMany({
      where: { conversationId, userId, clearedMessageId: { lt: messageId } },
      data: { clearedMessageId: messageId, pinnedAt: null },
    });
  }

  /** Grubun üstüne sabitlenen mesajlar (son sabitlenen önce) */
  findPinned(conversationId: number, viewer: ChatViewer): Promise<ChatMessageRow[]> {
    return prisma.chatMessage.findMany({
      where: { conversationId, pinnedAt: { not: null }, deletedAt: null, ...visibleTo(viewer) },
      include: messageInclude,
      orderBy: { pinnedAt: "desc" },
    });
  }

  countPinned(conversationId: number): Promise<number> {
    return prisma.chatMessage.count({ where: { conversationId, pinnedAt: { not: null }, deletedAt: null } });
  }

  /** Mesajı grubun üstüne sabitler (bilgi satırıyla) ya da sabitlemeyi kaldırır */
  setPinned(conversationId: number, messageId: number, systemText: string | null) {
    return prisma.$transaction(async (tx) => {
      await tx.chatMessage.update({
        where: { id: messageId },
        data: { pinnedAt: systemText ? new Date() : null },
      });
      if (systemText) await this.addSystemMessage(tx, conversationId, systemText);
    });
  }

  async setStarred(messageId: number, userId: number, starred: boolean): Promise<void> {
    if (starred) {
      await prisma.chatStarredMessage.createMany({ data: [{ messageId, userId }], skipDuplicates: true });
    } else {
      await prisma.chatStarredMessage.deleteMany({ where: { messageId, userId } });
    }
  }

  /** Sohbette paylaşılan fotoğraf, video ve belgeler (yeniden eskiye) */
  findMedia(conversationId: number, viewer: ChatViewer) {
    return prisma.chatAttachment.findMany({
      where: {
        isVoice: false,
        message: { conversationId, deletedAt: null, ...visibleTo(viewer) },
      },
      include: {
        message: {
          select: { id: true, createdAt: true, sender: { select: { firstName: true, lastName: true } } },
        },
      },
      orderBy: { id: "desc" },
      take: 300,
    });
  }

  addMembers(id: number, userIds: number[], systemText: string) {
    return prisma.$transaction(async (tx) => {
      // Eklenen kişi grubun eski mesajlarını okunmuş sayar; yeni mesajlar okunmamış görünür
      const last = await tx.chatMessage.findFirst({
        where: { conversationId: id },
        orderBy: { id: "desc" },
        select: { id: true },
      });
      await tx.chatMember.createMany({
        data: userIds.map((userId) => ({
          conversationId: id,
          userId,
          lastReadMessageId: last?.id ?? 0,
        })),
        skipDuplicates: true,
      });
      await this.addSystemMessage(tx, id, systemText);
    });
  }

  /**
   * Üyeyi çıkarır. Grupta yönetici kalmazsa en eski üye yönetici olur;
   * kimse kalmazsa sohbet (mesajları ve dosya kayıtlarıyla) silinir.
   * Silinen sohbetin diskteki dosya adlarını döner.
   */
  removeMember(id: number, userId: number, systemText: string): Promise<string[]> {
    return prisma.$transaction(async (tx) => {
      await tx.chatMember.delete({
        where: { conversationId_userId: { conversationId: id, userId } },
      });

      const remaining = await tx.chatMember.findMany({
        where: { conversationId: id },
        orderBy: { joinedAt: "asc" },
      });

      if (remaining.length === 0) {
        const files = await tx.chatAttachment.findMany({
          where: { message: { conversationId: id } },
          select: { storedName: true },
        });
        const conversation = await tx.chatConversation.delete({ where: { id } });
        return [
          ...files.map((file) => file.storedName),
          ...(conversation.photoStoredName ? [conversation.photoStoredName] : []),
        ];
      }

      if (!remaining.some((member) => member.isAdmin)) {
        await tx.chatMember.update({ where: { id: remaining[0]!.id }, data: { isAdmin: true } });
      }

      await this.addSystemMessage(tx, id, systemText);
      return [];
    });
  }

  setAdmin(id: number, userId: number, isAdmin: boolean) {
    return prisma.chatMember.update({
      where: { conversationId_userId: { conversationId: id, userId } },
      data: { isAdmin },
    });
  }

  markRead(conversationId: number, userId: number, messageId: number) {
    // Geriye gitmez: yalnızca daha yeni bir mesaj okunduysa güncellenir
    return prisma.chatMember.updateMany({
      where: { conversationId, userId, lastReadMessageId: { lt: messageId } },
      data: { lastReadMessageId: messageId },
    });
  }

  /* ---------- Mesajlar ---------- */

  /** Son sayfa ya da "before"dan önceki sayfa (eskiden yeniye sıralı) */
  async findPage(
    conversationId: number,
    viewer: ChatViewer,
    before?: number,
  ): Promise<{ rows: ChatMessageRow[]; hasMore: boolean }> {
    const rows = await prisma.chatMessage.findMany({
      where: { conversationId, ...visibleTo(viewer), ...(before ? { id: { lt: before } } : {}) },
      include: messageInclude,
      orderBy: { id: "desc" },
      take: CHAT_PAGE_SIZE + 1,
    });
    const hasMore = rows.length > CHAT_PAGE_SIZE;
    return { rows: rows.slice(0, CHAT_PAGE_SIZE).reverse(), hasMore };
  }

  /** Açık ekranın yenilemesi: "after"dan sonraki yeni mesajlar ve "since"ten beri değişenler */
  findChanges(conversationId: number, viewer: ChatViewer, after: number, since: Date | null): Promise<ChatMessageRow[]> {
    return prisma.chatMessage.findMany({
      where: {
        conversationId,
        ...visibleTo(viewer),
        OR: [{ id: { gt: after } }, ...(since ? [{ updatedAt: { gt: since } }] : [])],
      },
      include: messageInclude,
      orderBy: { id: "asc" },
      take: 200,
    });
  }

  findMessageMeta(id: number) {
    return prisma.chatMessage.findUnique({
      where: { id },
      select: { id: true, conversationId: true, kind: true },
    });
  }

  findMessage(id: number): Promise<ChatMessageRow | null> {
    return prisma.chatMessage.findUnique({ where: { id }, include: messageInclude });
  }

  createMessage(
    conversationId: number,
    senderId: number,
    body: string | null,
    files: {
      fileName: string;
      storedName: string;
      mimeType: string;
      size: number;
      isVoice: boolean;
      durationSec: number | null;
    }[],
    replyToId: number | null,
    forwarded = false,
    broadcast = false,
    mentionIds: number[] = [],
  ): Promise<ChatMessageRow> {
    return prisma.$transaction(async (tx) => {
      const message = await tx.chatMessage.create({
        data: {
          conversationId,
          senderId,
          body,
          replyToId,
          forwarded,
          broadcast,
          attachments: { create: files },
          mentions: { create: mentionIds.map((userId) => ({ userId })) },
        },
        include: messageInclude,
      });
      await tx.chatConversation.update({
        where: { id: conversationId },
        data: { lastMessageAt: message.createdAt },
      });
      // Gönderen kendi mesajını okumuş sayılır
      await tx.chatMember.update({
        where: { conversationId_userId: { conversationId, userId: senderId } },
        data: { lastReadMessageId: message.id },
      });
      return message;
    });
  }

  editMessage(id: number, body: string, mentionIds: number[]): Promise<ChatMessageRow> {
    return prisma.chatMessage.update({
      where: { id },
      data: {
        body,
        editedAt: new Date(),
        mentions: { deleteMany: {}, create: mentionIds.map((userId) => ({ userId })) },
      },
      include: messageInclude,
    });
  }

  /** Mesajı "silindi" yapar, eklerini kaldırır; diskten silinecek dosya adlarını döner */
  deleteMessage(id: number): Promise<string[]> {
    return prisma.$transaction(async (tx) => {
      const files = await tx.chatAttachment.findMany({
        where: { messageId: id },
        select: { storedName: true },
      });
      await tx.chatAttachment.deleteMany({ where: { messageId: id } });
      await tx.chatMessage.update({
        where: { id },
        data: { body: null, deletedAt: new Date(), pinnedAt: null },
      });
      return files.map((file) => file.storedName);
    });
  }

  /**
   * Emoji tepkisi: kişinin tepkisini koyar, değiştirir ya da (null) kaldırır.
   * Mesajın updatedAt'i güncellenir; açık ekranlar değişikliği yenilemede alır.
   */
  setReaction(messageId: number, userId: number, emoji: string | null) {
    return prisma.$transaction(async (tx) => {
      if (emoji) {
        await tx.chatReaction.upsert({
          where: { messageId_userId: { messageId, userId } },
          create: { messageId, userId, emoji },
          update: { emoji, createdAt: new Date() },
        });
      } else {
        await tx.chatReaction.deleteMany({ where: { messageId, userId } });
      }
      return tx.chatMessage.update({
        where: { id: messageId },
        data: { updatedAt: new Date() },
        include: messageInclude,
      });
    });
  }

  /** "Benden sil": mesaj yalnızca bu kişiden gizlenir */
  hideMessage(messageId: number, userId: number) {
    return prisma.chatHiddenMessage.createMany({
      data: [{ messageId, userId }],
      skipDuplicates: true,
    });
  }

  findAttachment(id: number) {
    return prisma.chatAttachment.findUnique({
      where: { id },
      include: { message: { select: { conversationId: true } } },
    });
  }

  private async addSystemMessage(tx: Tx, conversationId: number, body: string) {
    const message = await tx.chatMessage.create({
      data: { conversationId, kind: "SYSTEM", body },
    });
    await tx.chatConversation.update({
      where: { id: conversationId },
      data: { lastMessageAt: message.createdAt },
    });
  }
}
