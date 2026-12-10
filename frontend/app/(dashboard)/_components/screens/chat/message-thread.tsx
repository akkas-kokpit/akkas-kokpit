"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
    ArrowDown,
    ArrowLeft,
    Check,
    CheckCheck,
    Download,
    Info,
    Loader2,
    Mic,
    Paperclip,
    Pencil,
    Reply,
    SendHorizontal,
    Smile,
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
    isVideoFile,
    markConversationRead,
    sendMessage,
    type ChatAttachment,
    type ChatConversationDetail,
    type ChatMessage,
} from "@/lib/chat";
import { cn } from "@/lib/utils";

import { fileIcon, ImageViewer } from "../../announcements";
import { ChatModal, ConversationAvatar } from "./chat-ui";
import { AttachMenu, EmojiPicker, VoicePlayer, useVoiceRecorder, type AttachKind } from "./composer-extras";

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

function MessageText({ text }: { text: string }) {
    const parts = text.split(URL_PATTERN);
    return (
        <>
            {parts.map((part, index) => {
                if (index % 2 === 0) return part;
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
}: {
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

    const [text, setText] = useState("");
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

    /* ---------- Yükleme ve yenileme ---------- */

    const applyResponse = useCallback((response: { readState: { userId: number; lastReadMessageId: number }[]; serverTime: string }) => {
        setReadState(new Map(response.readState.map((item) => [item.userId, item.lastReadMessageId])));
        sinceRef.current = response.serverTime;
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
                setEditing(null);
                setText("");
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
            setFiles([]);
            setReplyTo(null);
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
            if (editing?.id === id) {
                setEditing(null);
                setText("");
            }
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
            if (editing?.id === toDelete.id) {
                setEditing(null);
                setText("");
            }
            onActivity();
        } catch (err) {
            setError(errorText(err));
        } finally {
            setDeleting(false);
            setToDelete(null);
        }
    }

    function startReply(message: ChatMessage) {
        setEditing(null);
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

    const header = (
        <header className="flex items-center gap-3 border-b border-border px-3 py-2.5 sm:px-4">
            <Button variant="ghost" size="icon-sm" className="md:hidden" onClick={onBack} aria-label="Sohbetlere dön">
                <ArrowLeft />
            </Button>
            <button
                type="button"
                onClick={isGroup ? onShowInfo : undefined}
                className={cn("flex min-w-0 flex-1 items-center gap-3 text-left", isGroup && "cursor-pointer")}
            >
                <ConversationAvatar conversation={conversation} />
                <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">{conversation.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                        {isGroup
                            ? members.map((member) => (member.id === currentUserId ? "Siz" : member.firstName)).join(", ")
                            : conversation.otherUser && !conversation.otherUser.isActive
                              ? "Pasif kullanıcı"
                              : (conversation.otherUser?.subtitle ?? "")}
                    </span>
                </span>
            </button>
            {isGroup && (
                <Button variant="ghost" size="icon-sm" onClick={onShowInfo} aria-label="Grup bilgisi">
                    <Info />
                </Button>
            )}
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
                                            spaced={startsGroup}
                                            status={mine ? readStatus(message) : null}
                                            now={now}
                                            onMediaLoad={onMediaLoad}
                                            onEdit={() => startEdit(message)}
                                            onReply={() => {
                                                setActionsFor(null);
                                                startReply(message);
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
                            onClick={() => {
                                setEditing(null);
                                setText("");
                            }}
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
                            return (
                                <li
                                    key={`${file.name}-${index}`}
                                    className="flex max-w-[240px] items-center gap-1.5 rounded-lg border border-border bg-background py-1 pr-1 pl-2 text-xs"
                                >
                                    <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                                    <span className="truncate">{file.name}</span>
                                    <span className="shrink-0 text-muted-foreground">{formatFileSize(file.size)}</span>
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
                                        if (event.target.files) addFiles(event.target.files);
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
                        <textarea
                            ref={textareaRef}
                            value={text}
                            rows={1}
                            maxLength={CHAT_MESSAGE_MAX_LENGTH}
                            onChange={(event) => setText(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                                    event.preventDefault();
                                    submit();
                                } else if (event.key === "Escape") {
                                    if (editing) {
                                        setEditing(null);
                                        setText("");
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
                            className="max-h-40 min-h-9 flex-1 resize-none rounded-xl border border-input bg-background px-3 py-2 text-sm leading-5 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40"
                        />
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

            {viewer && <ImageViewer images={viewer.images} startIndex={viewer.index} onClose={() => setViewer(null)} />}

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
}: {
    actionsVisible: boolean;
    onToggleActions: () => void;
    message: ChatMessage;
    now: number;
    onMediaLoad: () => void;
    onReply: () => void;
    onJumpTo: (messageId: number) => void;
    mine: boolean;
    showSender: boolean;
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

    return (
        <div className={cn("group flex items-end gap-1", mine ? "justify-end" : "justify-start", spaced && "mt-2")}>
            {mine && (
                <span className={cn("flex shrink-0 gap-0.5 self-center opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100", actionsVisible && "opacity-100")}>
                    {!deleted && (
                        <Button variant="ghost" size="icon-xs" onClick={onReply} aria-label="Mesajı yanıtla" title="Yanıtla">
                            <Reply />
                        </Button>
                    )}
                    {canEdit && (
                        <Button variant="ghost" size="icon-xs" onClick={onEdit} aria-label="Mesajı düzenle" title="Düzenle">
                            <Pencil />
                        </Button>
                    )}
                    <Button
                        variant="ghost"
                        size="icon-xs"
                        onClick={onDelete}
                        aria-label="Mesajı sil"
                        title="Sil"
                        className="text-destructive hover:text-destructive"
                    >
                        <Trash2 />
                    </Button>
                </span>
            )}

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
                            <p className="break-words whitespace-pre-wrap">
                                <MessageText text={message.body} />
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
            </div>
            {!mine && (
                <span className={cn("flex shrink-0 gap-0.5 self-center opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100", actionsVisible && "opacity-100")}>
                    {!deleted && (
                        <Button variant="ghost" size="icon-xs" onClick={onReply} aria-label="Mesajı yanıtla" title="Yanıtla">
                            <Reply />
                        </Button>
                    )}
                    <Button
                        variant="ghost"
                        size="icon-xs"
                        onClick={onDelete}
                        aria-label="Mesajı sil"
                        title="Benden sil"
                        className="text-destructive hover:text-destructive"
                    >
                        <Trash2 />
                    </Button>
                </span>
            )}
        </div>
    );
}
