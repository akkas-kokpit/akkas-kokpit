"use client";

import { useEffect, useState } from "react";
import { Loader2, Pin, Star, Users, X } from "lucide-react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { PersonAvatar } from "@/components/person-avatar";
import { Button } from "@/components/ui/button";
import {
    fetchStarredMessages,
    formatListTime,
    type ChatConversation,
    type ChatMember,
    type ChatMention,
    type ChatMessage,
    type ChatMessageHit,
    type ChatPinnedMessage,
} from "@/lib/chat";
import { cn } from "@/lib/utils";

import { ChatModal, normalizeSearch } from "./chat-ui";

/* ------------------------------------------------------------------ */
/* Kişi etiketleme (@)                                                  */
/* ------------------------------------------------------------------ */

/** Ad en fazla üç kelime: "@Ali Can KA" yazarken de öneri sürer */
const MENTION_PATTERN = /(?:^|[^\p{L}\p{N}])@([\p{L}\p{N}.]*(?: [\p{L}\p{N}.]*){0,2})$/u;
const MENTION_LIMIT = 6;

/** İmlecin solunda yazılmakta olan "@…" ve ona uyan üyeler */
export function findMentionTarget(
    text: string,
    caret: number,
    members: ChatMember[],
): { start: number; options: ChatMember[] } | null {
    const match = MENTION_PATTERN.exec(text.slice(0, caret));
    if (!match) return null;
    const query = normalizeSearch(match[1]!);
    const options = members
        .filter((member) => {
            const name = normalizeSearch(member.fullName);
            // Adın ya da soyadın başından eşleşir
            return name.startsWith(query) || (query !== "" && name.includes(` ${query}`));
        })
        .slice(0, MENTION_LIMIT);
    return options.length > 0 ? { start: caret - match[1]!.length - 1, options } : null;
}

/** Yazı alanının üstünde açılan üye önerileri */
export function MentionMenu({
    options,
    active,
    onPick,
}: {
    options: ChatMember[];
    active: number;
    onPick: (member: ChatMember) => void;
}) {
    return (
        <ul
            role="listbox"
            aria-label="Etiketlenecek kişi"
            className="absolute bottom-full left-0 z-20 mb-1.5 max-h-72 w-72 max-w-full overflow-y-auto rounded-xl border border-border bg-popover p-1 shadow-lg"
        >
            {options.map((member, index) => (
                <li key={member.id} role="option" aria-selected={index === active}>
                    <button
                        type="button"
                        // Yazı alanı odağını kaybetmesin
                        onPointerDown={(event) => event.preventDefault()}
                        onClick={() => onPick(member)}
                        className={cn(
                            "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-muted",
                            index === active && "bg-muted",
                        )}
                    >
                        <PersonAvatar
                            person={{ id: member.id, firstName: member.firstName, lastName: member.lastName }}
                            className="size-7 text-[10px]"
                            zoomable={false}
                        />
                        <span className="min-w-0">
                            <span className="block truncate text-sm font-medium">{member.fullName}</span>
                            {member.subtitle && (
                                <span className="block truncate text-xs text-muted-foreground">{member.subtitle}</span>
                            )}
                        </span>
                    </button>
                </li>
            ))}
        </ul>
    );
}

/** Metindeki etiketleri kalın gösterir; kişinin kendisi etiketlendiyse zemini de renklenir */
export function MentionText({
    text,
    mentions,
    currentUserId,
}: {
    text: string;
    mentions: ChatMention[];
    currentUserId: number;
}) {
    if (mentions.length === 0 || !text.includes("@")) return text;
    const names = [...new Set(mentions.map((item) => item.name))].sort((a, b) => b.length - a.length);
    const escaped = names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const parts = text.split(new RegExp(`(@(?:${escaped.join("|")}))(?![\\p{L}\\p{N}])`, "u"));
    return (
        <>
            {parts.map((part, index) => {
                if (index % 2 === 0) return part;
                const me = mentions.some((item) => item.id === currentUserId && `@${item.name}` === part);
                return (
                    <span
                        key={index}
                        className={cn("font-semibold", me && "rounded bg-amber-200 px-0.5 text-amber-950")}
                    >
                        {part}
                    </span>
                );
            })}
        </>
    );
}

/* ------------------------------------------------------------------ */
/* Sohbeti sil                                                          */
/* ------------------------------------------------------------------ */

/** "Sohbeti sil" onayı: sohbet içindeki ve listedeki menüde aynı */
export function ClearConversationDialog({
    conversation,
    onCancel,
    onConfirm,
}: {
    /** null: kapalı */
    conversation: Pick<ChatConversation, "type" | "name"> | null;
    onCancel: () => void;
    onConfirm: () => void;
}) {
    const isGroup = conversation?.type === "GROUP";
    return (
        <ConfirmDialog
            open={conversation !== null}
            title="Sohbet silinsin mi?"
            description={
                isGroup
                    ? "Mesajlar yalnız sizin ekranınızdan kalkar, geri getirilemez. Gruptan ayrılmazsınız, diğer üyeler mesajları görmeye devam eder. Yeni mesaj gelirse grup listenize döner; adını arayarak da bulabilirsiniz."
                    : `Mesajlar yalnız sizin ekranınızdan kalkar, geri getirilemez. ${conversation?.name ?? ""} mesajları görmeye devam eder. Yeni mesaj gelirse sohbet listenize döner.`
            }
            confirmLabel="Sil"
            destructive
            onCancel={onCancel}
            onConfirm={onConfirm}
        />
    );
}

/* ------------------------------------------------------------------ */
/* Gruba sabitlenen mesajlar                                            */
/* ------------------------------------------------------------------ */

/** Başlığın altındaki şerit; birden çoksa tıkladıkça sıradakine geçer */
export function PinnedBar({
    pinned,
    canUnpin,
    onOpen,
    onUnpin,
}: {
    pinned: ChatPinnedMessage[];
    canUnpin: boolean;
    onOpen: (messageId: number) => void;
    onUnpin: (messageId: number) => void;
}) {
    const [position, setPosition] = useState(0);
    if (pinned.length === 0) return null;
    const index = position % pinned.length;
    const current = pinned[index]!;
    return (
        <div className="flex items-center gap-1 border-b border-border bg-card px-3 py-1.5 sm:px-4">
            <button
                type="button"
                onClick={() => {
                    onOpen(current.id);
                    setPosition(index + 1);
                }}
                title="Mesaja git"
                className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1.5 py-1 text-left hover:bg-muted"
            >
                <Pin className="size-4 shrink-0 rotate-45 text-primary" aria-hidden />
                <span className="min-w-0 flex-1">
                    <span className="block text-[11px] font-semibold text-primary">
                        Sabitlenen mesaj{pinned.length > 1 && ` (${index + 1}/${pinned.length})`}
                    </span>
                    <span className="block truncate text-xs">
                        {current.senderName && <span className="font-medium">{current.senderName}: </span>}
                        {current.preview}
                    </span>
                </span>
            </button>
            {canUnpin && (
                <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => onUnpin(current.id)}
                    aria-label="Sabitlemeyi kaldır"
                    title="Sabitlemeyi kaldır"
                >
                    <X />
                </Button>
            )}
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Mesaj sonuçları: bütün sohbetlerde arama ve yıldızlı mesajlar         */
/* ------------------------------------------------------------------ */

/** Uzun mesajda aranan yer görünsün diye metin oradan başlatılır */
function snippetOf(message: ChatMessage, query: string): string {
    const text = message.body?.replace(/\s+/g, " ").trim();
    if (!text) return message.attachments.map((file) => file.fileName).join(", ");
    const at = query ? normalizeSearch(text).indexOf(normalizeSearch(query)) : -1;
    return at > 40 ? `…${text.slice(at - 25)}` : text;
}

export function MessageHitRow({
    hit,
    currentUserId,
    query = "",
    onOpen,
}: {
    hit: ChatMessageHit;
    currentUserId: number;
    query?: string;
    onOpen: (hit: ChatMessageHit) => void;
}) {
    const { message, conversation } = hit;
    const sender = message.senderId === currentUserId ? "Siz" : message.senderName;
    return (
        <button
            type="button"
            onClick={() => onOpen(hit)}
            className="flex w-full flex-col gap-0.5 rounded-xl px-2.5 py-2 text-left hover:bg-muted"
        >
            <span className="flex items-baseline justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5">
                    {conversation.type === "GROUP" && (
                        <Users className="size-3.5 shrink-0 text-muted-foreground" aria-label="Grup" />
                    )}
                    <span className="truncate text-sm font-medium">{conversation.name}</span>
                </span>
                <span className="shrink-0 text-[11px] text-muted-foreground">{formatListTime(message.createdAt)}</span>
            </span>
            <span className="line-clamp-2 text-xs break-words text-muted-foreground">
                {sender && `${sender}: `}
                {snippetOf(message, query)}
            </span>
        </button>
    );
}

export function StarredDialog({
    currentUserId,
    onClose,
    onOpen,
}: {
    currentUserId: number;
    onClose: () => void;
    onOpen: (hit: ChatMessageHit) => void;
}) {
    const [hits, setHits] = useState<ChatMessageHit[] | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        fetchStarredMessages()
            .then(setHits)
            .catch((err) => setError(err instanceof Error ? err.message : "Mesajlar yüklenemedi."));
    }, []);

    return (
        <ChatModal title="Yıldızlı mesajlar" onClose={onClose}>
            {error ? (
                <p className="px-5 py-8 text-center text-sm text-destructive">{error}</p>
            ) : hits === null ? (
                <p className="flex justify-center py-10 text-muted-foreground">
                    <Loader2 className="size-5 animate-spin" />
                </p>
            ) : hits.length === 0 ? (
                <div className="flex flex-col items-center gap-3 px-6 py-10 text-center text-sm text-muted-foreground">
                    <Star className="size-8 opacity-40" />
                    <p>
                        Yıldızlı mesajınız yok. Mesajın menüsünden &quot;Yıldızla&quot;yı seçin, mesaj burada dursun. Yıldızı
                        yalnız siz görürsünüz.
                    </p>
                </div>
            ) : (
                <ul className="flex flex-col p-2">
                    {hits.map((hit) => (
                        <li key={hit.message.id}>
                            <MessageHitRow hit={hit} currentUserId={currentUserId} onOpen={onOpen} />
                        </li>
                    ))}
                </ul>
            )}
        </ChatModal>
    );
}
