import { API_URL, apiFetch } from "@/lib/api";

/* ---------- Tipler (backend: services/chat.service.ts) ---------- */

export type ChatConversationType = "DIRECT" | "GROUP";
export type ChatMessageKind = "TEXT" | "SYSTEM";

export type ChatPerson = {
  id: number;
  firstName: string;
  lastName: string;
  fullName: string;
  /** Unvan · şirket */
  subtitle: string | null;
  isActive: boolean;
};

export type ChatMember = ChatPerson & {
  isAdmin: boolean;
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

export type ChatConversation = {
  id: number;
  type: ChatConversationType;
  name: string;
  otherUser: ChatPerson | null;
  memberCount: number;
  isAdmin: boolean;
  /** Grup açıklaması */
  description: string | null;
  /** Grup fotoğrafı (süreli bağlantı) */
  photoPath: string | null;
  /** Bu kişi için sessizde: rozet ve zile sayılmaz */
  muted: boolean;
  /** Bu kişi için listenin en üstünde */
  pinned: boolean;
  lastMessage: ChatLastMessage | null;
  unreadCount: number;
  /** Okunmamışların içinde bu kişinin etiketlendiği mesaj var */
  mentioned: boolean;
  lastMessageAt: string | null;
};

export type ChatConversationDetail = ChatConversation & { members: ChatMember[] };

export type ChatAttachment = {
  id: number;
  fileName: string;
  size: number;
  mimeType: string;
  inline: boolean;
  isImage: boolean;
  isVideo: boolean;
  isAudio: boolean;
  /** Mikrofonla kaydedilen sesli mesaj */
  isVoice: boolean;
  durationSec: number | null;
  path: string;
};

export type ChatReaction = {
  emoji: string;
  count: number;
  users: { id: number; name: string }[];
};

/** Mesajın üzerinde çıkan hızlı tepkiler */
export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏", "👏", "✅"];

export type ChatReplyPreview = {
  id: number;
  senderId: number | null;
  senderName: string | null;
  preview: string;
  deleted: boolean;
};

/** Metinde @ ile etiketlenen kişi */
export type ChatMention = { id: number; name: string };

export type ChatMessage = {
  id: number;
  conversationId: number;
  kind: ChatMessageKind;
  senderId: number | null;
  senderName: string | null;
  body: string | null;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  attachments: ChatAttachment[];
  replyTo: ChatReplyPreview | null;
  reactions: ChatReaction[];
  /** Başka bir sohbetten iletildi */
  forwarded: boolean;
  /** Toplu mesajla gönderildi */
  broadcast: boolean;
  mentions: ChatMention[];
  /** Bu kişi yıldızladı */
  starred: boolean;
};

/** Grubun üstünde duran mesaj */
export type ChatPinnedMessage = { id: number; senderId: number | null; senderName: string | null; preview: string };

/** Bütün sohbetlerde arama ve yıldızlı mesajlar */
export type ChatMessageHit = {
  message: ChatMessage;
  conversation: Pick<ChatConversation, "id" | "type" | "name" | "otherUser" | "photoPath">;
};

export type ChatMediaItem = {
  messageId: number;
  attachment: ChatAttachment;
  senderName: string | null;
  createdAt: string;
};

export type ChatMessagesResponse = {
  messages: ChatMessage[];
  hasMore: boolean;
  readState: { userId: number; lastReadMessageId: number }[];
  serverTime: string;
  /** Şu an yazanların adları */
  typing: string[];
  /** Grubun üstüne sabitlenen mesajlar */
  pinned: ChatPinnedMessage[];
};

/** Mesaj okununca / gönderilince menü rozeti yenilenir */
export const CHAT_CHANGED_EVENT = "kokpit:chat-changed";

export function announceChatChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHAT_CHANGED_EVENT));
}

export const CHAT_MAX_FILES = 5;
export const CHAT_MAX_FILE_SIZE = 20 * 1024 * 1024;
export const CHAT_MAX_VIDEO_SIZE = 50 * 1024 * 1024;
export const CHAT_MESSAGE_MAX_LENGTH = 4000;
/** Ek menüsündeki seçenekler için kabul edilen türler */
export const CHAT_ACCEPT_MEDIA = ".png,.jpg,.jpeg,.webp,.gif,.mp4,.mov,.webm";
export const CHAT_ACCEPT_DOCUMENT =
  ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.mp3,.m4a,.aac,.ogg,.wav";
export const CHAT_ACCEPT = `${CHAT_ACCEPT_MEDIA},${CHAT_ACCEPT_DOCUMENT}`;

export function isVideoFile(file: File): boolean {
  return file.type.startsWith("video/") || /\.(mp4|mov|webm)$/i.test(file.name);
}

/* ---------- İstekler ---------- */

export async function fetchChatPeople(): Promise<ChatPerson[]> {
  return (await apiFetch<{ people: ChatPerson[] }>("/chat/people")).people;
}

export async function fetchConversations(): Promise<ChatConversation[]> {
  return (await apiFetch<{ conversations: ChatConversation[] }>("/chat/conversations", { cache: "no-store" }))
    .conversations;
}

export async function fetchChatUnreadCount(): Promise<number> {
  return (await apiFetch<{ count: number }>("/chat/unread-count", { cache: "no-store" })).count;
}

export async function fetchConversation(id: number): Promise<ChatConversationDetail> {
  return (await apiFetch<{ conversation: ChatConversationDetail }>(`/chat/conversations/${id}`, { cache: "no-store" }))
    .conversation;
}

export async function openDirectConversation(userId: number): Promise<ChatConversationDetail> {
  return (
    await apiFetch<{ conversation: ChatConversationDetail }>("/chat/conversations/direct", {
      method: "POST",
      body: JSON.stringify({ userId }),
    })
  ).conversation;
}

export async function createGroup(name: string, memberIds: number[]): Promise<ChatConversationDetail> {
  return (
    await apiFetch<{ conversation: ChatConversationDetail }>("/chat/conversations/group", {
      method: "POST",
      body: JSON.stringify({ name, memberIds }),
    })
  ).conversation;
}

/** Grup adı ve/veya açıklaması (yönetici) */
export async function updateGroup(
  id: number,
  input: { name?: string; description?: string | null },
): Promise<ChatConversationDetail> {
  return (
    await apiFetch<{ conversation: ChatConversationDetail }>(`/chat/conversations/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    })
  ).conversation;
}

export async function renameGroup(id: number, name: string): Promise<ChatConversationDetail> {
  return updateGroup(id, { name });
}

export async function uploadGroupPhoto(id: number, file: File): Promise<ChatConversationDetail> {
  const data = new FormData();
  data.append("photo", file);
  return (
    await apiFetch<{ conversation: ChatConversationDetail }>(`/chat/conversations/${id}/photo`, {
      method: "POST",
      body: data,
    })
  ).conversation;
}

export async function removeGroupPhoto(id: number): Promise<ChatConversationDetail> {
  return (
    await apiFetch<{ conversation: ChatConversationDetail }>(`/chat/conversations/${id}/photo`, {
      method: "DELETE",
    })
  ).conversation;
}

/** Kişiye özel: sessize alma, sabitleme */
export async function updateConversationSettings(
  id: number,
  input: { muted?: boolean; pinned?: boolean },
): Promise<ChatConversationDetail> {
  return (
    await apiFetch<{ conversation: ChatConversationDetail }>(`/chat/conversations/${id}/settings`, {
      method: "PATCH",
      body: JSON.stringify(input),
    })
  ).conversation;
}

export async function searchConversation(id: number, query: string): Promise<ChatMessage[]> {
  return (
    await apiFetch<{ messages: ChatMessage[] }>(
      `/chat/conversations/${id}/search?q=${encodeURIComponent(query)}`,
      { cache: "no-store" },
    )
  ).messages;
}

/** Kişinin bütün sohbetlerinde mesaj arama */
export async function searchAllMessages(query: string): Promise<ChatMessageHit[]> {
  return (
    await apiFetch<{ results: ChatMessageHit[] }>(`/chat/search?q=${encodeURIComponent(query)}`, { cache: "no-store" })
  ).results;
}

export async function fetchStarredMessages(): Promise<ChatMessageHit[]> {
  return (await apiFetch<{ results: ChatMessageHit[] }>("/chat/starred", { cache: "no-store" })).results;
}

export async function starMessage(messageId: number, starred: boolean): Promise<ChatMessage> {
  return (
    await apiFetch<{ message: ChatMessage }>(`/chat/messages/${messageId}/star`, {
      method: "PUT",
      body: JSON.stringify({ starred }),
    })
  ).message;
}

/** Grubun üstüne sabitler ya da kaldırır (grup yöneticisi); güncel liste döner */
export async function pinMessage(messageId: number, pinned: boolean): Promise<ChatPinnedMessage[]> {
  return (
    await apiFetch<{ pinned: ChatPinnedMessage[] }>(`/chat/messages/${messageId}/pin`, {
      method: "PUT",
      body: JSON.stringify({ pinned }),
    })
  ).pinned;
}

/** "Sohbeti sil": bu mesaja kadar olanlar yalnız bu kişinin ekranından kalkar */
export async function clearConversation(id: number, messageId: number): Promise<void> {
  await apiFetch<null>(`/chat/conversations/${id}/clear`, {
    method: "POST",
    body: JSON.stringify({ messageId }),
  });
}

export async function fetchConversationMedia(id: number): Promise<ChatMediaItem[]> {
  return (await apiFetch<{ items: ChatMediaItem[] }>(`/chat/conversations/${id}/media`, { cache: "no-store" })).items;
}

/** "Yazıyor…" bildirimi; hata olursa sessizce geçilir */
export function sendTyping(id: number, active: boolean): void {
  apiFetch<null>(`/chat/conversations/${id}/typing`, {
    method: "POST",
    body: JSON.stringify({ active }),
  }).catch(() => undefined);
}

export async function forwardMessage(messageId: number, conversationIds: number[]): Promise<number> {
  return (
    await apiFetch<{ sent: number }>(`/chat/messages/${messageId}/forward`, {
      method: "POST",
      body: JSON.stringify({ conversationIds }),
    })
  ).sent;
}

export function chatPhotoUrl(path: string): string {
  return `${API_URL}${path}`;
}

export async function addGroupMembers(id: number, userIds: number[]): Promise<ChatConversationDetail> {
  return (
    await apiFetch<{ conversation: ChatConversationDetail }>(`/chat/conversations/${id}/members`, {
      method: "POST",
      body: JSON.stringify({ userIds }),
    })
  ).conversation;
}

/** Kendini çıkarırsa (gruptan ayrılma) null döner */
export async function removeGroupMember(id: number, userId: number): Promise<ChatConversationDetail | null> {
  return (
    await apiFetch<{ conversation: ChatConversationDetail | null }>(`/chat/conversations/${id}/members/${userId}`, {
      method: "DELETE",
    })
  ).conversation;
}

export async function setGroupAdmin(id: number, userId: number, isAdmin: boolean): Promise<ChatConversationDetail> {
  return (
    await apiFetch<{ conversation: ChatConversationDetail }>(`/chat/conversations/${id}/members/${userId}`, {
      method: "PATCH",
      body: JSON.stringify({ isAdmin }),
    })
  ).conversation;
}

/** Son sayfa ya da "before"dan önceki sayfa */
export async function fetchMessages(id: number, before?: number): Promise<ChatMessagesResponse> {
  const query = before ? `?before=${before}` : "";
  return apiFetch(`/chat/conversations/${id}/messages${query}`, { cache: "no-store" });
}

/** Açık ekranın yenilemesi: yeni mesajlar ve "since"ten beri değişenler */
export async function fetchMessageChanges(id: number, after: number, since: string): Promise<ChatMessagesResponse> {
  const query = new URLSearchParams({ after: String(after), since });
  return apiFetch(`/chat/conversations/${id}/messages?${query}`, { cache: "no-store" });
}

export type SendOptions = {
  replyToId?: number | null;
  /** Sesli mesaj: tek dosya ve kaydın süresi (saniye) */
  voiceDurationSec?: number | null;
};

export async function sendMessage(
  id: number,
  body: string,
  files: File[],
  options: SendOptions = {},
): Promise<ChatMessage> {
  const data = new FormData();
  data.append("body", body);
  if (options.replyToId) data.append("replyToId", String(options.replyToId));
  if (options.voiceDurationSec !== undefined && options.voiceDurationSec !== null) {
    data.append("voice", "1");
    data.append("voiceDuration", String(options.voiceDurationSec));
  }
  files.forEach((file) => data.append("files", file));
  return (
    await apiFetch<{ message: ChatMessage }>(`/chat/conversations/${id}/messages`, {
      method: "POST",
      body: data,
    })
  ).message;
}

/** Toplu mesaj: her alıcıya kendi birebir sohbetinde ayrı ayrı gider */
export async function sendBroadcast(
  userIds: number[],
  body: string,
  files: File[],
): Promise<{ sent: number; skipped: number }> {
  const data = new FormData();
  data.append("body", body);
  data.append("userIds", JSON.stringify(userIds));
  files.forEach((file) => data.append("files", file));
  return apiFetch<{ sent: number; skipped: number }>("/chat/broadcast", { method: "POST", body: data });
}

export async function editMessage(messageId: number, body: string): Promise<ChatMessage> {
  return (
    await apiFetch<{ message: ChatMessage }>(`/chat/messages/${messageId}`, {
      method: "PATCH",
      body: JSON.stringify({ body }),
    })
  ).message;
}

export async function deleteMessage(messageId: number): Promise<ChatMessage> {
  return (await apiFetch<{ message: ChatMessage }>(`/chat/messages/${messageId}`, { method: "DELETE" })).message;
}

/** Emoji tepkisi: aynı emoji tekrar gönderilirse ya da null ise kaldırılır */
export async function reactToMessage(messageId: number, emoji: string | null): Promise<ChatMessage> {
  return (
    await apiFetch<{ message: ChatMessage }>(`/chat/messages/${messageId}/reaction`, {
      method: "PUT",
      body: JSON.stringify({ emoji }),
    })
  ).message;
}

/** "Benden sil": mesaj yalnızca bu kişinin ekranından kalkar */
export async function hideMessage(messageId: number): Promise<void> {
  await apiFetch<null>(`/chat/messages/${messageId}/hide`, { method: "POST" });
}

export async function markConversationRead(id: number, messageId: number): Promise<void> {
  await apiFetch<null>(`/chat/conversations/${id}/read`, {
    method: "POST",
    body: JSON.stringify({ messageId }),
  });
}

/* ---------- Biçim ---------- */

/** "0:07", "1:42" */
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function chatFileUrl(file: ChatAttachment, download = false): string {
  return `${API_URL}${file.path}${download ? "?indir=1" : ""}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Mesaj balonundaki saat: "14:05" */
export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
}

/** Sohbet listesindeki zaman: bugün saat, dün "Dün", bu hafta gün adı, daha eskiyse tarih */
export function formatListTime(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  if (sameDay(date, now)) return formatTime(iso);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return "Dün";
  const diffDays = (now.getTime() - date.getTime()) / 86_400_000;
  if (diffDays < 7) return date.toLocaleDateString("tr-TR", { weekday: "long" });
  return date.toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

/** Mesajların arasındaki gün ayracı: "Bugün", "Dün", "8 Aralık 2026 Salı" */
export function formatDayLabel(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  if (sameDay(date, now)) return "Bugün";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return "Dün";
  return date.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", weekday: "long" });
}

export function dayKey(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}
