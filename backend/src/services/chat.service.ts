import { AppError } from "../errors/app-error.js";
import type { ChatConversationType, ChatMessageKind } from "../generated/prisma/client.js";
import {
  type ChatConversationRow,
  type ChatMessageRow,
  type ChatPersonRow,
  ChatRepository,
  type ChatUnread,
  type ChatViewer,
} from "../repositories/chat.repository.js";
import { pushChatMessage } from "./chat-push.js";
import { CHAT_MESSAGE_MAX_LENGTH, type ChatMessagesQuery } from "../schemas/chat.schema.js";
import {
  CHAT_MAX_FILE_SIZE,
  copyChatFile,
  chatMime,
  isChatAudioMime,
  isChatImageMime,
  isChatInlineMime,
  isChatVideoMime,
  removeChatFile,
  signChatFileToken,
  signChatPhotoToken,
  verifyChatFileToken,
  verifyChatPhotoToken,
} from "../utils/chat-storage.js";
import { markTyping, stopTyping, typingNames } from "../utils/chat-typing.js";
import { HTTP_STATUS } from "../utils/http-status.js";
import { cleanFileName } from "../utils/report-storage.js";

/* ---------------- Dışarıya verilen şekiller ---------------- */

export type ChatPerson = {
  id: number;
  firstName: string;
  lastName: string;
  fullName: string;
  /** Unvan · şirket */
  subtitle: string | null;
  isActive: boolean;
};

export type ChatMemberDto = ChatPerson & {
  isAdmin: boolean;
  /** Okuduğu son mesaj (okundu bilgisi için) */
  lastReadMessageId: number;
};

export type ChatLastMessage = {
  id: number;
  kind: ChatMessageKind;
  senderId: number | null;
  senderName: string | null;
  preview: string;
  createdAt: string;
  deleted: boolean;
};

export type ChatConversationSummary = {
  id: number;
  type: ChatConversationType;
  /** Grup adı ya da birebir sohbette karşıdaki kişinin adı */
  name: string;
  /** Birebir sohbette karşıdaki kişi */
  otherUser: ChatPerson | null;
  memberCount: number;
  /** Bu kişi grubun yöneticisi mi */
  isAdmin: boolean;
  /** Grup açıklaması */
  description: string | null;
  /** Grup fotoğrafının süreli bağlantısı (API adresine eklenir) */
  photoPath: string | null;
  /** Bu kişi için sessizde mi */
  muted: boolean;
  /** Bu kişi için sabitlenmiş mi */
  pinned: boolean;
  lastMessage: ChatLastMessage | null;
  unreadCount: number;
  /** Okunmamışların içinde bu kişinin etiketlendiği mesaj var */
  mentioned: boolean;
  lastMessageAt: string | null;
};

export type ChatConversationDetail = ChatConversationSummary & {
  members: ChatMemberDto[];
};

export type ChatAttachmentDto = {
  id: number;
  fileName: string;
  size: number;
  mimeType: string;
  /** PDF ve görsel tarayıcıda açılır; diğerleri indirilir */
  inline: boolean;
  isImage: boolean;
  isVideo: boolean;
  isAudio: boolean;
  /** Mikrofonla kaydedilen sesli mesaj */
  isVoice: boolean;
  durationSec: number | null;
  /** Süreli bağlantı; API adresine eklenir */
  path: string;
};

export type ChatReactionDto = {
  emoji: string;
  count: number;
  /** Bu emojiyi bırakanlar */
  users: { id: number; name: string }[];
};

export type ChatReplyPreview = {
  id: number;
  senderId: number | null;
  senderName: string | null;
  preview: string;
  deleted: boolean;
};

export type ChatMessageDto = {
  id: number;
  conversationId: number;
  kind: ChatMessageKind;
  senderId: number | null;
  senderName: string | null;
  body: string | null;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  attachments: ChatAttachmentDto[];
  /** Yanıtlanan mesaj (silindiyse ya da yoksa null değil, "deleted" işaretli) */
  replyTo: ChatReplyPreview | null;
  /** Emoji tepkileri, ilk bırakılan önce */
  reactions: ChatReactionDto[];
  /** Başka bir sohbetten iletildi */
  forwarded: boolean;
  /** Toplu mesajla gönderildi */
  broadcast: boolean;
  /** Metinde @ ile etiketlenenler */
  mentions: { id: number; name: string }[];
  /** Bu kişi yıldızladı */
  starred: boolean;
};

/** Grubun üstünde duran mesaj */
export type ChatPinnedMessage = { id: number; senderId: number | null; senderName: string | null; preview: string };

/** Bütün sohbetlerde arama ve yıldızlı mesajlar: mesaj, hangi sohbette olduğuyla */
export type ChatMessageHit = {
  message: ChatMessageDto;
  conversation: Pick<ChatConversationSummary, "id" | "type" | "name" | "otherUser" | "photoPath">;
};

export type ChatMediaItem = {
  messageId: number;
  attachment: ChatAttachmentDto;
  senderName: string | null;
  createdAt: string;
};

export type ChatMessagesResponse = {
  messages: ChatMessageDto[];
  /** Daha eski mesaj var mı (yukarı kaydırınca yüklenir) */
  hasMore: boolean;
  /** Üyelerin okuduğu son mesaj: okundu işaretleri */
  readState: { userId: number; lastReadMessageId: number }[];
  /** Sonraki yenilemede "since" olarak geri gönderilir */
  serverTime: string;
  /** Şu an yazanlar ("Ahmet yazıyor…") */
  typing: string[];
  /** Grubun üstüne sabitlenen mesajlar (birebirde boş) */
  pinned: ChatPinnedMessage[];
};

type UploadedFile = Pick<Express.Multer.File, "originalname" | "filename" | "size" | "mimetype">;

/** Mesaj gönderirken metin dışındaki alanlar (multipart) */
export type ChatSendOptions = {
  replyToId: number | null;
  /** Tek dosya sesli mesaj kaydıysa */
  voice: boolean;
  voiceDurationSec: number | null;
};

/** Kendi mesajını bu kadar süre içinde düzenleyebilir */
const EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

/* ---------------- Yardımcılar ---------------- */

const fullName = (person: { firstName: string; lastName: string }) =>
  `${person.firstName} ${person.lastName}`.trim();

function toPerson(row: ChatPersonRow): ChatPerson {
  const parts = [row.profile?.jobTitle?.nameTr, row.profile?.company?.name].filter(
    (value): value is string => Boolean(value),
  );
  return {
    id: row.id,
    firstName: row.firstName,
    lastName: row.lastName,
    fullName: fullName(row),
    subtitle: parts.length > 0 ? parts.join(" · ") : null,
    isActive: row.isActive,
  };
}

/** "0:42" */
function formatDuration(seconds: number | null): string {
  if (!seconds || seconds < 0) return "";
  const minutes = Math.floor(seconds / 60);
  return ` (${minutes}:${String(seconds % 60).padStart(2, "0")})`;
}

type PreviewSource = {
  body: string | null;
  deletedAt: Date | null;
  attachments: { fileName: string; mimeType: string; isVoice: boolean; durationSec: number | null }[];
};

function previewOf(row: PreviewSource): string {
  if (row.deletedAt) return "Bu mesaj silindi";
  const text = row.body?.replace(/\s+/g, " ").trim();
  if (text) return text.length > 120 ? `${text.slice(0, 117)}…` : text;
  const first = row.attachments[0];
  if (!first) return "";
  if (first.isVoice) return `Sesli mesaj${formatDuration(first.durationSec)}`;
  const extra = row.attachments.length > 1 ? ` (+${row.attachments.length - 1})` : "";
  if (isChatImageMime(first.mimeType)) return `Fotoğraf${extra}`;
  if (isChatVideoMime(first.mimeType)) return `Video${extra}`;
  return `${first.fileName}${extra}`;
}

function toLastMessage(row: ChatMessageRow): ChatLastMessage {
  return {
    id: row.id,
    kind: row.kind,
    senderId: row.senderId,
    senderName: row.sender ? fullName(row.sender) : null,
    preview: previewOf(row),
    createdAt: row.createdAt.toISOString(),
    deleted: row.deletedAt !== null,
  };
}

function toAttachment(file: ChatMessageRow["attachments"][number]): ChatAttachmentDto {
  return {
    id: file.id,
    fileName: file.fileName,
    size: file.size,
    mimeType: file.mimeType,
    inline: isChatInlineMime(file.mimeType),
    isImage: isChatImageMime(file.mimeType),
    isVideo: isChatVideoMime(file.mimeType),
    isAudio: isChatAudioMime(file.mimeType),
    isVoice: file.isVoice,
    durationSec: file.durationSec,
    path: `/chat/files/${signChatFileToken({ attachmentId: file.id, storedName: file.storedName })}`,
  };
}

function groupReactions(rows: ChatMessageRow["reactions"]): ChatReactionDto[] {
  const groups = new Map<string, ChatReactionDto>();
  for (const row of rows) {
    const group = groups.get(row.emoji) ?? { emoji: row.emoji, count: 0, users: [] };
    group.count += 1;
    group.users.push({ id: row.userId, name: fullName(row.user) });
    groups.set(row.emoji, group);
  }
  return [...groups.values()];
}

function toMessage(row: ChatMessageRow, viewerId: number): ChatMessageDto {
  return {
    id: row.id,
    conversationId: row.conversationId,
    kind: row.kind,
    senderId: row.senderId,
    senderName: row.sender ? fullName(row.sender) : null,
    body: row.deletedAt ? null : row.body,
    createdAt: row.createdAt.toISOString(),
    editedAt: row.editedAt?.toISOString() ?? null,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    attachments: row.deletedAt
      ? []
      : row.attachments.map(toAttachment),
    reactions: row.deletedAt ? [] : groupReactions(row.reactions),
    forwarded: row.forwarded,
    broadcast: row.broadcast,
    mentions: row.deletedAt ? [] : row.mentions.map((item) => ({ id: item.userId, name: fullName(item.user) })),
    starred: !row.deletedAt && row.starredBy.some((item) => item.userId === viewerId),
    replyTo:
      row.replyToId === null
        ? null
        : row.replyTo
          ? {
              id: row.replyTo.id,
              senderId: row.replyTo.senderId,
              senderName: row.replyTo.sender ? fullName(row.replyTo.sender) : null,
              preview: previewOf(row.replyTo),
              deleted: row.replyTo.deletedAt !== null,
            }
          : null,
  };
}

const notFound = () =>
  new AppError("Sohbet bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "CHAT_NOT_FOUND" });

const forbidden = (message: string) =>
  new AppError(message, { statusCode: HTTP_STATUS.FORBIDDEN, code: "CHAT_FORBIDDEN" });

const invalid = (message: string, field?: string) =>
  new AppError(message, {
    statusCode: HTTP_STATUS.UNPROCESSABLE_ENTITY,
    code: "VALIDATION_ERROR",
    ...(field ? { errors: [{ field, message }] } : {}),
  });

/** "a, b ve c" */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} ve ${names[names.length - 1]}`;
}

const MENTION_NAME_CHAR = /[\p{L}\p{N}]/u;

/**
 * Metinde "@Ad SOYAD" yazan grup üyeleri. Ad uzunluğuna göre bakılır:
 * "@Ali Kayan" yazınca "Ali Kaya" etiketlenmiş sayılmaz.
 */
export function findMentions(body: string, members: { userId: number; name: string }[]): number[] {
  const found = new Set<number>();
  if (!body.includes("@")) return [];
  const names = members.filter((member) => member.name).sort((a, b) => b.name.length - a.name.length);
  for (let at = body.indexOf("@"); at >= 0; at = body.indexOf("@", at + 1)) {
    // "ali@firma.com" gibi adresler etiket değildir
    if (at > 0 && MENTION_NAME_CHAR.test(body[at - 1]!)) continue;
    const rest = body.slice(at + 1);
    const hit = names.find(({ name }) => rest.startsWith(name) && !MENTION_NAME_CHAR.test(rest[name.length] ?? " "));
    if (!hit) continue;
    for (const member of names) if (member.name === hit.name) found.add(member.userId);
  }
  return [...found];
}

/** Grubun üstünde en fazla bu kadar mesaj durur */
const MAX_PINNED = 3;

/* ---------------- Servis ---------------- */

/** Gönderilecek metni ve ekleri kontrol eder (normal ve toplu mesaj) */
function buildOutgoing(
  rawBody: unknown,
  files: UploadedFile[],
  options: Pick<ChatSendOptions, "voice" | "voiceDurationSec">,
) {
  const body = typeof rawBody === "string" ? rawBody.trim() : "";
  if (!body && files.length === 0) throw invalid("Mesaj boş olamaz.", "body");
  if (body.length > CHAT_MESSAGE_MAX_LENGTH) {
    throw invalid(`Mesaj en fazla ${CHAT_MESSAGE_MAX_LENGTH} karakter olabilir.`, "body");
  }

  if (options.voice && files.length !== 1) throw invalid("Sesli mesaj kaydı bulunamadı.");

  const attachments = files.map((file) => {
    const fileName = cleanFileName(file.originalname);
    const mimeType = chatMime(fileName, file.mimetype) ?? "application/octet-stream";
    if (!isChatVideoMime(mimeType) && file.size > CHAT_MAX_FILE_SIZE) {
      throw invalid(`"${fileName}" 20 MB'tan büyük olamaz. Yalnızca videolar 50 MB'a kadar gönderilebilir.`);
    }
    const isVoice = options.voice && isChatAudioMime(mimeType);
    return {
      fileName: isVoice ? "Sesli mesaj" : fileName,
      storedName: file.filename,
      mimeType,
      size: file.size,
      isVoice,
      durationSec: isVoice ? options.voiceDurationSec : null,
    };
  });
  return { body, attachments };
}

/** Toplu mesajda bir seferde en fazla bu kadar alıcı */
export const CHAT_BROADCAST_MAX_RECIPIENTS = 1000;

/** KİS yetkisi olmayan kişiye yazılamaz */
function blockedRecipient(name?: string) {
  return new AppError(
    name ? `${name} KİS'i kullanamıyor, mesaj gönderilemez.` : "Seçilen kişilerden biri KİS'i kullanamıyor.",
    { statusCode: HTTP_STATUS.BAD_REQUEST, code: "CHAT_RECIPIENT_BLOCKED" },
  );
}

/**
 * KİS – Kokpit İletişim Sistemi. Herkes birebir yazar; grubu "KİS'te grup
 * kur" izni olanlar kurar. Yetkilendirme'de "KİS'i görüntüle" olmayan kişi KİS'i
 * kullanamaz (rota katmanında), kişi listesinde görünmez ve kimse ona yazamaz.
 * Grubu kuran yönetici olur; yöneticiler kişi ekler/çıkarır, grup adını
 * değiştirir, başka üyeyi yönetici yapar. Herkes kendi mesajını düzenler
 * (24 saat içinde) ve siler. Bir sohbeti yalnızca üyeleri görür.
 */
export class ChatService {
  constructor(private readonly repository: ChatRepository) {}

  /* ---------- Kişiler ---------- */

  async people(viewerId: number): Promise<ChatPerson[]> {
    const [rows, blocked] = await Promise.all([
      this.repository.findActivePeople(),
      this.repository.findChatBlockedUserIds(),
    ]);
    return rows.filter((row) => row.id !== viewerId && !blocked.has(row.id)).map(toPerson);
  }

  /* ---------- Sohbet listesi ---------- */

  async list(viewerId: number): Promise<ChatConversationSummary[]> {
    const rows = await this.repository.findConversationsOf(viewerId);
    const [lastMessages, unread] = await Promise.all([
      this.repository.findLastMessages(rows.map((row) => row.id), viewerId),
      this.repository.unreadCounts(viewerId),
    ]);
    const pinnedAt = (row: ChatConversationRow) =>
      row.members.find((member) => member.userId === viewerId)?.pinnedAt?.getTime() ?? 0;
    return (
      rows
        // Henüz mesaj yazılmamış birebir sohbetler listede görünmez
        .filter((row) => row.type === "GROUP" || lastMessages.has(row.id))
        // Sabitlenenler en üstte (en son sabitlenen önce), sonra son mesaja göre
        .sort((a, b) => pinnedAt(b) - pinnedAt(a))
        .map((row) => this.toSummary(row, viewerId, lastMessages.get(row.id) ?? null, unread.get(row.id)))
    );
  }

  /** Menü rozeti ve zil: sessize alınan sohbetlerde yalnız etiketlendiği mesajlar sayılır */
  async unreadTotal(viewerId: number): Promise<number> {
    const [counts, muted] = await Promise.all([
      this.repository.unreadCounts(viewerId),
      this.repository.mutedConversationIds(viewerId),
    ]);
    let total = 0;
    counts.forEach((unread, conversationId) => {
      total += muted.has(conversationId) ? unread.mentions : unread.count;
    });
    return total;
  }

  async detail(viewerId: number, id: number): Promise<ChatConversationDetail> {
    const row = await this.memberConversation(viewerId, id);
    const [lastMessages, unread] = await Promise.all([
      this.repository.findLastMessages([id], viewerId),
      this.repository.unreadCounts(viewerId),
    ]);
    return this.toDetail(row, viewerId, lastMessages.get(id) ?? null, unread.get(id));
  }

  /* ---------- Sohbet açma ---------- */

  /** Birebir sohbet: varsa açılır, yoksa kurulur */
  async openDirect(viewerId: number, userId: number): Promise<ChatConversationDetail> {
    if (userId === viewerId) throw invalid("Kendinize mesaj gönderemezsiniz.", "userId");

    const [other] = await this.repository.findActiveUsers([userId]);
    if (!other) throw invalid("Seçilen kişi bulunamadı ya da pasif.", "userId");
    if ((await this.repository.findChatBlockedUserIds()).has(userId)) throw blockedRecipient(fullName(other));

    const key = [viewerId, userId].sort((a, b) => a - b).join(":");
    let row = await this.repository.findByDirectKey(key);
    if (!row) {
      try {
        row = await this.repository.createDirect(key, viewerId, userId);
      } catch {
        // Aynı anda iki taraf açtıysa diğerinin kurduğu sohbet kullanılır
        row = await this.repository.findByDirectKey(key);
        if (!row) throw notFound();
      }
    }
    return this.detail(viewerId, row.id);
  }

  async createGroup(viewerId: number, name: string, memberIds: number[]): Promise<ChatConversationDetail> {
    const ids = memberIds.filter((id) => id !== viewerId);
    if (ids.length === 0) throw invalid("Gruba en az bir kişi ekleyin.", "memberIds");

    const [users, creator] = await Promise.all([
      this.repository.findActiveUsers(ids),
      this.repository.findActiveUsers([viewerId]),
    ]);
    if (users.length !== ids.length) throw invalid("Seçilen kişilerden biri bulunamadı ya da pasif.", "memberIds");
    await this.assertNoneBlocked(ids);

    const creatorName = creator[0] ? fullName(creator[0]) : "";
    const row = await this.repository.createGroup(
      name,
      viewerId,
      ids,
      `${creatorName} "${name}" grubunu kurdu.`,
    );
    return this.detail(viewerId, row.id);
  }

  /* ---------- Grup yönetimi ---------- */

  /** Grup adı ve/veya açıklaması (yönetici) */
  async updateGroup(
    viewerId: number,
    id: number,
    input: { name?: string; description?: string | null },
  ): Promise<ChatConversationDetail> {
    const row = await this.adminGroup(viewerId, id);
    const actor = this.nameIn(row, viewerId);
    const data: { name?: string; description?: string | null } = {};
    const texts: string[] = [];

    if (input.name !== undefined && input.name !== row.name) {
      data.name = input.name;
      texts.push(`${actor} grup adını "${input.name}" olarak değiştirdi.`);
    }
    if (input.description !== undefined) {
      const description = input.description?.trim() || null;
      if (description !== row.description) {
        data.description = description;
        texts.push(description ? `${actor} grup açıklamasını değiştirdi.` : `${actor} grup açıklamasını kaldırdı.`);
      }
    }
    if (texts.length > 0) await this.repository.updateGroup(id, data, texts);
    return this.detail(viewerId, id);
  }

  /** Grup fotoğrafı (yönetici); null gelirse fotoğraf kaldırılır */
  async setPhoto(viewerId: number, id: number, file: UploadedFile | null): Promise<ChatConversationDetail> {
    try {
      const row = await this.adminGroup(viewerId, id);
      const actor = this.nameIn(row, viewerId);
      if (!file && !row.photoStoredName) return this.detail(viewerId, id);
      const old = await this.repository.setPhoto(
        id,
        file?.filename ?? null,
        file ? `${actor} grup fotoğrafını değiştirdi.` : `${actor} grup fotoğrafını kaldırdı.`,
      );
      await removeChatFile(old);
      return this.detail(viewerId, id);
    } catch (error) {
      if (file) await removeChatFile(file.filename);
      throw error;
    }
  }

  /** Grup fotoğrafının süreli bağlantısındaki dosya */
  async resolvePhotoToken(token: string) {
    const link = verifyChatPhotoToken(token);
    const row = link ? await this.repository.findConversation(link.conversationId) : null;
    if (!link || !row || row.photoStoredName !== link.storedName) {
      throw new AppError("Fotoğraf bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "FILE_NOT_FOUND" });
    }
    return link.storedName;
  }

  /** Kişiye özel: sessize alma, sabitleme */
  async updateSettings(
    viewerId: number,
    id: number,
    input: { muted?: boolean; pinned?: boolean },
  ): Promise<ChatConversationDetail> {
    await this.memberConversation(viewerId, id);
    await this.repository.updateSettings(id, viewerId, {
      ...(input.muted !== undefined ? { muted: input.muted } : {}),
      ...(input.pinned !== undefined ? { pinnedAt: input.pinned ? new Date() : null } : {}),
    });
    return this.detail(viewerId, id);
  }

  /** Sohbet içinde arama */
  async search(viewerId: number, id: number, query: string): Promise<ChatMessageDto[]> {
    await this.memberConversation(viewerId, id);
    const text = query.trim();
    if (text.length < 2) return [];
    const rows = await this.repository.searchMessages(viewerId, text.slice(0, 100), id);
    return rows.map((row) => toMessage(row, viewerId));
  }

  /** Kişinin bütün sohbetlerinde mesaj arama */
  async searchAll(viewerId: number, query: string): Promise<ChatMessageHit[]> {
    const text = query.trim();
    if (text.length < 2) return [];
    return this.toHits(viewerId, await this.repository.searchMessages(viewerId, text.slice(0, 100), null));
  }

  /* ---------- Yıldızlı mesajlar (kişiye özel) ---------- */

  async starred(viewerId: number): Promise<ChatMessageHit[]> {
    return this.toHits(viewerId, await this.repository.findStarred(viewerId));
  }

  async star(viewerId: number, messageId: number, starred: boolean): Promise<ChatMessageDto> {
    const message = await this.textMessage(viewerId, messageId, "Bu mesaj yıldızlanamaz.");
    await this.repository.setStarred(message.id, viewerId, starred);
    return toMessage((await this.repository.findMessage(messageId))!, viewerId);
  }

  /* ---------- Gruba mesaj sabitleme ---------- */

  /** Mesajı grubun üstüne sabitler ya da kaldırır (grup yöneticisi) */
  async pin(viewerId: number, messageId: number, pinned: boolean): Promise<ChatPinnedMessage[]> {
    const message = await this.textMessage(viewerId, messageId, "Bu mesaj sabitlenemez.");
    const row = await this.adminGroup(viewerId, message.conversationId);
    if (pinned !== Boolean(message.pinnedAt)) {
      if (pinned && (await this.repository.countPinned(row.id)) >= MAX_PINNED) {
        throw invalid(`Bir grupta en fazla ${MAX_PINNED} mesaj sabitlenebilir. Önce birinin sabitlemesini kaldırın.`);
      }
      await this.repository.setPinned(
        row.id,
        messageId,
        pinned ? `${this.nameIn(row, viewerId)} bir mesajı sabitledi.` : null,
      );
    }
    return this.pinnedOf(row, viewerId);
  }

  /* ---------- Sohbeti silme (yalnız kendi ekranından) ---------- */

  /**
   * Bu mesaja kadar olan geçmiş yalnız bu kişiden kalkar; karşı taraf görmeye
   * devam eder. Birebir sohbet listeden de düşer, yeni mesaj gelince döner.
   * Mesaj numarası ekrandan gelir: o sırada gelen, görülmemiş mesaj silinmez.
   */
  async clear(viewerId: number, id: number, messageId: number): Promise<void> {
    await this.memberConversation(viewerId, id);
    const message = await this.repository.findMessageMeta(messageId);
    if (!message || message.conversationId !== id) throw invalid("Mesaj bulunamadı.");
    await this.repository.clearConversation(id, viewerId, messageId);
  }

  /** Sohbette paylaşılan fotoğraf, video ve belgeler */
  async media(viewerId: number, id: number): Promise<ChatMediaItem[]> {
    const row = await this.memberConversation(viewerId, id);
    const rows = await this.repository.findMedia(id, this.viewerOf(row, viewerId));
    return rows.map((file) => ({
      messageId: file.message.id,
      attachment: toAttachment(file),
      senderName: file.message.sender ? fullName(file.message.sender) : null,
      createdAt: file.message.createdAt.toISOString(),
    }));
  }

  /** "Yazıyor…": yazan kişi birkaç saniyede bir bildirir */
  async typing(viewerId: number, id: number, active: boolean): Promise<void> {
    const row = await this.memberConversation(viewerId, id);
    if (active) markTyping(id, viewerId, this.nameIn(row, viewerId));
    else stopTyping(id, viewerId);
  }

  /** Mesajı başka sohbetlere iletir (metin ve ekler kopyalanır) */
  async forward(viewerId: number, messageId: number, conversationIds: number[]): Promise<number> {
    const message = await this.repository.findMessage(messageId);
    if (!message) {
      throw new AppError("Mesaj bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "MESSAGE_NOT_FOUND" });
    }
    await this.memberConversation(viewerId, message.conversationId);
    if (message.kind !== "TEXT" || message.deletedAt) throw invalid("Bu mesaj iletilemez.");

    // Önce bütün hedeflerin üyesi olduğundan ve yazılabildiğinden emin ol
    for (const target of conversationIds) {
      await this.assertDirectWritable(viewerId, await this.memberConversation(viewerId, target));
    }

    let sent = 0;
    for (const target of conversationIds) {
      const copies: Parameters<ChatRepository["createMessage"]>[3] = [];
      try {
        for (const file of message.attachments) {
          copies.push({
            fileName: file.fileName,
            storedName: await copyChatFile(file.storedName, file.fileName),
            mimeType: file.mimeType,
            size: file.size,
            isVoice: file.isVoice,
            durationSec: file.durationSec,
          });
        }
        const forwarded = await this.repository.createMessage(target, viewerId, message.body, copies, null, true);
        pushChatMessage(forwarded);
        stopTyping(target, viewerId);
        sent += 1;
      } catch (error) {
        await Promise.all(copies.map((copy) => removeChatFile(copy.storedName)));
        throw error;
      }
    }
    return sent;
  }

  async addMembers(viewerId: number, id: number, userIds: number[]): Promise<ChatConversationDetail> {
    const row = await this.adminGroup(viewerId, id);
    const existing = new Set(row.members.map((member) => member.userId));
    const ids = userIds.filter((userId) => !existing.has(userId));
    if (ids.length === 0) throw invalid("Seçilen kişiler zaten grupta.", "userIds");

    const users = await this.repository.findActiveUsers(ids);
    if (users.length !== ids.length) throw invalid("Seçilen kişilerden biri bulunamadı ya da pasif.", "userIds");
    await this.assertNoneBlocked(ids);

    await this.repository.addMembers(
      id,
      ids,
      `${this.nameIn(row, viewerId)} gruba ekledi: ${joinNames(users.map(fullName))}.`,
    );
    return this.detail(viewerId, id);
  }

  /** Yönetici bir üyeyi çıkarır ya da kişi gruptan kendisi ayrılır */
  async removeMember(viewerId: number, id: number, userId: number): Promise<ChatConversationDetail | null> {
    const row = await this.memberConversation(viewerId, id);
    if (row.type !== "GROUP") throw invalid("Birebir sohbetten kişi çıkarılamaz.");

    const target = row.members.find((member) => member.userId === userId);
    if (!target) throw invalid("Kişi bu grupta değil.");

    const leaving = userId === viewerId;
    if (!leaving && !this.isAdmin(row, viewerId)) {
      throw forbidden("Gruptan kişi çıkarmak için grup yöneticisi olmalısınız.");
    }

    const text = leaving
      ? `${fullName(target.user)} gruptan ayrıldı.`
      : `${this.nameIn(row, viewerId)} gruptan çıkardı: ${fullName(target.user)}.`;
    const files = await this.repository.removeMember(id, userId, text);
    await Promise.all(files.map(removeChatFile));

    return leaving ? null : this.detail(viewerId, id);
  }

  async setAdmin(viewerId: number, id: number, userId: number, isAdmin: boolean): Promise<ChatConversationDetail> {
    const row = await this.adminGroup(viewerId, id);
    if (!row.members.some((member) => member.userId === userId)) throw invalid("Kişi bu grupta değil.");
    if (!isAdmin && userId === viewerId && row.members.filter((member) => member.isAdmin).length <= 1) {
      throw invalid("Grubun en az bir yöneticisi olmalı.");
    }
    await this.repository.setAdmin(id, userId, isAdmin);
    return this.detail(viewerId, id);
  }

  /* ---------- Mesajlar ---------- */

  async messages(viewerId: number, id: number, query: ChatMessagesQuery): Promise<ChatMessagesResponse> {
    const row = await this.memberConversation(viewerId, id);
    const viewer = this.viewerOf(row, viewerId);
    const serverTime = new Date();

    let rows: ChatMessageRow[];
    let hasMore = false;
    if (query.after !== undefined) {
      rows = await this.repository.findChanges(id, viewer, query.after, query.since ? new Date(query.since) : null);
    } else {
      const page = await this.repository.findPage(id, viewer, query.before);
      rows = page.rows;
      hasMore = page.hasMore;
    }

    return {
      messages: rows.map((item) => toMessage(item, viewerId)),
      hasMore,
      readState: row.members.map((member) => ({
        userId: member.userId,
        lastReadMessageId: member.lastReadMessageId,
      })),
      serverTime: serverTime.toISOString(),
      typing: typingNames(id, viewerId),
      pinned: await this.pinnedOf(row, viewerId),
    };
  }

  async send(
    viewerId: number,
    id: number,
    rawBody: unknown,
    files: UploadedFile[],
    options: ChatSendOptions,
  ): Promise<ChatMessageDto> {
    const cleanup = () => Promise.all(files.map((file) => removeChatFile(file.filename)));

    try {
      const conversation = await this.memberConversation(viewerId, id);
      await this.assertDirectWritable(viewerId, conversation);

      const { body, attachments } = buildOutgoing(rawBody, files, options);

      // Yanıtlanan mesaj aynı sohbette olmalı
      if (options.replyToId !== null) {
        const target = await this.repository.findMessageMeta(options.replyToId);
        if (!target || target.conversationId !== id || target.kind !== "TEXT") {
          throw invalid("Yanıtlanan mesaj bulunamadı.");
        }
      }

      const message = await this.repository.createMessage(
        id,
        viewerId,
        body || null,
        attachments,
        options.replyToId,
        false,
        false,
        this.mentionsIn(conversation, viewerId, body),
      );
      stopTyping(id, viewerId);
      pushChatMessage(message);
      return toMessage(message, viewerId);
    } catch (error) {
      await cleanup();
      throw error;
    }
  }

  /**
   * Toplu mesaj: aynı mesaj her alıcıya kendi birebir sohbetinde ayrı ayrı
   * gider (WhatsApp'taki gibi). Alıcılar birbirini görmez; cevaplar yalnız
   * gönderene gelir. KİS yetkisi olmayan ya da pasif kişiler atlanır.
   * Ekler her alıcı için kopyalanır (biri silince diğerlerinde kalsın).
   */
  async broadcast(
    viewerId: number,
    rawBody: unknown,
    files: UploadedFile[],
    rawUserIds: number[],
  ): Promise<{ sent: number; skipped: number }> {
    const cleanup = () => Promise.all(files.map((file) => removeChatFile(file.filename)));

    try {
      const ids = [...new Set(rawUserIds)].filter((id) => id !== viewerId);
      if (ids.length === 0) throw invalid("En az bir kişi seçin.", "userIds");
      if (ids.length > CHAT_BROADCAST_MAX_RECIPIENTS) {
        throw invalid(`Toplu mesaj en fazla ${CHAT_BROADCAST_MAX_RECIPIENTS} kişiye gönderilebilir.`, "userIds");
      }

      const { body, attachments } = buildOutgoing(rawBody, files, { voice: false, voiceDurationSec: null });

      const [users, blocked] = await Promise.all([
        this.repository.findActiveUsers(ids),
        this.repository.findChatBlockedUserIds(),
      ]);
      const recipients = users.filter((user) => !blocked.has(user.id));
      if (recipients.length === 0) throw invalid("Seçilen kişilerin hiçbirine mesaj gönderilemiyor.", "userIds");

      let sent = 0;
      for (const recipient of recipients) {
        const key = [viewerId, recipient.id].sort((a, b) => a - b).join(":");
        let conversation = await this.repository.findByDirectKey(key);
        if (!conversation) {
          try {
            conversation = await this.repository.createDirect(key, viewerId, recipient.id);
          } catch {
            conversation = await this.repository.findByDirectKey(key);
            if (!conversation) continue;
          }
        }

        const copies: typeof attachments = [];
        try {
          for (const file of attachments) {
            copies.push({ ...file, storedName: await copyChatFile(file.storedName, file.fileName) });
          }
          const created = await this.repository.createMessage(
            conversation.id,
            viewerId,
            body || null,
            copies,
            null,
            false,
            true,
          );
          pushChatMessage(created);
          sent += 1;
        } catch (error) {
          await Promise.all(copies.map((copy) => removeChatFile(copy.storedName)));
          throw error;
        }
      }

      // Yüklenen asıl dosyalar kopyalandı; kendileri artık gerekmez
      await cleanup();
      return { sent, skipped: ids.length - sent };
    } catch (error) {
      await cleanup();
      throw error;
    }
  }

  async edit(viewerId: number, messageId: number, body: string): Promise<ChatMessageDto> {
    const message = await this.ownMessage(viewerId, messageId);
    if (Date.now() - message.createdAt.getTime() > EDIT_WINDOW_MS) {
      throw invalid("Mesaj yalnızca gönderildikten sonraki 24 saat içinde düzenlenebilir.");
    }
    const conversation = await this.memberConversation(viewerId, message.conversationId);
    return toMessage(
      await this.repository.editMessage(messageId, body, this.mentionsIn(conversation, viewerId, body)),
      viewerId,
    );
  }

  async remove(viewerId: number, messageId: number): Promise<ChatMessageDto> {
    await this.ownMessage(viewerId, messageId);
    const files = await this.repository.deleteMessage(messageId);
    await Promise.all(files.map(removeChatFile));
    const row = await this.repository.findMessage(messageId);
    return toMessage(row!, viewerId);
  }

  /** Mesaja emoji bırakır; aynı emoji tekrar seçilirse ya da null gelirse kaldırır */
  async react(viewerId: number, messageId: number, emoji: string | null): Promise<ChatMessageDto> {
    const message = await this.repository.findMessage(messageId);
    if (!message) {
      throw new AppError("Mesaj bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "MESSAGE_NOT_FOUND" });
    }
    await this.memberConversation(viewerId, message.conversationId);
    if (message.kind !== "TEXT" || message.deletedAt) throw invalid("Bu mesaja tepki bırakılamaz.");

    const current = message.reactions.find((reaction) => reaction.userId === viewerId)?.emoji ?? null;
    const next = emoji && emoji !== current ? emoji : null;
    return toMessage(await this.repository.setReaction(messageId, viewerId, next), viewerId);
  }

  /** "Benden sil": mesaj yalnızca bu kişinin ekranından kalkar, diğerleri görmeye devam eder */
  async hide(viewerId: number, messageId: number): Promise<void> {
    const message = await this.repository.findMessageMeta(messageId);
    if (!message) {
      throw new AppError("Mesaj bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "MESSAGE_NOT_FOUND" });
    }
    await this.memberConversation(viewerId, message.conversationId);
    await this.repository.hideMessage(messageId, viewerId);
  }

  async markRead(viewerId: number, id: number, messageId: number): Promise<void> {
    await this.memberConversation(viewerId, id);
    await this.repository.markRead(id, viewerId, messageId);
  }

  /* ---------- Dosya ---------- */

  /** Süreli bağlantıdaki dosya; bağlantı bozuk ya da dosya silinmişse hata */
  async resolveFileToken(token: string) {
    const notAvailable = new AppError("Bağlantının süresi doldu. Sayfayı yenileyip tekrar deneyin.", {
      statusCode: HTTP_STATUS.NOT_FOUND,
      code: "FILE_NOT_FOUND",
    });
    const link = verifyChatFileToken(token);
    if (!link) throw notAvailable;
    const file = await this.repository.findAttachment(link.attachmentId);
    if (!file || file.storedName !== link.storedName) throw notAvailable;
    return file;
  }

  /* ---------- İç yardımcılar ---------- */

  private async memberConversation(viewerId: number, id: number): Promise<ChatConversationRow> {
    const row = await this.repository.findConversation(id);
    if (!row || !row.members.some((member) => member.userId === viewerId)) throw notFound();
    return row;
  }

  /** Bu kişinin sohbette gördüğü kısım ("Sohbeti sil" dediği yerden sonrası) */
  private viewerOf(row: ChatConversationRow, viewerId: number): ChatViewer {
    const member = row.members.find((item) => item.userId === viewerId);
    return { id: viewerId, clearedMessageId: member?.clearedMessageId ?? 0 };
  }

  /** Grupta @ ile etiketlenenler (yazan kişi hariç); birebirde etiket yoktur */
  private mentionsIn(row: ChatConversationRow, viewerId: number, body: string): number[] {
    if (row.type !== "GROUP") return [];
    return findMentions(
      body,
      row.members
        .filter((member) => member.userId !== viewerId)
        .map((member) => ({ userId: member.userId, name: fullName(member.user) })),
    );
  }

  private async pinnedOf(row: ChatConversationRow, viewerId: number): Promise<ChatPinnedMessage[]> {
    if (row.type !== "GROUP") return [];
    const rows = await this.repository.findPinned(row.id, this.viewerOf(row, viewerId));
    return rows.map((item) => ({
      id: item.id,
      senderId: item.senderId,
      senderName: item.sender ? fullName(item.sender) : null,
      preview: previewOf(item),
    }));
  }

  /** Üyesi olduğu sohbetteki, silinmemiş kişi mesajı (yıldızlama, sabitleme) */
  private async textMessage(viewerId: number, messageId: number, problem: string): Promise<ChatMessageRow> {
    const message = await this.repository.findMessage(messageId);
    if (!message) {
      throw new AppError("Mesaj bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "MESSAGE_NOT_FOUND" });
    }
    await this.memberConversation(viewerId, message.conversationId);
    if (message.kind !== "TEXT" || message.deletedAt) throw invalid(problem);
    return message;
  }

  /** Mesajları hangi sohbette olduklarıyla döner */
  private async toHits(viewerId: number, rows: ChatMessageRow[]): Promise<ChatMessageHit[]> {
    if (rows.length === 0) return [];
    const conversations = new Map(
      (await this.repository.findConversationsOf(viewerId)).map((row) => [row.id, row]),
    );
    return rows.flatMap((row) => {
      const conversation = conversations.get(row.conversationId);
      if (!conversation) return [];
      const { id, type, name, otherUser, photoPath } = this.toSummary(conversation, viewerId, null, undefined);
      return [{ message: toMessage(row, viewerId), conversation: { id, type, name, otherUser, photoPath } }];
    });
  }

  /** Seçilen kişilerden KİS yetkisi olmayan olan varsa işlem yapılmaz */
  private async assertNoneBlocked(ids: number[]): Promise<void> {
    const blocked = await this.repository.findChatBlockedUserIds();
    if (ids.some((id) => blocked.has(id))) throw blockedRecipient();
  }

  /** Birebir sohbette karşı tarafın KİS yetkisi olmayansa mesaj gönderilmez */
  private async assertDirectWritable(viewerId: number, row: ChatConversationRow): Promise<void> {
    if (row.type !== "DIRECT") return;
    const other = row.members.find((member) => member.userId !== viewerId);
    if (!other) return;
    if ((await this.repository.findChatBlockedUserIds()).has(other.userId)) {
      throw blockedRecipient(this.nameIn(row, other.userId));
    }
  }

  private async adminGroup(viewerId: number, id: number): Promise<ChatConversationRow> {
    const row = await this.memberConversation(viewerId, id);
    if (row.type !== "GROUP") throw invalid("Bu işlem yalnızca gruplarda yapılabilir.");
    if (!this.isAdmin(row, viewerId)) throw forbidden("Bu işlem için grup yöneticisi olmalısınız.");
    return row;
  }

  private async ownMessage(viewerId: number, messageId: number): Promise<ChatMessageRow> {
    const message = await this.repository.findMessage(messageId);
    if (!message) throw new AppError("Mesaj bulunamadı.", { statusCode: HTTP_STATUS.NOT_FOUND, code: "MESSAGE_NOT_FOUND" });
    await this.memberConversation(viewerId, message.conversationId);
    if (message.senderId !== viewerId || message.kind !== "TEXT") {
      throw forbidden("Yalnızca kendi mesajınızı değiştirebilirsiniz.");
    }
    if (message.deletedAt) throw invalid("Bu mesaj silinmiş.");
    return message;
  }

  private isAdmin(row: ChatConversationRow, userId: number): boolean {
    return row.members.some((member) => member.userId === userId && member.isAdmin);
  }

  private nameIn(row: ChatConversationRow, userId: number): string {
    const member = row.members.find((item) => item.userId === userId);
    return member ? fullName(member.user) : "";
  }

  private toSummary(
    row: ChatConversationRow,
    viewerId: number,
    last: ChatMessageRow | null,
    unread: ChatUnread | undefined,
  ): ChatConversationSummary {
    const other =
      row.type === "DIRECT" ? row.members.find((member) => member.userId !== viewerId)?.user ?? null : null;
    return {
      id: row.id,
      type: row.type,
      name: row.type === "GROUP" ? row.name ?? "Grup" : other ? fullName(other) : "Silinmiş kişi",
      otherUser: other ? toPerson(other) : null,
      memberCount: row.members.length,
      isAdmin: this.isAdmin(row, viewerId),
      description: row.type === "GROUP" ? row.description : null,
      photoPath:
        row.type === "GROUP" && row.photoStoredName
          ? `/chat/photos/${signChatPhotoToken({ conversationId: row.id, storedName: row.photoStoredName })}`
          : null,
      muted: row.members.find((member) => member.userId === viewerId)?.muted ?? false,
      pinned: Boolean(row.members.find((member) => member.userId === viewerId)?.pinnedAt),
      lastMessage: last ? toLastMessage(last) : null,
      unreadCount: unread?.count ?? 0,
      mentioned: (unread?.mentions ?? 0) > 0,
      lastMessageAt: row.lastMessageAt?.toISOString() ?? null,
    };
  }

  private toDetail(
    row: ChatConversationRow,
    viewerId: number,
    last: ChatMessageRow | null,
    unread: ChatUnread | undefined,
  ): ChatConversationDetail {
    return {
      ...this.toSummary(row, viewerId, last, unread),
      members: row.members
        .map((member) => ({
          ...toPerson(member.user),
          isAdmin: member.isAdmin,
          lastReadMessageId: member.lastReadMessageId,
        }))
        .sort((a, b) => Number(b.isAdmin) - Number(a.isAdmin) || a.fullName.localeCompare(b.fullName, "tr")),
    };
  }
}
