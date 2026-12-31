"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AtSign, BellOff, Loader2, MessageCircle, MessageSquarePlus, Pin, Search, Star, Trash2, Users } from "lucide-react";

import { hasPermission } from "@/app/(dashboard)/_lib/permissions";
import { useLiveSessionUser } from "@/components/auth/live-session-user";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import {
    CHAT_CHANGED_EVENT,
    announceChatChanged,
    clearConversation,
    fetchChatPeople,
    fetchConversation,
    fetchConversations,
    formatListTime,
    openDirectConversation,
    searchAllMessages,
    updateConversationSettings,
    type ChatConversation,
    type ChatConversationDetail,
    type ChatMessageHit,
    type ChatPerson,
} from "@/lib/chat";
import { saveChatDraft, useChatDrafts } from "@/lib/chat-drafts";
import { cn } from "@/lib/utils";

import { GroupInfoDialog, NewChatDialog } from "./chat-dialogs";
import { ClearConversationDialog, MessageHitRow, StarredDialog } from "./chat-extras";
import { ConversationAvatar, normalizeSearch } from "./chat-ui";
import { MessageMenu, MessageThread } from "./message-thread";

/** Sohbet listesinin yenilenme aralığı */
const LIST_POLL_MS = 5_000;

/** Adres çubuğunu sohbetle eşler (?sohbet=12); sayfa yenilenince aynı sohbet açılır */
function setUrlConversation(id: number | null) {
    const url = new URL(window.location.href);
    url.searchParams.delete("kisi");
    if (id) url.searchParams.set("sohbet", String(id));
    else url.searchParams.delete("sohbet");
    window.history.replaceState(null, "", url);
}

/**
 * KİS – Kokpit İletişim Sistemi. Solda sohbetler (birebir ve gruplar), sağda
 * açık sohbetin mesajları. Telefonda ikisi ayrı ekran olarak görünür.
 * Liste 5 sn'de, açık sohbet 3 sn'de bir yenilenir (sekme görünürken).
 * Bilgisayarda ortak küçük ölçüyle gösterilir (globals.css, compact-scale).
 */
export function ChatScreen() {
    const user = useLiveSessionUser();
    /** Yetkilendirme'de "KİS'te grup kur" */
    const canCreateGroup = hasPermission(user, "chat:create-group");
    /** Yetkilendirme'de "KİS'te toplu mesaj gönder" */
    const canBroadcast = hasPermission(user, "chat:broadcast");
    const { toasts, showToast, dismissToast } = useToasts();
    const [conversations, setConversations] = useState<ChatConversation[] | null>(null);
    const [listError, setListError] = useState<string | null>(null);
    const [query, setQuery] = useState("");
    const [active, setActive] = useState<ChatConversationDetail | null>(null);
    const [opening, setOpening] = useState(false);
    const [dialog, setDialog] = useState<"direct" | "group" | "info" | "starred" | null>(null);
    /** Aramadan ya da yıldızlılardan gelinen mesaj: sohbet açılınca ona gidilir */
    const [focus, setFocus] = useState<{ conversationId: number; messageId: number } | null>(null);
    /** Listedeki aramanın mesaj sonuçları; hangi aramaya ait olduğuyla */
    const [hits, setHits] = useState<{ query: string; items: ChatMessageHit[] } | null>(null);
    const drafts = useChatDrafts(user.id);
    /** Listeden "Sohbeti sil" denen sohbet (onay bekliyor) */
    const [toClear, setToClear] = useState<ChatConversation | null>(null);
    const [people, setPeople] = useState<ChatPerson[] | null>(null);
    const [peopleLoading, setPeopleLoading] = useState(false);

    /* ---------- Liste ---------- */

    const loadList = useCallback(async () => {
        try {
            setConversations(await fetchConversations());
            setListError(null);
        } catch (err) {
            setListError(err instanceof Error ? err.message : "Sohbetler yüklenemedi.");
        }
    }, []);

    useEffect(() => {
        // İlk yükleme: liste sunucudan gelir (eşzamanlı setState yok, istek atılır)
        // eslint-disable-next-line react-hooks/set-state-in-effect
        loadList();
        const timer = window.setInterval(() => {
            if (document.visibilityState === "visible") loadList();
        }, LIST_POLL_MS);
        window.addEventListener(CHAT_CHANGED_EVENT, loadList);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener(CHAT_CHANGED_EVENT, loadList);
        };
    }, [loadList]);

    const searchText = query.trim();
    useEffect(() => {
        if (searchText.length < 2) return;
        let cancelled = false;
        const timer = window.setTimeout(() => {
            searchAllMessages(searchText)
                .then((items) => !cancelled && setHits({ query: searchText, items }))
                .catch(() => !cancelled && setHits({ query: searchText, items: [] }));
        }, 300);
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [searchText]);

    /* ---------- Kişiler (yeni sohbet ve kişi ekleme için, bir kez) ---------- */

    const ensurePeople = useCallback(() => {
        if (people || peopleLoading) return;
        setPeopleLoading(true);
        fetchChatPeople()
            .then(setPeople)
            .catch(() => setPeople([]))
            .finally(() => setPeopleLoading(false));
    }, [people, peopleLoading]);

    /* ---------- Sohbet açma ---------- */

    const openConversation = useCallback(async (id: number) => {
        setOpening(true);
        try {
            const detail = await fetchConversation(id);
            setActive(detail);
            setUrlConversation(detail.id);
        } catch {
            setActive(null);
            setUrlConversation(null);
        } finally {
            setOpening(false);
        }
    }, []);

    function openHit(hit: ChatMessageHit) {
        setDialog(null);
        setFocus({ conversationId: hit.conversation.id, messageId: hit.message.id });
        if (active?.id !== hit.conversation.id) void openConversation(hit.conversation.id);
    }

    const clearFocus = useCallback(() => setFocus(null), []);

    // İlk açılış: ?sohbet=12 ya da ?kisi=5 (kişiye mesaj gönder)
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const conversationId = Number(params.get("sohbet"));
        const personId = Number(params.get("kisi"));
        if (conversationId > 0) {
            // Adresteki sohbet açılır (sayfa yenilendi ya da bildirimden gelindi)
            // eslint-disable-next-line react-hooks/set-state-in-effect
            openConversation(conversationId);
        } else if (personId > 0) {
            setOpening(true);
            openDirectConversation(personId)
                .then((detail) => {
                    setActive(detail);
                    setUrlConversation(detail.id);
                })
                .catch(() => setUrlConversation(null))
                .finally(() => setOpening(false));
        }
    }, [openConversation]);

    // Grup üyeleri / adı değişince başlık güncel kalsın (açık grup 15 sn'de bir)
    useEffect(() => {
        if (!active || active.type !== "GROUP") return;
        const id = active.id;
        const timer = window.setInterval(() => {
            if (document.visibilityState !== "visible") return;
            fetchConversation(id)
                .then((detail) =>
                    setActive((current) => {
                        if (!current || current.id !== id) return current;
                        const changed =
                            current.name !== detail.name ||
                            current.isAdmin !== detail.isAdmin ||
                            current.description !== detail.description ||
                            Boolean(current.photoPath) !== Boolean(detail.photoPath) ||
                            current.members.map((m) => `${m.id}:${m.isAdmin}`).join() !==
                                detail.members.map((m) => `${m.id}:${m.isAdmin}`).join();
                        return changed ? detail : current;
                    }),
                )
                .catch(() => {
                    // Gruptan çıkarıldıysa sohbet kapanır
                    setActive((current) => (current?.id === id ? null : current));
                    setUrlConversation(null);
                    loadList();
                });
        }, 15_000);
        return () => window.clearInterval(timer);
    }, [active, loadList]);

    function handleOpened(detail: ChatConversationDetail) {
        setDialog(null);
        setActive(detail);
        setUrlConversation(detail.id);
        loadList();
    }

    /** Sohbet bu kişinin ekranından silindi: taslağı kalkar, açıksa kapanır */
    function handleCleared(conversation: ChatConversation) {
        saveChatDraft(user.id, conversation.id, "");
        showToast({
            kind: "success",
            title: "Sohbet silindi.",
        });
        if (active?.id === conversation.id) {
            setActive(null);
            setUrlConversation(null);
        }
        loadList();
    }

    /** Listede görünen son mesaja kadar silinir; o sırada gelen yeni mesaj kalır */
    async function clearFromList(conversation: ChatConversation) {
        setToClear(null);
        if (!conversation.lastMessage) return;
        try {
            await clearConversation(conversation.id, conversation.lastMessage.id);
            announceChatChanged();
            handleCleared(conversation);
        } catch (err) {
            showToast({ kind: "error", title: err instanceof Error ? err.message : "Sohbet silinemedi." });
        }
    }

    async function changeSetting(conversation: ChatConversation, input: { muted?: boolean; pinned?: boolean }) {
        try {
            const detail = await updateConversationSettings(conversation.id, input);
            setActive((current) => (current?.id === detail.id ? detail : current));
            announceChatChanged();
        } catch (err) {
            showToast({ kind: "error", title: err instanceof Error ? err.message : "İşlem yapılamadı." });
        }
    }

    /* ---------- Görünüm ---------- */

    const filtered = useMemo(() => {
        const term = normalizeSearch(query.trim());
        if (!conversations) return null;
        // Silinen grup, yeni mesaj gelene kadar yalnız adı aranınca görünür
        if (!term) return conversations.filter((item) => item.lastMessage !== null);
        return conversations.filter((item) => normalizeSearch(item.name).includes(term));
    }, [conversations, query]);

    const totalUnread =
        conversations?.reduce((sum, item) => sum + (item.muted ? 0 : item.unreadCount), 0) ?? 0;

    return (
        <div className="compact-scale flex flex-col gap-2.5">
            {/* Sayfa başlığı (ÇSYS ile aynı düzen) */}
            <header className="flex flex-wrap items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-2">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                        <MessageCircle className="size-5" strokeWidth={1.8} />
                    </span>
                    <h1 className="text-xl leading-tight font-semibold tracking-tight text-foreground">
                        Koqpit İletişim Sistemi (KİS)
                    </h1>
                </div>
                {totalUnread > 0 && (
                    <span className="rounded-full bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground">
                        {totalUnread} okunmamış mesaj
                    </span>
                )}
            </header>

            <div className="flex h-[calc(100dvh-9.5rem)] min-h-[420px] overflow-hidden rounded-2xl border border-border bg-card sm:h-[calc(100dvh-12.5rem)] md:h-[calc(100dvh-11.25rem)]">
                {/* ---------- Sohbetler ---------- */}
                <aside
                    className={cn(
                        "flex w-full flex-col border-r border-border md:w-[240px] md:shrink-0 lg:w-[280px]",
                        active || opening ? "hidden md:flex" : "flex",
                    )}
                >
                    <header className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
                        <h2 className="text-base font-semibold tracking-tight text-foreground">Sohbetler</h2>
                        {/* Düğmeler yazılı: yalnız simgeden ne yaptığı anlaşılmıyordu.
                            Dar tablet görünümünde sığsın diye "Yeni" kelimesi düşer. */}
                        <div className="flex shrink-0 gap-1.5">
                            <Button
                                size="sm"
                                title="Bir kişiye yeni mesaj yaz"
                                onClick={() => {
                                    ensurePeople();
                                    setDialog("direct");
                                }}
                            >
                                <MessageSquarePlus />
                                <span className="md:hidden lg:inline">Yeni mesaj</span>
                                <span className="hidden md:inline lg:hidden">Mesaj</span>
                            </Button>
                            {canCreateGroup && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    title="Yeni grup kur"
                                    onClick={() => {
                                        ensurePeople();
                                        setDialog("group");
                                    }}
                                >
                                    <Users />
                                    <span className="md:hidden lg:inline">Yeni grup</span>
                                    <span className="hidden md:inline lg:hidden">Grup</span>
                                </Button>
                            )}
                        </div>
                    </header>

                    <div className="px-4 pb-2">
                        <label className="relative block">
                            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                            <input
                                value={query}
                                onChange={(event) => setQuery(event.target.value)}
                                placeholder="Kişi, grup ya da mesaj ara"
                                aria-label="Kişi, grup ya da mesaj ara"
                                className="h-9 w-full rounded-lg border border-input bg-background pr-3 pl-8 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40"
                            />
                        </label>
                        <button
                            type="button"
                            onClick={() => setDialog("starred")}
                            className="mt-1.5 flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                            <Star className="size-3.5" /> Yıldızlı mesajlar
                        </button>
                    </div>

                    <ul className="flex-1 overflow-y-auto px-2 pb-2">
                        {filtered === null && !listError && (
                            <li className="flex justify-center py-10 text-muted-foreground">
                                <Loader2 className="size-5 animate-spin" />
                            </li>
                        )}
                        {listError && filtered === null && (
                            <li className="px-3 py-6 text-center text-sm text-destructive">{listError}</li>
                        )}
                        {filtered && filtered.length === 0 && !(searchText.length >= 2) && (
                            <li className="flex flex-col items-center gap-3 px-4 py-10 text-center text-sm text-muted-foreground">
                                {query ? (
                                    "Sohbet bulunamadı."
                                ) : (
                                    <>
                                        <MessageCircle className="size-8 opacity-40" />
                                        <span>Henüz sohbetiniz yok. Bir kişiye mesaj gönderin ya da grup kurun.</span>
                                        <Button
                                            size="sm"
                                            onClick={() => {
                                                ensurePeople();
                                                setDialog("direct");
                                            }}
                                        >
                                            <MessageSquarePlus /> Yeni mesaj
                                        </Button>
                                    </>
                                )}
                            </li>
                        )}
                        {filtered?.map((item) => {
                            const last = item.lastMessage;
                            const isActive = active?.id === item.id;
                            // Açık sohbetin yazısı zaten yazı alanında duruyor
                            const draft = isActive ? undefined : drafts[item.id];
                            const prefix =
                                last && last.kind === "TEXT" && !last.deleted
                                    ? last.senderId === user.id
                                        ? "Siz: "
                                        : item.type === "GROUP" && last.senderName
                                          ? `${last.senderName.split(" ")[0]}: `
                                          : ""
                                    : "";
                            return (
                                <li key={item.id} className="group relative">
                                    <button
                                        type="button"
                                        onClick={() => openConversation(item.id)}
                                        className={cn(
                                            "flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors hover:bg-muted",
                                            isActive && "bg-primary/10 hover:bg-primary/10",
                                        )}
                                    >
                                        <ConversationAvatar conversation={item} className="size-11" />
                                        <span className="min-w-0 flex-1">
                                            <span className="flex items-baseline justify-between gap-2">
                                                <span className="flex min-w-0 items-center gap-1.5">
                                                    {item.type === "GROUP" && (
                                                        <Users className="size-3.5 shrink-0 text-muted-foreground" aria-label="Grup" />
                                                    )}
                                                    <span className={cn("truncate text-sm", item.unreadCount > 0 ? "font-semibold" : "font-medium")}>
                                                        {item.name}
                                                    </span>
                                                </span>
                                                {item.lastMessageAt && (
                                                    <span
                                                        className={cn(
                                                            "shrink-0 text-[11px] md:group-hover:invisible",
                                                            item.unreadCount > 0 && !item.muted ? "font-semibold text-primary" : "text-muted-foreground",
                                                        )}
                                                    >
                                                        {formatListTime(item.lastMessageAt)}
                                                    </span>
                                                )}
                                            </span>
                                            <span className="mt-0.5 flex items-center justify-between gap-2">
                                                <span
                                                    className={cn(
                                                        "truncate text-xs",
                                                        item.unreadCount > 0 ? "text-foreground" : "text-muted-foreground",
                                                        last?.deleted && "italic",
                                                    )}
                                                >
                                                    {draft ? (
                                                        <>
                                                            <span className="font-medium text-destructive">Taslak: </span>
                                                            <span className="not-italic">{draft}</span>
                                                        </>
                                                    ) : last ? (
                                                        `${prefix}${last.preview}`
                                                    ) : item.type === "GROUP" ? (
                                                        `${item.memberCount} üye`
                                                    ) : null}
                                                </span>
                                                <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
                                                    {item.muted && <BellOff className="size-3.5" aria-label="Sessizde" />}
                                                    {item.pinned && <Pin className="size-3.5 rotate-45" aria-label="Sabitlendi" />}
                                                    {item.mentioned && (
                                                        <span
                                                            title="Sizden bahsedildi"
                                                            className="flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground"
                                                        >
                                                            <AtSign className="size-3" aria-label="Sizden bahsedildi" />
                                                        </span>
                                                    )}
                                                    {item.unreadCount > 0 && (
                                                        <span
                                                            className={cn(
                                                                "flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold",
                                                                item.muted ? "bg-muted-foreground/40 text-white" : "bg-primary text-primary-foreground",
                                                            )}
                                                        >
                                                            {item.unreadCount > 99 ? "99+" : item.unreadCount}
                                                        </span>
                                                    )}
                                                </span>
                                            </span>
                                        </span>
                                    </button>
                                    {/* Fareyle gelince saatin yerinde görünür; telefonda sohbetin içindeki menü kullanılır */}
                                    <span className="absolute top-1.5 right-1.5 hidden rounded-md bg-card opacity-0 shadow-sm ring-1 ring-border group-hover:opacity-100 focus-within:opacity-100 md:block">
                                        <MessageMenu
                                            align="end"
                                            label={`${item.name} sohbet seçenekleri`}
                                            items={[
                                                {
                                                    icon: <Pin />,
                                                    label: item.pinned ? "Sabitlemeyi kaldır" : "Sohbeti sabitle",
                                                    onClick: () => void changeSetting(item, { pinned: !item.pinned }),
                                                },
                                                {
                                                    icon: <BellOff />,
                                                    label: item.muted ? "Sesi aç" : "Sessize al",
                                                    onClick: () => void changeSetting(item, { muted: !item.muted }),
                                                },
                                                ...(item.lastMessage
                                                    ? [
                                                          {
                                                              icon: <Trash2 />,
                                                              label: "Sohbeti sil",
                                                              onClick: () => setToClear(item),
                                                              danger: true,
                                                          },
                                                      ]
                                                    : []),
                                            ]}
                                        />
                                    </span>
                                </li>
                            );
                        })}
                        {searchText.length >= 2 && filtered && (
                            <>
                                {filtered.length === 0 && hits?.query === searchText && hits.items.length === 0 && (
                                    <li className="px-4 py-10 text-center text-sm text-muted-foreground">
                                        Sohbet ya da mesaj bulunamadı.
                                    </li>
                                )}
                                {hits?.query !== searchText ? (
                                    <li className="flex items-center gap-2 px-2.5 py-3 text-xs text-muted-foreground">
                                        <Loader2 className="size-3.5 animate-spin" /> Mesajlarda aranıyor
                                    </li>
                                ) : (
                                    hits.items.length > 0 && (
                                        <li className="px-2.5 pt-3 pb-1 text-xs font-semibold text-muted-foreground">Mesajlar</li>
                                    )
                                )}
                                {hits?.query === searchText &&
                                    hits.items.map((hit) => (
                                        <li key={`mesaj-${hit.message.id}`}>
                                            <MessageHitRow hit={hit} currentUserId={user.id} query={searchText} onOpen={openHit} />
                                        </li>
                                    ))}
                            </>
                        )}
                    </ul>
                </aside>

                {/* ---------- Açık sohbet ---------- */}
                {active ? (
                    <MessageThread
                        key={active.id}
                        conversation={active}
                        currentUserId={user.id}
                        onBack={() => {
                            setActive(null);
                            setUrlConversation(null);
                        }}
                        onShowInfo={() => {
                            ensurePeople();
                            setDialog("info");
                        }}
                        onActivity={loadList}
                        onConversationChanged={(detail) => setActive(detail)}
                        focusMessageId={focus?.conversationId === active.id ? focus.messageId : null}
                        onFocused={clearFocus}
                        onCleared={() => handleCleared(active)}
                    />
                ) : (
                    <section
                        className={cn(
                            "flex-1 flex-col items-center justify-center gap-3 bg-muted/30 p-6 text-center",
                            opening ? "flex" : "hidden md:flex",
                        )}
                    >
                        {opening ? (
                            <Loader2 className="size-6 animate-spin text-muted-foreground" />
                        ) : (
                            <>
                                <span className="flex size-16 items-center justify-center rounded-full bg-primary/10 text-primary">
                                    <MessageCircle className="size-8" />
                                </span>
                                <h2 className="text-lg font-semibold">Kokpit İletişim Sistemi</h2>
                                <p className="max-w-sm text-sm text-muted-foreground">
                                    Soldan bir sohbet seçin ya da çalışma arkadaşınıza yeni bir mesaj gönderin.
                                    {canCreateGroup && " Ekibinizle konuşmak için grup kurabilirsiniz."}
                                </p>
                            </>
                        )}
                    </section>
                )}

                <ClearConversationDialog
                    conversation={toClear}
                    onCancel={() => setToClear(null)}
                    onConfirm={() => toClear && void clearFromList(toClear)}
                />

                <Toaster toasts={toasts} onDismiss={dismissToast} />

                {(dialog === "direct" || dialog === "group") && (
                    <NewChatDialog
                        mode={dialog}
                        people={people}
                        peopleLoading={peopleLoading}
                        onClose={() => setDialog(null)}
                        onOpened={handleOpened}
                        canBroadcast={canBroadcast}
                        onBroadcastSent={(sent, skipped) => {
                            setDialog(null);
                            loadList();
                            showToast({
                                kind: "success",
                                title:
                                    skipped > 0
                                        ? `Toplu mesaj ${sent} kişiye gönderildi. ${skipped} kişiye gönderilemedi (pasif ya da KİS yetkisi yok).`
                                        : `Toplu mesaj ${sent} kişiye gönderildi.`,
                            });
                        }}
                    />
                )}

                {dialog === "starred" && (
                    <StarredDialog currentUserId={user.id} onClose={() => setDialog(null)} onOpen={openHit} />
                )}

                {dialog === "info" && active && (
                    <GroupInfoDialog
                        conversation={active}
                        currentUserId={user.id}
                        people={people}
                        peopleLoading={peopleLoading}
                        onClose={() => setDialog(null)}
                        onChanged={(detail) => {
                            setActive(detail);
                            loadList();
                        }}
                        onLeft={() => {
                            setDialog(null);
                            setActive(null);
                            setUrlConversation(null);
                            loadList();
                        }}
                    />
                )}
            </div>
        </div>
    );
}
