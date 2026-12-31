"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
    ArrowDown,
    ArrowLeft,
    BellOff,
    Check,
    CheckCheck,
    Copy,
    CornerUpRight,
    Download,
    Info,
    Loader2,
    Megaphone,
    Mic,
    MoreVertical,
    Paperclip,
    Pencil,
    Pin,
    PinOff,
    Plus,
    Reply,
    Search,
    SendHorizontal,
    Smile,
    SmilePlus,
    Star,
    StarOff,
    Trash2,
    X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
    CHAT_ACCEPT_DOCUMENT,
    CHAT_ACCEPT_MEDIA,
    CHAT_MAX_FILES,
    CHAT_MAX_FILE_SIZE,
    CHAT_MAX_VIDEO_SIZE,
    CHAT_MESSAGE_MAX_LENGTH,
    announceChatChanged,
    chatFileUrl,
    clearConversation,
    dayKey,
    deleteMessage,
    editMessage,
    fetchMessageChanges,
    fetchMessages,
    formatDayLabel,
    formatDuration,
    formatFileSize,
    formatTime,
    hideMessage,
    pinMessage,
    QUICK_REACTIONS,
    reactToMessage,
    searchConversation,
    sendTyping,
    starMessage,
    updateConversationSettings,
    isVideoFile,
    markConversationRead,
    sendMessage,
    type ChatAttachment,
    type ChatConversationDetail,
    type ChatMember,
    type ChatMention,
    type ChatMessage,
    type ChatMessagesResponse,
    type ChatPinnedMessage,
} from "@/lib/chat";
import { readChatDraft, saveChatDraft } from "@/lib/chat-drafts";
import { PersonAvatar } from "@/components/person-avatar";
import { cn } from "@/lib/utils";

import { fileIcon, ImageViewer } from "../../announcements";
import { ForwardDialog, MessageInfoDialog } from "./chat-dialogs";
import { ClearConversationDialog, findMentionTarget, MentionMenu, MentionText, PinnedBar } from "./chat-extras";
import { ChatModal, ConversationAvatar } from "./chat-ui";
import { AttachMenu, EMOJI_GROUPS, EmojiPicker, VoicePlayer, useVoiceRecorder, type AttachKind } from "./composer-extras";
import { ImageEditor } from "./image-editor";

/** Açık sohbetin yenilenme aralığı */
const THREAD_POLL_MS = 3_000;
/** Kullanıcı en alttan bu kadar uzaktaysa yeni mesajda kaydırma yapılmaz */
const STICK_THRESHOLD_PX = 120;

function errorText(err: unknown): string {
    return err instanceof Error && err.message ? err.message : "İşlem yapılamadı. Lütfen tekrar deneyin.";
}

/** Mesajları id'ye göre birleştirir (yeni gelenler eklenir, değişenler güncellenir) */
function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
    if (incoming.length === 0) return current;
    const map = new Map(current.map((message) => [message.id, message]));
    incoming.forEach((message) => map.set(message.id, message));
    return [...map.values()].sort((a, b) => a.id - b.id);
}

/** Metindeki web adreslerini bağlantıya çevirir */
const URL_PATTERN = /((?:https?:\/\/|www\.)[^\s<>"]+)/gi;
const URL_TRAILING = /[.,;:!?)\]'"»]+$/;

function MessageText({
    text,
    mentions,
    currentUserId,
}: {
    text: string;
    mentions: ChatMention[];
    currentUserId: number;
}) {
    const parts = text.split(URL_PATTERN);
    return (
        <>
            {parts.map((part, index) => {
                if (index % 2 === 0) {
                    return <MentionText key={index} text={part} mentions={mentions} currentUserId={currentUserId} />;
                }
                const trailing = part.match(URL_TRAILING)?.[0] ?? "";
                const url = trailing ? part.slice(0, -trailing.length) : part;
                if (!url) return part;
                const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
                return (
                    <span key={index}>
                        <a href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 [overflow-wrap:anywhere]">
                            {url}
                        </a>
                        {trailing}
                    </span>
                );
            })}
        </>
    );
}

/** Düzenleyicide açılabilen fotoğraflar (GIF hareketli olduğu için hariç) */
function isEditableImage(file: File): boolean {
    return /^image\/(png|jpe?g|webp)$/i.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name);
}

/** Gönderilecek fotoğrafın küçük önizlemesi; tıklayınca düzenleyici açılır */
function ImageThumb({ file, onClick }: { file: File; onClick: () => void }) {
    const [url, setUrl] = useState<string | null>(null);
    useEffect(() => {
        const next = URL.createObjectURL(file);
        // Önizleme adresi dosyaya bağlı; dosya değişince eskisi serbest bırakılır
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setUrl(next);
        return () => URL.revokeObjectURL(next);
    }, [file]);
    return (
        <button type="button" onClick={onClick} className="shrink-0 overflow-hidden rounded" aria-label="Fotoğrafı düzenle">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {url && <img src={url} alt="" className="size-8 object-cover" />}
        </button>
    );
}

/** Yanıt alıntısındaki kısa metin */
function replyPreviewOf(message: ChatMessage): string {
    if (message.deletedAt) return "Bu mesaj silindi";
    const text = message.body?.replace(/\s+/g, " ").trim();
    if (text) return text.length > 100 ? `${text.slice(0, 97)}…` : text;
    const first = message.attachments[0];
    if (!first) return "";
    if (first.isVoice) return `Sesli mesaj${first.durationSec ? ` (${formatDuration(first.durationSec)})` : ""}`;
    if (first.isImage) return "Fotoğraf";
    if (first.isVideo) return "Video";
    return first.fileName;
}

export function MessageThread({
    conversation,
    currentUserId,
    onBack,
    onShowInfo,
    onActivity,
    onConversationChanged,
    focusMessageId,
    onFocused,
    onCleared,
}: {
    /** Açılınca gidilecek mesaj (aramadan ya da yıldızlılardan gelindi) */
    focusMessageId: number | null;
    onFocused: () => void;
    /** Sohbet bu kişinin ekranından silindi */
    onCleared: () => void;
    /** Sessize alma / sabitleme sonrası güncel sohbet */
    onConversationChanged: (conversation: ChatConversationDetail) => void;
    conversation: ChatConversationDetail;
    currentUserId: number;
    /** Telefonda listeye dönüş */
    onBack: () => void;
    onShowInfo: () => void;
    /** Mesaj gönderildi ya da okundu: liste yenilensin */
    onActivity: () => void;
}) {
    const conversationId = conversation.id;
    const [messages, setMessages] = useState<ChatMessage[] | null>(null);
    const [hasMore, setHasMore] = useState(false);
    const [loadingOlder, setLoadingOlder] = useState(false);
    const [readState, setReadState] = useState<Map<number, number>>(new Map());
    const [error, setError] = useState<string | null>(null);

    /** Yarım kalan mesaj varsa yazı alanı onunla açılır */
    const [text, setText] = useState(() => readChatDraft(currentUserId, conversationId));
    const [caret, setCaret] = useState(0);
    const [mentionIndex, setMentionIndex] = useState(0);
    /** Esc ile kapatılan önerinin yeri: aynı "@" için yeniden açılmaz */
    const [mentionClosedAt, setMentionClosedAt] = useState<number | null>(null);
    const [pinned, setPinned] = useState<ChatPinnedMessage[]>([]);
    const [confirmClear, setConfirmClear] = useState(false);
    const [files, setFiles] = useState<File[]>([]);
    const [sending, setSending] = useState(false);
    const [editing, setEditing] = useState<ChatMessage | null>(null);
    const [toDelete, setToDelete] = useState<ChatMessage | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [viewer, setViewer] = useState<{ images: ChatAttachment[]; index: number } | null>(null);
    const [showJump, setShowJump] = useState(false);
    const [dragOver, setDragOver] = useState(false);
    /** Yanıtlanan mesaj (yazı alanının üstünde alıntı olarak görünür) */
    const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
    const [attachOpen, setAttachOpen] = useState(false);
    const [emojiOpen, setEmojiOpen] = useState(false);
    /** Alıntıya tıklayınca asıl mesaj kısa süre vurgulanır */
    const [highlightId, setHighlightId] = useState<number | null>(null);
    const voice = useVoiceRecorder();
    /** Telefonda (fare yok) mesaja dokununca işlem düğmeleri (yanıtla, düzenle, sil) görünür */
    const [actionsFor, setActionsFor] = useState<number | null>(null);
    /** Düzenlenen fotoğrafın sıradaki yeri (kalem, yazı, kırpma…) */
    const [editingImage, setEditingImage] = useState<number | null>(null);
    const [typing, setTyping] = useState<string[]>([]);
    const [forwarding, setForwarding] = useState<ChatMessage | null>(null);
    const [infoFor, setInfoFor] = useState<ChatMessage | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [searchOpen, setSearchOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [searchResults, setSearchResults] = useState<ChatMessage[] | null>(null);
    const [headerMenu, setHeaderMenu] = useState(false);
    const typingSentRef = useRef(0);
    /** Düzenleme süresi (24 saat) kontrolü için şimdiki zaman; dakikada bir güncellenir */
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 60_000);
        return () => window.clearInterval(timer);
    }, []);

    const scrollRef = useRef<HTMLDivElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const mediaInputRef = useRef<HTMLInputElement>(null);
    const documentInputRef = useRef<HTMLInputElement>(null);
    const cameraInputRef = useRef<HTMLInputElement>(null);
    const attachAnchorRef = useRef<HTMLDivElement>(null);
    const emojiAnchorRef = useRef<HTMLDivElement>(null);
    const sinceRef = useRef<string | null>(null);
    const lastIdRef = useRef(0);
    const lastReadSentRef = useRef(0);
    const stickRef = useRef(true);
    /** Eski sayfa yüklenince kaydırma konumu korunur */
    const prependRef = useRef<{ height: number; top: number } | null>(null);

    const members = conversation.members;
    const isGroup = conversation.type === "GROUP";

    /** Mesajı gönderen (profil fotoğrafı için); gruptan ayrılmışsa adından */
    const senderPerson = (senderId: number | null, senderName: string | null) => {
        const member = members.find((item) => item.id === senderId);
        if (member) return { id: member.id, firstName: member.firstName, lastName: member.lastName };
        const parts = (senderName ?? "").trim().split(/\s+/);
        return { id: senderId ?? 0, firstName: parts.slice(0, -1).join(" ") || parts[0] || "?", lastName: parts.length > 1 ? parts[parts.length - 1] : "" };
    };

    /* ---------- Yükleme ve yenileme ---------- */

    const applyResponse = useCallback((response: ChatMessagesResponse) => {
        setReadState(new Map(response.readState.map((item) => [item.userId, item.lastReadMessageId])));
        sinceRef.current = response.serverTime;
        setTyping(response.typing);
        setPinned(response.pinned);
    }, []);

    // Sohbet değişince bileşen yeniden kurulur (key = sohbet id), durum sıfırdan başlar
    useEffect(() => {
        let cancelled = false;
        fetchMessages(conversationId)
            .then((response) => {
                if (cancelled) return;
                setMessages(response.messages);
                setHasMore(response.hasMore);
                lastIdRef.current = response.messages.at(-1)?.id ?? 0;
                applyResponse(response);
            })
            .catch((err) => {
                if (!cancelled) setError(errorText(err));
            });

        textareaRef.current?.focus();
        return () => {
            cancelled = true;
        };
    }, [conversationId, applyResponse]);

    const poll = useCallback(async () => {
        if (!sinceRef.current || document.visibilityState !== "visible") return;
        try {
            const response = await fetchMessageChanges(conversationId, lastIdRef.current, sinceRef.current);
            applyResponse(response);
            if (response.messages.length > 0) {
                setMessages((current) => {
                    const merged = mergeMessages(current ?? [], response.messages);
                    lastIdRef.current = merged.at(-1)?.id ?? lastIdRef.current;
                    return merged;
                });
            }
        } catch {
            // Bir sonraki yenilemede tekrar denenir
        }
    }, [conversationId, applyResponse]);

    useEffect(() => {
        const timer = window.setInterval(poll, THREAD_POLL_MS);
        const onVisible = () => {
            if (document.visibilityState === "visible") poll();
        };
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [poll]);

    /* ---------- Okundu ---------- */

    useEffect(() => {
        if (!messages || messages.length === 0) return;
        const lastId = messages.at(-1)!.id;
        if (lastId <= lastReadSentRef.current || document.visibilityState !== "visible") return;
        lastReadSentRef.current = lastId;
        markConversationRead(conversationId, lastId)
            .then(() => {
                announceChatChanged();
                onActivity();
            })
            .catch(() => {
                lastReadSentRef.current = 0;
            });
    }, [messages, conversationId, onActivity]);

    /* ---------- Kaydırma ---------- */

    useLayoutEffect(() => {
        const box = scrollRef.current;
        if (!box || !messages) return;
        if (prependRef.current) {
            // Eski mesajlar üste eklendi: ekranda görünen mesaj yerinden oynamasın
            const { height, top } = prependRef.current;
            box.scrollTop = box.scrollHeight - height + top;
            prependRef.current = null;
            return;
        }
        if (stickRef.current) {
            box.scrollTop = box.scrollHeight;
            setShowJump(false);
        } else {
            setShowJump(true);
        }
    }, [messages]);

    function onScroll() {
        const box = scrollRef.current;
        if (!box) return;
        const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < STICK_THRESHOLD_PX;
        stickRef.current = nearBottom;
        if (nearBottom) setShowJump(false);
    }

    /** Görsel geç yüklenince sayfa uzar: en alttaysa yine en alta inilir */
    const onMediaLoad = useCallback(() => {
        const box = scrollRef.current;
        if (box && stickRef.current) box.scrollTop = box.scrollHeight;
    }, []);

    function jumpToBottom() {
        const box = scrollRef.current;
        if (!box) return;
        stickRef.current = true;
        box.scrollTo({ top: box.scrollHeight, behavior: "smooth" });
        setShowJump(false);
    }

    async function loadOlder() {
        const first = messages?.[0];
        const box = scrollRef.current;
        if (!first || !box || loadingOlder) return;
        setLoadingOlder(true);
        try {
            const response = await fetchMessages(conversationId, first.id);
            prependRef.current = { height: box.scrollHeight, top: box.scrollTop };
            setMessages((current) => mergeMessages(current ?? [], response.messages));
            setHasMore(response.hasMore);
        } catch (err) {
            setError(errorText(err));
        } finally {
            setLoadingOlder(false);
        }
    }

    /* ---------- Yarım kalan mesaj ---------- */

    // Düzenlenen mesajın metni taslak sayılmaz
    useEffect(() => {
        if (!editing) saveChatDraft(currentUserId, conversationId, text);
    }, [text, editing, currentUserId, conversationId]);

    /** Düzenleme bitince ya da vazgeçilince, önceden yazılan taslak geri gelir */
    function stopEditing() {
        setEditing(null);
        setText(readChatDraft(currentUserId, conversationId));
    }

    /* ---------- Gönderme ---------- */

    function addFiles(list: FileList | File[]) {
        const incoming = Array.from(list);
        const tooBig = incoming.find(
            (file) => file.size > (isVideoFile(file) ? CHAT_MAX_VIDEO_SIZE : CHAT_MAX_FILE_SIZE),
        );
        if (tooBig) {
            setError(
                isVideoFile(tooBig)
                    ? `"${tooBig.name}" 50 MB'tan büyük olduğu için eklenemedi.`
                    : `"${tooBig.name}" 20 MB'tan büyük olduğu için eklenemedi.`,
            );
            return;
        }
        setFiles((current) => {
            const next = [...current, ...incoming];
            if (next.length > CHAT_MAX_FILES) {
                setError(`Bir mesajda en fazla ${CHAT_MAX_FILES} dosya gönderilebilir.`);
                return next.slice(0, CHAT_MAX_FILES);
            }
            setError(null);
            return next;
        });
        // WhatsApp'taki gibi: tek fotoğraf seçilince (galeri ya da kamera)
        // düzenleyici kendiliğinden açılır; değişiklik yapmadan kapatılabilir
        if (incoming.length === 1 && isEditableImage(incoming[0]) && files.length < CHAT_MAX_FILES) {
            setEditingImage(files.length);
        }
    }

    async function submit() {
        const body = text.trim();
        if (sending) return;

        if (editing) {
            if (!body) return;
            setSending(true);
            try {
                const updated = await editMessage(editing.id, body);
                setMessages((current) => mergeMessages(current ?? [], [updated]));
                stopEditing();
            } catch (err) {
                setError(errorText(err));
            } finally {
                setSending(false);
            }
            return;
        }

        if (!body && files.length === 0) return;
        setSending(true);
        setError(null);
        try {
            const message = await sendMessage(conversationId, body, files, { replyToId: replyTo?.id ?? null });
            stickRef.current = true;
            setMessages((current) => {
                const merged = mergeMessages(current ?? [], [message]);
                lastIdRef.current = Math.max(lastIdRef.current, message.id);
                return merged;
            });
            lastReadSentRef.current = Math.max(lastReadSentRef.current, message.id);
            setText("");
            // Bu sırada başka sohbete geçildiyse ekran kapanmıştır; taslak yine de silinir
            saveChatDraft(currentUserId, conversationId, "");
            setFiles([]);
            setReplyTo(null);
            typingSentRef.current = 0;
            onActivity();
            textareaRef.current?.focus();
        } catch (err) {
            setError(errorText(err));
        } finally {
            setSending(false);
        }
    }

    /** Benden sil: mesaj yalnızca bu ekrandan kalkar */
    async function confirmHide() {
        if (!toDelete) return;
        const id = toDelete.id;
        setDeleting(true);
        try {
            await hideMessage(id);
            setMessages((current) => (current ?? []).filter((message) => message.id !== id));
            if (editing?.id === id) stopEditing();
            if (replyTo?.id === id) setReplyTo(null);
            onActivity();
        } catch (err) {
            setError(errorText(err));
        } finally {
            setDeleting(false);
            setToDelete(null);
        }
    }

    /** Herkesten sil: mesaj herkes için "Bu mesaj silindi" olur */
    async function confirmDelete() {
        if (!toDelete) return;
        setDeleting(true);
        try {
            const updated = await deleteMessage(toDelete.id);
            setMessages((current) => mergeMessages(current ?? [], [updated]));
            if (editing?.id === toDelete.id) stopEditing();
            onActivity();
        } catch (err) {
            setError(errorText(err));
        } finally {
            setDeleting(false);
            setToDelete(null);
        }
    }

    async function react(message: ChatMessage, emoji: string | null) {
        try {
            const updated = await reactToMessage(message.id, emoji);
            setMessages((current) => mergeMessages(current ?? [], [updated]));
        } catch (err) {
            setError(errorText(err));
        }
    }

    async function toggleStar(message: ChatMessage) {
        try {
            const updated = await starMessage(message.id, !message.starred);
            setMessages((current) => mergeMessages(current ?? [], [updated]));
            flash(updated.starred ? "Mesaj yıldızlandı." : "Yıldız kaldırıldı.");
        } catch (err) {
            setError(errorText(err));
        }
    }

    async function togglePin(messageId: number, value: boolean) {
        try {
            setPinned(await pinMessage(messageId, value));
            flash(value ? "Mesaj grubun üstüne sabitlendi." : "Sabitleme kaldırıldı.");
            void poll();
        } catch (err) {
            setError(errorText(err));
        }
    }

    /** Ekranda görülen son mesaja kadar silinir; o sırada gelen yeni mesaj kalır */
    async function confirmClearConversation() {
        setConfirmClear(false);
        const lastId = messages?.at(-1)?.id;
        if (!lastId) return;
        try {
            await clearConversation(conversationId, lastId);
            announceChatChanged();
            onCleared();
        } catch (err) {
            setError(errorText(err));
        }
    }

    function startReply(message: ChatMessage) {
        if (editing) stopEditing();
        setReplyTo(message);
        window.setTimeout(() => textareaRef.current?.focus(), 0);
    }

    /** Alıntıya tıklanınca asıl mesaja gidilir (ekranda yüklüyse) */
    function jumpTo(messageId: number) {
        const element = document.getElementById(`chat-msg-${messageId}`);
        if (!element) return;
        element.scrollIntoView({ behavior: "smooth", block: "center" });
        setHighlightId(messageId);
        window.setTimeout(() => setHighlightId((current) => (current === messageId ? null : current)), 1600);
    }

    async function copyMessage(message: ChatMessage) {
        try {
            await navigator.clipboard.writeText(message.body ?? "");
            flash("Mesaj kopyalandı.");
        } catch {
            setError("Kopyalanamadı.");
        }
    }

    function flash(text: string) {
        setNotice(text);
        window.setTimeout(() => setNotice((current) => (current === text ? null : current)), 2500);
    }

    /** Arama sonucuna git: mesaj ekranda yoksa eski sayfalar yüklenir */
    async function goToMessage(messageId: number) {
        setSearchOpen(false);
        let list = messages ?? [];
        let more = hasMore;
        let guard = 0;
        try {
            while (!list.some((item) => item.id === messageId) && more && list.length > 0 && guard < 40) {
                const response = await fetchMessages(conversationId, list[0]!.id);
                list = mergeMessages(list, response.messages);
                more = response.hasMore;
                guard += 1;
            }
        } catch (err) {
            setError(errorText(err));
            return;
        }
        if (!list.some((item) => item.id === messageId)) {
            flash("Mesaj bulunamadı.");
            return;
        }
        prependRef.current = null;
        stickRef.current = false;
        setMessages(list);
        setHasMore(more);
        window.setTimeout(() => jumpTo(messageId), 50);
    }

    // Aramadan ya da yıldızlılardan gelindiyse mesajlar yüklenince o mesaja gidilir
    const loaded = messages !== null;
    useEffect(() => {
        if (!loaded || focusMessageId === null) return;
        onFocused();
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void goToMessage(focusMessageId);
        // Yalnız yeni bir hedef gelince çalışır
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loaded, focusMessageId]);

    useEffect(() => {
        if (!searchOpen) return;
        const query = searchQuery.trim();
        if (query.length < 2) return;
        const timer = window.setTimeout(() => {
            searchConversation(conversationId, query)
                .then(setSearchResults)
                .catch(() => setSearchResults([]));
        }, 300);
        return () => window.clearTimeout(timer);
    }, [searchOpen, searchQuery, conversationId]);

    async function toggleSetting(input: { muted?: boolean; pinned?: boolean }) {
        setHeaderMenu(false);
        try {
            onConversationChanged(await updateConversationSettings(conversationId, input));
            onActivity();
        } catch (err) {
            setError(errorText(err));
        }
    }

    /* ---------- Kişi etiketleme ---------- */

    const mentionTarget = isGroup
        ? findMentionTarget(text, caret, members.filter((member) => member.id !== currentUserId && member.isActive))
        : null;
    const mentionMenu = mentionTarget && mentionTarget.start !== mentionClosedAt ? mentionTarget : null;
    const mentionActive = mentionMenu ? Math.min(mentionIndex, mentionMenu.options.length - 1) : 0;

    function pickMention(member: ChatMember) {
        if (!mentionMenu) return;
        const inserted = `@${member.fullName} `;
        const next = `${text.slice(0, mentionMenu.start)}${inserted}${text.slice(caret)}`;
        if (next.length > CHAT_MESSAGE_MAX_LENGTH) return;
        const position = mentionMenu.start + inserted.length;
        setText(next);
        setCaret(position);
        setMentionIndex(0);
        window.setTimeout(() => {
            textareaRef.current?.focus();
            textareaRef.current?.setSelectionRange(position, position);
        }, 0);
    }

    function insertEmoji(emoji: string) {
        const area = textareaRef.current;
        const start = area?.selectionStart ?? text.length;
        const end = area?.selectionEnd ?? text.length;
        const next = `${text.slice(0, start)}${emoji}${text.slice(end)}`;
        if (next.length > CHAT_MESSAGE_MAX_LENGTH) return;
        setText(next);
        window.setTimeout(() => {
            area?.focus();
            area?.setSelectionRange(start + emoji.length, start + emoji.length);
        }, 0);
    }

    function pickAttach(kind: AttachKind) {
        const input =
            kind === "media" ? mediaInputRef.current : kind === "document" ? documentInputRef.current : cameraInputRef.current;
        input?.click();
    }

    async function startVoice() {
        setError(null);
        const problem = await voice.start();
        if (problem) setError(problem);
    }

    async function sendVoice() {
        const result = await voice.stop();
        if (!result) return;
        setSending(true);
        try {
            const message = await sendMessage(conversationId, "", [result.file], {
                replyToId: replyTo?.id ?? null,
                voiceDurationSec: result.durationSec,
            });
            stickRef.current = true;
            setMessages((current) => {
                const merged = mergeMessages(current ?? [], [message]);
                lastIdRef.current = Math.max(lastIdRef.current, message.id);
                return merged;
            });
            lastReadSentRef.current = Math.max(lastReadSentRef.current, message.id);
            setReplyTo(null);
            onActivity();
        } catch (err) {
            setError(errorText(err));
        } finally {
            setSending(false);
        }
    }

    function startEdit(message: ChatMessage) {
        setReplyTo(null);
        setEditing(message);
        setFiles([]);
        setText(message.body ?? "");
        window.setTimeout(() => textareaRef.current?.focus(), 0);
    }

    // Yazı alanı içeriğe göre büyür (en fazla ~6 satır)
    useLayoutEffect(() => {
        const area = textareaRef.current;
        if (!area) return;
        area.style.height = "auto";
        area.style.height = `${Math.min(area.scrollHeight, 160)}px`;
    }, [text]);

    /* ---------- Okundu işareti ---------- */

    const othersOf = useMemo(() => members.filter((member) => member.id !== currentUserId), [members, currentUserId]);

    function readStatus(message: ChatMessage): "read" | "sent" {
        if (othersOf.length === 0) return "sent";
        const allRead = othersOf.every((member) => (readState.get(member.id) ?? 0) >= message.id);
        return allRead ? "read" : "sent";
    }

    /** Kendi son mesajı: altında "Görüldü" / "Okundu: 2/3 kişi" yazar (WhatsApp'taki gibi) */
    const lastOwnId = useMemo(() => {
        const own = (messages ?? []).filter(
            (message) => message.senderId === currentUserId && message.kind === "TEXT" && !message.deletedAt,
        );
        return own.at(-1)?.id ?? null;
    }, [messages, currentUserId]);

    function seenText(message: ChatMessage): { text: string; title?: string } | null {
        if (othersOf.length === 0) return null;
        const readers = othersOf.filter((member) => (readState.get(member.id) ?? 0) >= message.id);
        if (!isGroup) return { text: readers.length > 0 ? "Görüldü" : "İletildi" };
        if (readers.length === othersOf.length) return { text: "Herkes gördü" };
        return {
            text: `Gören: ${readers.length}/${othersOf.length} kişi`,
            title: readers.length > 0 ? readers.map((member) => member.fullName).join(", ") : undefined,
        };
    }

    /* ---------- Görünüm ---------- */

    const subtitle =
        typing.length > 0
            ? typing.length === 1
                ? isGroup
                    ? `${typing[0]!.split(" ")[0]} yazıyor…`
                    : "yazıyor…"
                : `${typing.length} kişi yazıyor…`
            : isGroup
              ? members.map((member) => (member.id === currentUserId ? "Siz" : member.firstName)).join(", ")
              : conversation.otherUser && !conversation.otherUser.isActive
                ? "Pasif kullanıcı"
                : (conversation.otherUser?.subtitle ?? "");

    const header = searchOpen ? (
        <header className="relative flex items-center gap-2 border-b border-border px-3 py-2.5 sm:px-4">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
                autoFocus
                value={searchQuery}
                onChange={(event) => {
                    setSearchQuery(event.target.value);
                    setSearchResults(null);
                }}
                onKeyDown={(event) => {
                    if (event.key === "Escape") setSearchOpen(false);
                }}
                placeholder="Bu sohbette ara"
                className="h-9 flex-1 bg-transparent text-sm outline-none"
            />
            <Button variant="ghost" size="icon-sm" onClick={() => setSearchOpen(false)} aria-label="Aramayı kapat">
                <X />
            </Button>
            {searchQuery.trim().length >= 2 && (
                <div className="absolute inset-x-0 top-full z-20 max-h-80 overflow-y-auto border-b border-border bg-popover shadow-lg">
                    {searchResults === null ? (
                        <p className="flex items-center gap-2 px-4 py-3 text-xs text-muted-foreground">
                            <Loader2 className="size-3.5 animate-spin" /> Aranıyor
                        </p>
                    ) : searchResults.length === 0 ? (
                        <p className="px-4 py-3 text-sm text-muted-foreground">Sonuç bulunamadı.</p>
                    ) : (
                        <ul>
                            {searchResults.map((result) => (
                                <li key={result.id}>
                                    <button
                                        type="button"
                                        onClick={() => void goToMessage(result.id)}
                                        className="flex w-full flex-col gap-0.5 px-4 py-2 text-left hover:bg-muted"
                                    >
                                        <span className="flex justify-between gap-2 text-xs text-muted-foreground">
                                            <span>{result.senderId === currentUserId ? "Siz" : result.senderName}</span>
                                            <span>{formatDayLabel(result.createdAt)} {formatTime(result.createdAt)}</span>
                                        </span>
                                        <span className="line-clamp-2 text-sm">{result.body}</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </header>
    ) : (
        <header className="flex items-center gap-2 border-b border-border px-3 py-2.5 sm:gap-3 sm:px-4">
            <Button variant="ghost" size="icon-sm" className="md:hidden" onClick={onBack} aria-label="Sohbetlere dön">
                <ArrowLeft />
            </Button>
            <button
                type="button"
                onClick={onShowInfo}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left"
            >
                <ConversationAvatar conversation={conversation} />
                <span className="min-w-0">
                    <span className="flex items-center gap-1.5 truncate text-sm font-semibold">
                        <span className="truncate">{conversation.name}</span>
                        {conversation.muted && <BellOff className="size-3.5 shrink-0 text-muted-foreground" aria-label="Sessizde" />}
                    </span>
                    <span className={cn("block truncate text-xs", typing.length > 0 ? "font-medium text-primary" : "text-muted-foreground")}>
                        {subtitle}
                    </span>
                </span>
            </button>
            <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => {
                    setSearchQuery("");
                    setSearchResults(null);
                    setSearchOpen(true);
                }}
                aria-label="Sohbette ara"
                title="Sohbette ara"
            >
                <Search />
            </Button>
            <div className="relative">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setHeaderMenu((open) => !open)}
                    aria-label="Sohbet seçenekleri"
                    aria-expanded={headerMenu}
                >
                    <MoreVertical />
                </Button>
                {headerMenu && (
                    <>
                        <div aria-hidden className="fixed inset-0 z-10" onClick={() => setHeaderMenu(false)} />
                        <div role="menu" className="absolute top-full right-0 z-20 mt-1 w-56 overflow-hidden rounded-xl border border-border bg-popover p-1 shadow-lg">
                            <MenuItem
                                icon={<Info />}
                                label={isGroup ? "Grup bilgisi" : "Sohbet bilgisi"}
                                onClick={() => {
                                    setHeaderMenu(false);
                                    onShowInfo();
                                }}
                            />
                            <MenuItem
                                icon={<Paperclip />}
                                label="Medya ve belgeler"
                                onClick={() => {
                                    setHeaderMenu(false);
                                    onShowInfo();
                                }}
                            />
                            <MenuItem
                                icon={<Pin />}
                                label={conversation.pinned ? "Sabitlemeyi kaldır" : "Sohbeti sabitle"}
                                onClick={() => void toggleSetting({ pinned: !conversation.pinned })}
                            />
                            <MenuItem
                                icon={<BellOff />}
                                label={conversation.muted ? "Sesi aç" : "Sessize al"}
                                onClick={() => void toggleSetting({ muted: !conversation.muted })}
                            />
                            {messages && messages.length > 0 && (
                                <MenuItem
                                    icon={<Trash2 />}
                                    label="Sohbeti sil"
                                    danger
                                    onClick={() => {
                                        setHeaderMenu(false);
                                        setConfirmClear(true);
                                    }}
                                />
                            )}
                        </div>
                    </>
                )}
            </div>
        </header>
    );

    return (
        <section
            className="relative flex min-w-0 flex-1 flex-col"
            onDragOver={(event) => {
                if (editing || !event.dataTransfer.types.includes("Files")) return;
                event.preventDefault();
                setDragOver(true);
            }}
            onDragLeave={(event) => {
                if (event.currentTarget === event.target) setDragOver(false);
            }}
            onDrop={(event) => {
                if (editing) return;
                event.preventDefault();
                setDragOver(false);
                if (event.dataTransfer.files.length > 0) addFiles(event.dataTransfer.files);
            }}
        >
            {header}
            <PinnedBar
                pinned={pinned}
                canUnpin={conversation.isAdmin}
                onOpen={(id) => void goToMessage(id)}
                onUnpin={(id) => void togglePin(id, false)}
            />

            <div
                ref={scrollRef}
                onScroll={onScroll}
                className="flex-1 overflow-y-auto bg-muted/30 px-3 py-4 sm:px-6"
            >
                {messages === null && !error && (
                    <div className="flex h-full items-center justify-center text-muted-foreground">
                        <Loader2 className="size-5 animate-spin" />
                    </div>
                )}

                {messages && hasMore && (
                    <div className="mb-3 flex justify-center">
                        <Button variant="outline" size="sm" onClick={loadOlder} disabled={loadingOlder}>
                            {loadingOlder && <Loader2 className="animate-spin" />}
                            Daha eski mesajlar
                        </Button>
                    </div>
                )}

                {messages && messages.length === 0 && (
                    <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
                        <ConversationAvatar conversation={conversation} className="size-14 text-lg" />
                        <p className="font-medium text-foreground">{conversation.name}</p>
                        <p>Henüz mesaj yok. İlk mesajı siz yazın.</p>
                    </div>
                )}

                {messages && (
                    <ol className="flex flex-col gap-1">
                        {messages.map((message, index) => {
                            const previous = messages[index - 1];
                            const newDay = !previous || dayKey(previous.createdAt) !== dayKey(message.createdAt);
                            const mine = message.senderId === currentUserId;
                            const startsGroup =
                                newDay ||
                                !previous ||
                                previous.kind === "SYSTEM" ||
                                previous.senderId !== message.senderId;

                            return (
                                <li
                                    key={message.id}
                                    id={`chat-msg-${message.id}`}
                                    className={cn(
                                        "flex flex-col rounded-xl transition-colors duration-700",
                                        highlightId === message.id && "bg-primary/10",
                                    )}
                                >
                                    {newDay && (
                                        <div className="my-3 flex justify-center">
                                            <span className="rounded-full bg-card px-3 py-1 text-xs font-medium text-muted-foreground shadow-sm ring-1 ring-border">
                                                {formatDayLabel(message.createdAt)}
                                            </span>
                                        </div>
                                    )}

                                    {message.kind === "SYSTEM" ? (
                                        <div className="my-1 flex justify-center">
                                            <span className="max-w-[90%] rounded-lg bg-card/80 px-3 py-1 text-center text-xs text-muted-foreground ring-1 ring-border">
                                                {message.body}
                                            </span>
                                        </div>
                                    ) : (
                                        <MessageBubble
                                            message={message}
                                            mine={mine}
                                            showSender={isGroup && !mine && startsGroup}
                                            sender={
                                                // WhatsApp'taki gibi: grupta gelen mesajın yanında gönderenin
                                                // profili; ardışık mesajlarda yalnız ilkinde (diğerlerinde boşluk)
                                                isGroup && !mine
                                                    ? {
                                                          show: startsGroup,
                                                          person: senderPerson(message.senderId, message.senderName),
                                                      }
                                                    : null
                                            }
                                            spaced={startsGroup}
                                            status={mine ? readStatus(message) : null}
                                            now={now}
                                            onMediaLoad={onMediaLoad}
                                            onEdit={() => startEdit(message)}
                                            onReply={() => {
                                                setActionsFor(null);
                                                startReply(message);
                                            }}
                                            onCopy={() => {
                                                setActionsFor(null);
                                                void copyMessage(message);
                                            }}
                                            onForward={() => {
                                                setActionsFor(null);
                                                setForwarding(message);
                                            }}
                                            onInfo={
                                                mine && message.kind === "TEXT"
                                                    ? () => {
                                                          setActionsFor(null);
                                                          setInfoFor(message);
                                                      }
                                                    : undefined
                                            }
                                            onStar={() => {
                                                setActionsFor(null);
                                                void toggleStar(message);
                                            }}
                                            pinned={pinned.some((item) => item.id === message.id)}
                                            onPin={
                                                isGroup && conversation.isAdmin
                                                    ? (value) => {
                                                          setActionsFor(null);
                                                          void togglePin(message.id, value);
                                                      }
                                                    : undefined
                                            }
                                            currentUserId={currentUserId}
                                            onReact={(emoji) => {
                                                setActionsFor(null);
                                                void react(message, emoji);
                                            }}
                                            actionsVisible={actionsFor === message.id}
                                            onToggleActions={() =>
                                                setActionsFor((current) => (current === message.id ? null : message.id))
                                            }
                                            onJumpTo={jumpTo}
                                            onDelete={() => setToDelete(message)}
                                            onOpenImage={(images, imageIndex) => setViewer({ images, index: imageIndex })}
                                        />
                                    )}

                                    {message.id === lastOwnId && (() => {
                                        const seen = seenText(message);
                                        return seen ? (
                                            <span
                                                title={seen.title}
                                                className="mt-0.5 self-end pr-1 text-[11px] font-medium text-muted-foreground"
                                            >
                                                {seen.text}
                                            </span>
                                        ) : null;
                                    })()}
                                </li>
                            );
                        })}
                    </ol>
                )}
            </div>

            {showJump && (
                <Button
                    size="sm"
                    variant="secondary"
                    onClick={jumpToBottom}
                    className="absolute right-6 bottom-24 rounded-full shadow-md"
                >
                    <ArrowDown /> Yeni mesajlar
                </Button>
            )}

            {dragOver && (
                <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-r-2xl border-2 border-dashed border-primary bg-primary/5 text-sm font-medium text-primary">
                    Dosyaları göndermek için bırakın
                </div>
            )}

            {/* ---------- Yazma alanı ---------- */}
            <footer className="border-t border-border bg-card px-3 py-2.5 sm:px-4">
                {error && (
                    <p className="mb-2 flex items-start justify-between gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
                        {error}
                        <button type="button" onClick={() => setError(null)} aria-label="Kapat">
                            <X className="size-4" />
                        </button>
                    </p>
                )}

                {editing && (
                    <div className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-primary/10 px-3 py-1.5 text-xs text-primary">
                        <span className="flex items-center gap-1.5 font-medium">
                            <Pencil className="size-3.5" /> Mesajı düzenliyorsunuz
                        </span>
                        <button
                            type="button"
                            onClick={stopEditing}
                            className="font-medium hover:underline"
                        >
                            Vazgeç
                        </button>
                    </div>
                )}

                {replyTo && !editing && (
                    <div className="mb-2 flex items-start justify-between gap-2 rounded-lg border-l-4 border-primary bg-muted px-3 py-1.5">
                        <div className="min-w-0 text-xs">
                            <p className="flex items-center gap-1 font-semibold text-primary">
                                <Reply className="size-3.5" />
                                {replyTo.senderId === currentUserId ? "Kendinize yanıt" : `${replyTo.senderName ?? ""} kişisine yanıt`}
                            </p>
                            <p className="truncate text-muted-foreground">{replyPreviewOf(replyTo)}</p>
                        </div>
                        <button
                            type="button"
                            onClick={() => setReplyTo(null)}
                            className="rounded p-0.5 text-muted-foreground hover:bg-background"
                            aria-label="Yanıtı iptal et"
                        >
                            <X className="size-4" />
                        </button>
                    </div>
                )}

                {files.length > 0 && (
                    <ul className="mb-2 flex flex-wrap gap-1.5">
                        {files.map((file, index) => {
                            const Icon = fileIcon(file.name);
                            const editable = isEditableImage(file);
                            return (
                                <li
                                    key={`${file.name}-${index}`}
                                    className="flex max-w-[260px] items-center gap-1.5 rounded-lg border border-border bg-background py-1 pr-1 pl-1.5 text-xs"
                                >
                                    {editable ? (
                                        <ImageThumb file={file} onClick={() => setEditingImage(index)} />
                                    ) : (
                                        <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                                    )}
                                    <span className="truncate">{file.name}</span>
                                    <span className="shrink-0 text-muted-foreground">{formatFileSize(file.size)}</span>
                                    {editable && (
                                        <button
                                            type="button"
                                            onClick={() => setEditingImage(index)}
                                            className="flex shrink-0 items-center gap-1 rounded-md bg-primary/10 px-1.5 py-1 font-medium text-primary hover:bg-primary/20"
                                            aria-label={`${file.name} fotoğrafını düzenle`}
                                            title="Düzenle: çiz, yaz, kırp, bulanıklaştır"
                                        >
                                            <Pencil className="size-3.5" /> Düzenle
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}
                                        className="rounded p-0.5 hover:bg-muted"
                                        aria-label={`${file.name} dosyasını çıkar`}
                                    >
                                        <X className="size-3" />
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}

                {voice.recording ? (
                    <div className="flex items-center gap-2">
                        <Button
                            variant="ghost"
                            size="icon-lg"
                            onClick={voice.cancel}
                            aria-label="Kaydı iptal et"
                            title="İptal"
                            className="text-destructive hover:text-destructive"
                        >
                            <Trash2 />
                        </Button>
                        <div className="flex h-9 flex-1 items-center gap-2 rounded-xl border border-input bg-background px-3 text-sm">
                            <span className="size-2.5 animate-pulse rounded-full bg-red-500" aria-hidden />
                            <span className="font-medium tabular-nums">{formatDuration(voice.seconds)}</span>
                            <span className="truncate text-muted-foreground">Kaydediliyor…</span>
                        </div>
                        <Button size="icon-lg" onClick={sendVoice} aria-label="Sesli mesajı gönder" title="Gönder">
                            <SendHorizontal />
                        </Button>
                    </div>
                ) : (
                    <div className="flex items-end gap-1.5">
                        {!editing && (
                            <>
                                <input
                                    ref={mediaInputRef}
                                    type="file"
                                    multiple
                                    accept={CHAT_ACCEPT_MEDIA}
                                    className="hidden"
                                    onChange={(event) => {
                                        if (event.target.files) addFiles(event.target.files);
                                        event.target.value = "";
                                    }}
                                />
                                <input
                                    ref={documentInputRef}
                                    type="file"
                                    multiple
                                    accept={CHAT_ACCEPT_DOCUMENT}
                                    className="hidden"
                                    onChange={(event) => {
                                        if (event.target.files) addFiles(event.target.files);
                                        event.target.value = "";
                                    }}
                                />
                                <input
                                    ref={cameraInputRef}
                                    type="file"
                                    accept="image/*"
                                    capture="environment"
                                    className="hidden"
                                    onChange={(event) => {
                                        if (event.target.files && event.target.files.length > 0) {
                                            // Kamerayla çekilen fotoğraf WhatsApp'taki gibi önce düzenleyicide açılır
                                            const index = files.length;
                                            addFiles(event.target.files);
                                            if (index < CHAT_MAX_FILES) setEditingImage(index);
                                        }
                                        event.target.value = "";
                                    }}
                                />
                                <div ref={attachAnchorRef} className="relative">
                                    <Button
                                        variant="ghost"
                                        size="icon-lg"
                                        onClick={() => {
                                            setEmojiOpen(false);
                                            setAttachOpen((open) => !open);
                                        }}
                                        aria-label="Ekle"
                                        aria-expanded={attachOpen}
                                        title="Fotoğraf, video ya da belge ekle"
                                    >
                                        <Paperclip />
                                    </Button>
                                    <AttachMenu
                                        open={attachOpen}
                                        onClose={() => setAttachOpen(false)}
                                        onPick={pickAttach}
                                        anchorRef={attachAnchorRef}
                                    />
                                </div>
                            </>
                        )}
                        <div ref={emojiAnchorRef} className="relative">
                            <Button
                                variant="ghost"
                                size="icon-lg"
                                onClick={() => {
                                    setAttachOpen(false);
                                    setEmojiOpen((open) => !open);
                                }}
                                aria-label="Emoji"
                                aria-expanded={emojiOpen}
                                title="Emoji"
                            >
                                <Smile />
                            </Button>
                            <EmojiPicker
                                open={emojiOpen}
                                onClose={() => setEmojiOpen(false)}
                                onPick={insertEmoji}
                                anchorRef={emojiAnchorRef}
                            />
                        </div>
                        <div className="relative flex min-w-0 flex-1">
                            {mentionMenu && (
                                <MentionMenu options={mentionMenu.options} active={mentionActive} onPick={pickMention} />
                            )}
                            <textarea
                                ref={textareaRef}
                                value={text}
                                rows={1}
                                maxLength={CHAT_MESSAGE_MAX_LENGTH}
                                onChange={(event) => {
                                    setText(event.target.value);
                                    setCaret(event.target.selectionStart);
                                    setMentionIndex(0);
                                    if (!event.target.value.includes("@")) setMentionClosedAt(null);
                                    // "Yazıyor…": en fazla 3 sn'de bir bildirilir
                                    if (!editing && Date.now() - typingSentRef.current > 3_000 && event.target.value.trim()) {
                                        typingSentRef.current = Date.now();
                                        sendTyping(conversationId, true);
                                    }
                                }}
                                onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
                                onKeyDown={(event) => {
                                    if (mentionMenu && !event.nativeEvent.isComposing) {
                                        const count = mentionMenu.options.length;
                                        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                                            event.preventDefault();
                                            setMentionIndex((mentionActive + (event.key === "ArrowDown" ? 1 : count - 1)) % count);
                                            return;
                                        }
                                        if (event.key === "Enter" || event.key === "Tab") {
                                            event.preventDefault();
                                            pickMention(mentionMenu.options[mentionActive]!);
                                            return;
                                        }
                                        if (event.key === "Escape") {
                                            setMentionClosedAt(mentionMenu.start);
                                            return;
                                        }
                                    }
                                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                                        event.preventDefault();
                                        submit();
                                    } else if (event.key === "Escape") {
                                        if (editing) {
                                            stopEditing();
                                        } else if (replyTo) {
                                            setReplyTo(null);
                                        }
                                    }
                                }}
                                onPaste={(event) => {
                                    if (editing) return;
                                    const pasted = Array.from(event.clipboardData.files);
                                    if (pasted.length > 0) {
                                        event.preventDefault();
                                        addFiles(pasted);
                                    }
                                }}
                                placeholder="Mesaj yazın"
                                aria-label="Mesaj"
                                className="max-h-40 min-h-9 flex-1 resize-none rounded-xl border border-input bg-background px-3 py-2 text-sm leading-5 outline-none md:text-[0.8125rem] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40"
                            />
                        </div>
                        {!editing && !text.trim() && files.length === 0 ? (
                            <Button
                                size="icon-lg"
                                onClick={startVoice}
                                disabled={sending}
                                aria-label="Sesli mesaj kaydet"
                                title="Sesli mesaj"
                            >
                                {sending ? <Loader2 className="animate-spin" /> : <Mic />}
                            </Button>
                        ) : (
                            <Button
                                size="icon-lg"
                                onClick={submit}
                                disabled={sending || (editing ? !text.trim() : !text.trim() && files.length === 0)}
                                aria-label={editing ? "Kaydet" : "Gönder"}
                            >
                                {sending ? <Loader2 className="animate-spin" /> : editing ? <Check /> : <SendHorizontal />}
                            </Button>
                        )}
                    </div>
                )}
                <p className="mt-1 hidden text-[11px] text-muted-foreground lg:block">
                    Enter gönderir, Shift + Enter alt satıra geçer. Mikrofonla sesli mesaj gönderebilir, dosyaları sürükleyip bırakabilirsiniz.
                </p>
            </footer>

            {forwarding && (
                <ForwardDialog
                    message={forwarding}
                    currentConversationId={conversationId}
                    onClose={() => setForwarding(null)}
                    onDone={(count) => {
                        setForwarding(null);
                        flash(count > 1 ? `Mesaj ${count} sohbete iletildi.` : "Mesaj iletildi.");
                        onActivity();
                    }}
                />
            )}

            {infoFor && (
                <MessageInfoDialog
                    message={infoFor}
                    members={members}
                    readState={readState}
                    currentUserId={currentUserId}
                    onClose={() => setInfoFor(null)}
                />
            )}

            {notice && (
                <div className="pointer-events-none absolute inset-x-0 bottom-24 z-20 flex justify-center">
                    <span className="rounded-full bg-foreground px-4 py-2 text-sm text-background shadow-lg">{notice}</span>
                </div>
            )}

            {editingImage !== null && files[editingImage] && (
                <ImageEditor
                    file={files[editingImage]}
                    onCancel={() => setEditingImage(null)}
                    onSave={(edited) => {
                        const index = editingImage;
                        setFiles((current) => current.map((item, i) => (i === index ? edited : item)));
                        setEditingImage(null);
                    }}
                />
            )}

            {viewer && <ImageViewer images={viewer.images} startIndex={viewer.index} onClose={() => setViewer(null)} />}

            <ClearConversationDialog
                conversation={confirmClear ? conversation : null}
                onCancel={() => setConfirmClear(false)}
                onConfirm={() => void confirmClearConversation()}
            />

            {toDelete && (
                <ChatModal title="Mesajı sil" onClose={() => !deleting && setToDelete(null)}>
                    <div className="flex flex-col gap-2 px-5 py-4">
                        <p className="text-sm text-muted-foreground">
                            {toDelete.senderId === currentUserId && !toDelete.deletedAt && toDelete.kind === "TEXT"
                                ? "Mesajı yalnızca kendi ekranınızdan ya da sohbetteki herkesten silebilirsiniz."
                                : "Mesaj yalnızca sizin ekranınızdan kalkar, diğer kişiler görmeye devam eder."}
                        </p>
                        {toDelete.senderId === currentUserId && !toDelete.deletedAt && toDelete.kind === "TEXT" && (
                            <Button variant="destructive" className="w-full" disabled={deleting} onClick={confirmDelete}>
                                {deleting && <Loader2 className="animate-spin" />}
                                Herkesten sil
                            </Button>
                        )}
                        <Button variant="outline" className="w-full" disabled={deleting} onClick={confirmHide}>
                            Benden sil
                        </Button>
                        <Button variant="ghost" className="w-full" disabled={deleting} onClick={() => setToDelete(null)}>
                            Vazgeç
                        </Button>
                    </div>
                </ChatModal>
            )}
        </section>
    );
}

/* ------------------------------------------------------------------ */
/* Mesaj balonu                                                         */
/* ------------------------------------------------------------------ */

function MessageBubble({
    message,
    mine,
    showSender,
    sender,
    spaced,
    status,
    now,
    onMediaLoad,
    onEdit,
    onDelete,
    onReply,
    onJumpTo,
    onOpenImage,
    actionsVisible,
    onToggleActions,
    currentUserId,
    onReact,
    onCopy,
    onForward,
    onInfo,
    onStar,
    pinned,
    onPin,
}: {
    onStar: () => void;
    /** Grubun üstünde duruyor */
    pinned: boolean;
    /** Yalnız grup yöneticisinde */
    onPin?: (pinned: boolean) => void;
    onCopy: () => void;
    onForward: () => void;
    /** Kendi mesajında: kim okudu */
    onInfo?: () => void;
    currentUserId: number;
    /** Emoji tepkisi: aynı emoji yeniden seçilirse kaldırılır */
    onReact: (emoji: string) => void;
    actionsVisible: boolean;
    onToggleActions: () => void;
    message: ChatMessage;
    now: number;
    onMediaLoad: () => void;
    onReply: () => void;
    onJumpTo: (messageId: number) => void;
    mine: boolean;
    showSender: boolean;
    /** Grupta gelen mesaj: gönderenin profili (show false ise hizalama için boşluk) */
    sender: { show: boolean; person: { id: number; firstName: string; lastName: string } } | null;
    spaced: boolean;
    status: "read" | "sent" | null;
    onEdit: () => void;
    onDelete: () => void;
    onOpenImage: (images: ChatAttachment[], index: number) => void;
}) {
    const deleted = message.deletedAt !== null;
    const images = message.attachments.filter((file) => file.isImage);
    const videos = message.attachments.filter((file) => file.isVideo);
    const voices = message.attachments.filter((file) => file.isVoice);
    const audios = message.attachments.filter((file) => file.isAudio && !file.isVoice);
    const documents = message.attachments.filter(
        (file) => !file.isImage && !file.isVideo && !file.isAudio,
    );
    const canEdit = mine && !deleted && Boolean(message.body) && now - new Date(message.createdAt).getTime() < 24 * 60 * 60 * 1000;

    const actionBar = (
        <span
            className={cn(
                "flex shrink-0 gap-0.5 self-center opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100",
                actionsVisible && "opacity-100",
            )}
        >
            {!deleted && <ReactButton onReact={onReact} align={mine ? "end" : "start"} />}
            {!deleted && (
                <Button variant="ghost" size="icon-xs" onClick={onReply} aria-label="Mesajı yanıtla" title="Yanıtla">
                    <Reply />
                </Button>
            )}
            <MessageMenu
                align={mine ? "end" : "start"}
                items={[
                    ...(!deleted && message.body ? [{ icon: <Copy />, label: "Kopyala", onClick: onCopy }] : []),
                    ...(!deleted ? [{ icon: <CornerUpRight />, label: "İlet", onClick: onForward }] : []),
                    ...(!deleted
                        ? [
                              {
                                  icon: message.starred ? <StarOff /> : <Star />,
                                  label: message.starred ? "Yıldızı kaldır" : "Yıldızla",
                                  onClick: onStar,
                              },
                          ]
                        : []),
                    ...(onPin && !deleted
                        ? [
                              {
                                  icon: pinned ? <PinOff /> : <Pin />,
                                  label: pinned ? "Sabitlemeyi kaldır" : "Gruba sabitle",
                                  onClick: () => onPin(!pinned),
                              },
                          ]
                        : []),
                    ...(onInfo && !deleted ? [{ icon: <Info />, label: "Mesaj bilgisi", onClick: onInfo }] : []),
                    ...(canEdit ? [{ icon: <Pencil />, label: "Düzenle", onClick: onEdit }] : []),
                    { icon: <Trash2 />, label: "Sil", onClick: onDelete, danger: true },
                ]}
            />
        </span>
    );

    return (
        <div
            className={cn(
                "group flex items-end gap-1",
                mine ? "justify-end" : "justify-start",
                spaced && "mt-2",
                message.reactions.length > 0 && !deleted && "mb-4",
            )}
        >
            {mine && actionBar}

            {sender &&
                (sender.show ? (
                    <PersonAvatar person={sender.person} className="size-8 shrink-0 self-start text-[11px]" />
                ) : (
                    <span aria-hidden className="w-8 shrink-0" />
                ))}

            <div
                onClick={(event) => {
                    if ((event.target as HTMLElement).closest("a, button, input, audio, video")) return;
                    onToggleActions();
                }}
                className={cn(
                    "max-w-[85%] rounded-2xl px-3 py-2 text-sm shadow-sm sm:max-w-[70%]",
                    mine
                        ? "rounded-br-md bg-primary text-primary-foreground"
                        : "rounded-bl-md bg-card text-foreground ring-1 ring-border",
                    deleted && "bg-muted text-muted-foreground italic ring-1 ring-border",
                )}
            >
                {showSender && <p className="mb-0.5 text-xs font-semibold text-primary">{message.senderName}</p>}
                {message.forwarded && !deleted && (
                    <p className={cn("mb-0.5 flex items-center gap-1 text-[11px] italic", mine ? "text-primary-foreground/75" : "text-muted-foreground")}>
                        <CornerUpRight className="size-3" /> İletildi
                    </p>
                )}
                {message.broadcast && !deleted && (
                    <p className={cn("mb-0.5 flex items-center gap-1 text-[11px] italic", mine ? "text-primary-foreground/75" : "text-muted-foreground")}>
                        <Megaphone className="size-3" /> Toplu mesaj
                    </p>
                )}

                {deleted ? (
                    <p className="flex items-center gap-1.5">
                        <Trash2 className="size-3.5" /> Bu mesaj silindi
                    </p>
                ) : (
                    <>
                        {message.replyTo && (
                            <button
                                type="button"
                                onClick={() => onJumpTo(message.replyTo!.id)}
                                className={cn(
                                    "mb-1.5 block w-full rounded-lg border-l-4 px-2.5 py-1 text-left text-xs",
                                    mine
                                        ? "border-white/70 bg-white/15 hover:bg-white/20"
                                        : "border-primary bg-muted hover:bg-muted/70",
                                )}
                            >
                                <span className={cn("block font-semibold", mine ? "text-primary-foreground" : "text-primary")}>
                                    {message.replyTo.senderName ?? "Mesaj"}
                                </span>
                                <span
                                    className={cn(
                                        "line-clamp-2 break-words",
                                        mine ? "text-primary-foreground/85" : "text-muted-foreground",
                                        message.replyTo.deleted && "italic",
                                    )}
                                >
                                    {message.replyTo.preview}
                                </span>
                            </button>
                        )}

                        {voices.map((file) => (
                            <VoicePlayer key={file.id} src={chatFileUrl(file)} durationSec={file.durationSec} mine={mine} />
                        ))}

                        {videos.map((file) => (
                            <video
                                key={file.id}
                                src={chatFileUrl(file)}
                                controls
                                preload="metadata"
                                playsInline
                                onLoadedMetadata={onMediaLoad}
                                className="mb-1 max-h-72 w-full rounded-lg bg-black"
                            />
                        ))}

                        {audios.map((file) => (
                            <div key={file.id} className="mb-1">
                                <p className="mb-1 truncate text-xs font-medium">{file.fileName}</p>
                                <audio src={chatFileUrl(file)} controls preload="metadata" className="h-9 w-64 max-w-full" />
                            </div>
                        ))}

                        {images.length > 0 && (
                            <div className={cn("mb-1 grid gap-1", images.length > 1 ? "grid-cols-2" : "grid-cols-1")}>
                                {images.map((image, index) => (
                                    <button
                                        key={image.id}
                                        type="button"
                                        onClick={() => onOpenImage(images, index)}
                                        className="overflow-hidden rounded-lg bg-black/5"
                                    >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                            src={chatFileUrl(image)}
                                            alt={image.fileName}
                                            loading="lazy"
                                            onLoad={onMediaLoad}
                                            className={cn("w-full object-cover", images.length > 1 ? "h-32" : "max-h-72")}
                                        />
                                    </button>
                                ))}
                            </div>
                        )}

                        {documents.length > 0 && (
                            <ul className="mb-1 flex flex-col gap-1">
                                {documents.map((file) => {
                                    const Icon = fileIcon(file.fileName);
                                    return (
                                        <li key={file.id}>
                                            <a
                                                href={chatFileUrl(file, !file.inline)}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className={cn(
                                                    "flex items-center gap-2 rounded-lg px-2 py-1.5",
                                                    mine ? "bg-white/15 hover:bg-white/25" : "bg-muted hover:bg-muted/70",
                                                )}
                                            >
                                                <Icon className="size-5 shrink-0" />
                                                <span className="min-w-0 flex-1">
                                                    <span className="block truncate text-xs font-medium">{file.fileName}</span>
                                                    <span className={cn("block text-[11px]", mine ? "text-primary-foreground/75" : "text-muted-foreground")}>
                                                        {formatFileSize(file.size)}
                                                    </span>
                                                </span>
                                                <Download className="size-4 shrink-0 opacity-70" />
                                            </a>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}

                        {message.body && (
                            <p className="break-words whitespace-pre-wrap md:text-[0.8125rem]">
                                <MessageText text={message.body} mentions={message.mentions} currentUserId={currentUserId} />
                            </p>
                        )}
                    </>
                )}

                <p
                    className={cn(
                        "mt-0.5 flex items-center justify-end gap-1 text-[10px] leading-none",
                        mine && !deleted ? "text-primary-foreground/75" : "text-muted-foreground",
                    )}
                >
                    {pinned && !deleted && <Pin className="size-3 rotate-45" aria-label="Sabitlendi" />}
                    {message.starred && <Star className="size-3 fill-current" aria-label="Yıldızlı" />}
                    {message.editedAt && !deleted && <span>düzenlendi</span>}
                    <span>{formatTime(message.createdAt)}</span>
                    {status && !deleted && (
                        <span title={status === "read" ? "Okundu" : "Gönderildi"} aria-label={status === "read" ? "Okundu" : "Gönderildi"}>
                            {status === "read" ? (
                                <CheckCheck className="size-3.5 text-sky-300" />
                            ) : (
                                <Check className="size-3.5" />
                            )}
                        </span>
                    )}
                </p>
                {message.reactions.length > 0 && !deleted && (
                    <div className={cn("-mb-4 mt-1 flex flex-wrap gap-1", mine ? "justify-end" : "justify-start")}>
                        {message.reactions.map((reaction) => {
                            const mineReaction = reaction.users.some((user) => user.id === currentUserId);
                            return (
                                <button
                                    key={reaction.emoji}
                                    type="button"
                                    onClick={() => onReact(reaction.emoji)}
                                    title={reaction.users.map((user) => user.name).join(", ")}
                                    className={cn(
                                        "inline-flex items-center gap-1 rounded-full border bg-card px-1.5 py-0.5 text-xs text-foreground shadow-sm",
                                        mineReaction ? "border-primary/60 bg-primary/10" : "border-border",
                                    )}
                                >
                                    <span className="text-sm leading-none">{reaction.emoji}</span>
                                    {reaction.count > 1 && <span className="font-medium">{reaction.count}</span>}
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>
            {!mine && actionBar}
        </div>
    );
}

/** Mesaja emoji bırakma: düğmeye basınca hızlı tepkiler açılır */
function ReactButton({ onReact, align }: { onReact: (emoji: string) => void; align: "start" | "end" }) {
    const [open, setOpen] = useState(false);
    /** "+" ile bütün emojiler (WhatsApp'taki gibi) */
    const [all, setAll] = useState(false);
    const ref = useRef<HTMLSpanElement>(null);

    useEffect(() => {
        if (!open) return;
        function close(event: PointerEvent) {
            if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
        }
        document.addEventListener("pointerdown", close);
        return () => document.removeEventListener("pointerdown", close);
    }, [open]);

    return (
        <span ref={ref} className="relative">
            <Button
                variant="ghost"
                size="icon-xs"
                onClick={(event) => {
                    event.stopPropagation();
                    setAll(false);
                    setOpen((value) => !value);
                }}
                aria-label="Emoji bırak"
                title="Emoji bırak"
            >
                <SmilePlus />
            </Button>
            {open && !all && (
                <span
                    role="menu"
                    className={cn(
                        "absolute bottom-full z-20 mb-1 flex gap-0.5 rounded-full border border-border bg-popover px-1.5 py-1 shadow-lg",
                        align === "end" ? "right-0" : "left-0",
                    )}
                >
                    {QUICK_REACTIONS.map((emoji) => (
                        <button
                            key={emoji}
                            type="button"
                            role="menuitem"
                            onClick={(event) => {
                                event.stopPropagation();
                                setOpen(false);
                                onReact(emoji);
                            }}
                            className="flex size-8 items-center justify-center rounded-full text-lg transition-transform hover:scale-125 hover:bg-muted"
                            aria-label={emoji}
                        >
                            {emoji}
                        </button>
                    ))}
                    <button
                        type="button"
                        role="menuitem"
                        onClick={(event) => {
                            event.stopPropagation();
                            setAll(true);
                        }}
                        className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                        aria-label="Bütün emojiler"
                        title="Bütün emojiler"
                    >
                        <Plus className="size-4" />
                    </button>
                </span>
            )}
            {open && all && (
                <ReactionPicker
                    anchorRef={ref}
                    align={align}
                    onPick={(emoji) => {
                        setOpen(false);
                        setAll(false);
                        onReact(emoji);
                    }}
                />
            )}
        </span>
    );
}

/** Tepki için kategori ikonları (EMOJI_GROUPS sırasıyla) */
const REACTION_TAB_ICONS = ["🕘", "😀", "👋", "❤️", "💼"];

/**
 * Bütün emojiler: WhatsApp'taki gibi küçük bir panel; üstte kategori sekmeleri,
 * altta yalnız seçili kategori. Mesajın hemen yanında açılır (ekrana sığacak
 * şekilde yukarı ya da aşağı); telefonda ekranın altından açılır.
 */
function ReactionPicker({
    anchorRef,
    align,
    onPick,
}: {
    anchorRef: React.RefObject<HTMLElement | null>;
    align: "start" | "end";
    onPick: (emoji: string) => void;
}) {
    const [tab, setTab] = useState(0);
    const [style, setStyle] = useState<React.CSSProperties | null>(null);

    useLayoutEffect(() => {
        const PANEL_W = 320;
        const PANEL_H = 300;
        const anchor = anchorRef.current;
        if (!anchor || window.innerWidth < 640) {
            // Telefon: alttan açılan panel
            setStyle({ left: 8, right: 8, bottom: 8 });
            return;
        }
        const rect = anchor.getBoundingClientRect();
        const above = rect.top > PANEL_H + 16;
        const left =
            align === "end"
                ? Math.max(8, rect.right - PANEL_W)
                : Math.min(window.innerWidth - PANEL_W - 8, rect.left);
        setStyle({
            left,
            width: PANEL_W,
            ...(above ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
        });
    }, [anchorRef, align]);

    if (!style) return null;
    const group = EMOJI_GROUPS[tab];

    return (
        <div
            role="dialog"
            aria-label="Emoji seç"
            onClick={(event) => event.stopPropagation()}
            style={style}
            className="fixed z-50 flex max-h-[300px] flex-col overflow-hidden rounded-xl border border-border bg-popover shadow-xl"
        >
            <div role="tablist" className="flex shrink-0 gap-0.5 border-b border-border px-1.5 pt-1.5">
                {EMOJI_GROUPS.map((item, index) => (
                    <button
                        key={item.title}
                        type="button"
                        role="tab"
                        aria-selected={tab === index}
                        title={item.title}
                        aria-label={item.title}
                        onClick={() => setTab(index)}
                        className={cn(
                            "flex flex-1 items-center justify-center border-b-2 pb-1.5 text-lg",
                            tab === index ? "border-primary" : "border-transparent opacity-60 hover:opacity-100",
                        )}
                    >
                        {REACTION_TAB_ICONS[index] ?? item.emojis[0]}
                    </button>
                ))}
            </div>
            <p className="shrink-0 px-3 pt-2 pb-1 text-[11px] font-semibold text-muted-foreground">{group.title}</p>
            <div className="grid min-h-0 auto-rows-min grid-cols-8 gap-0.5 overflow-y-auto px-2 pb-2">
                {group.emojis.map((emoji, index) => (
                    <button
                        key={`${emoji}-${index}`}
                        type="button"
                        onClick={() => onPick(emoji)}
                        className="flex aspect-square items-center justify-center rounded-md text-xl transition-transform hover:scale-110 hover:bg-muted"
                        aria-label={emoji}
                    >
                        {emoji}
                    </button>
                ))}
            </div>
        </div>
    );
}

/** Menü satırı (sohbet başlığındaki ve mesajdaki menüler) */
function MenuItem({
    icon,
    label,
    onClick,
    danger,
}: {
    icon: React.ReactNode;
    label: string;
    onClick: () => void;
    danger?: boolean;
}) {
    return (
        <button
            type="button"
            role="menuitem"
            onClick={onClick}
            className={cn(
                "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-muted [&_svg]:size-4",
                danger ? "text-destructive" : "text-foreground [&_svg]:text-muted-foreground",
            )}
        >
            {icon}
            {label}
        </button>
    );
}

const MENU_WIDTH_PX = 192;
const MENU_ROW_PX = 36;

/** Üç nokta menüsü: mesajın ve listedeki sohbetin işlemleri */
export function MessageMenu({
    items,
    align,
    label = "Diğer işlemler",
}: {
    label?: string;
    items: { icon: React.ReactNode; label: string; onClick: () => void; danger?: boolean }[];
    align: "start" | "end";
}) {
    /** Menünün ekrandaki yeri; kapalıyken null */
    const [place, setPlace] = useState<React.CSSProperties | null>(null);
    const open = place !== null;
    const ref = useRef<HTMLSpanElement>(null);

    useEffect(() => {
        if (!open) return;
        function close(event: PointerEvent) {
            if (ref.current && !ref.current.contains(event.target as Node)) setPlace(null);
        }
        // Mesajlar kayınca menü mesajdan ayrı kalmasın
        const onScroll = () => setPlace(null);
        document.addEventListener("pointerdown", close);
        document.addEventListener("scroll", onScroll, true);
        return () => {
            document.removeEventListener("pointerdown", close);
            document.removeEventListener("scroll", onScroll, true);
        };
    }, [open]);

    /** Düğmenin üstünde açılır; oraya sığmıyorsa ekranın içinde kalacak kadar aşağı iner */
    function placeFor(button: HTMLElement): React.CSSProperties {
        const rect = button.getBoundingClientRect();
        const height = items.length * MENU_ROW_PX + 10;
        return {
            ...(rect.top - height - 4 >= 8
                ? { bottom: window.innerHeight - rect.top + 4 }
                : { top: Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - height - 8)) }),
            left: Math.max(
                8,
                Math.min(align === "end" ? rect.right - MENU_WIDTH_PX : rect.left, window.innerWidth - MENU_WIDTH_PX - 8),
            ),
            width: MENU_WIDTH_PX,
        };
    }

    return (
        <span ref={ref} className="relative">
            <Button
                variant="ghost"
                size="icon-xs"
                onClick={(event) => {
                    event.stopPropagation();
                    setPlace(open ? null : placeFor(event.currentTarget));
                }}
                aria-label={label}
                title={label}
            >
                <MoreVertical />
            </Button>
            {place && (
                <span
                    role="menu"
                    style={place}
                    className="fixed z-50 flex flex-col rounded-xl border border-border bg-popover p-1 shadow-lg"
                >
                    {items.map((item) => (
                        <MenuItem
                            key={item.label}
                            icon={item.icon}
                            label={item.label}
                            danger={item.danger}
                            onClick={() => {
                                setPlace(null);
                                item.onClick();
                            }}
                        />
                    ))}
                </span>
            )}
        </span>
    );
}
