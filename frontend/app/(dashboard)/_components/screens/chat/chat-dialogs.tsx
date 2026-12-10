"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
    BellOff,
    Camera,
    Crown,
    Download,
    Loader2,
    LogOut,
    Megaphone,
    Paperclip,
    Pencil,
    Pin,
    ShieldOff,
    UserMinus,
    UserPlus,
    X,
} from "lucide-react";

import { PersonAvatar } from "@/components/person-avatar";
import { Button } from "@/components/ui/button";
import {
    chatFileUrl,
    fetchConversationMedia,
    formatFileSize,
    formatListTime,
    removeGroupPhoto,
    updateConversationSettings,
    updateGroup,
    uploadGroupPhoto,
    type ChatAttachment,
    type ChatConversation,
    type ChatMediaItem,
    type ChatMember,
    type ChatMessage,
    fetchConversations,
    forwardMessage,
    addGroupMembers,
    createGroup,
    openDirectConversation,
    removeGroupMember,
    sendBroadcast,
    renameGroup,
    setGroupAdmin,
    type ChatConversationDetail,
    type ChatPerson,
} from "@/lib/chat";

import { cn } from "@/lib/utils";

import { fileIcon, ImageViewer } from "../../announcements";
import { ConfirmDialog } from "../../confirm-dialog";

import { ChatModal, ConversationAvatar, PeoplePicker, SelectedChips } from "./chat-ui";

function errorText(err: unknown): string {
    return err instanceof Error && err.message ? err.message : "İşlem yapılamadı. Lütfen tekrar deneyin.";
}

const inputClass =
    "h-9 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40";

/* ------------------------------------------------------------------ */
/* Yeni mesaj / yeni grup                                               */
/* ------------------------------------------------------------------ */

export function NewChatDialog({
    mode,
    people,
    peopleLoading,
    onClose,
    onOpened,
    canBroadcast = false,
    onBroadcastSent,
}: {
    mode: "direct" | "group";
    people: ChatPerson[] | null;
    peopleLoading: boolean;
    onClose: () => void;
    onOpened: (conversation: ChatConversationDetail) => void;
    /** Yetkilendirme'de "KİS'te toplu mesaj gönder" varsa Yeni mesaj'da seçenek çıkar */
    canBroadcast?: boolean;
    /** Toplu mesaj gönderildi (sohbet listesi yenilensin) */
    onBroadcastSent?: (sent: number, skipped: number) => void;
}) {
    const [broadcast, setBroadcast] = useState(false);
    const [step, setStep] = useState<"people" | "name">("people");
    const [selected, setSelected] = useState<Map<number, ChatPerson>>(new Map());
    const [name, setName] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const selectedIds = useMemo(() => new Set(selected.keys()), [selected]);

    function toggle(person: ChatPerson) {
        setSelected((current) => {
            const next = new Map(current);
            if (next.has(person.id)) next.delete(person.id);
            else next.set(person.id, person);
            return next;
        });
    }

    function setMany(list: ChatPerson[], select: boolean) {
        setSelected((current) => {
            const next = new Map(current);
            list.forEach((person) => (select ? next.set(person.id, person) : next.delete(person.id)));
            return next;
        });
    }

    async function pickDirect(person: ChatPerson) {
        setBusy(true);
        setError(null);
        try {
            onOpened(await openDirectConversation(person.id));
        } catch (err) {
            setError(errorText(err));
            setBusy(false);
        }
    }

    async function submitGroup() {
        const trimmed = name.trim();
        if (!trimmed) {
            setError("Grup adı zorunludur.");
            return;
        }
        setBusy(true);
        setError(null);
        try {
            onOpened(await createGroup(trimmed, [...selected.keys()]));
        } catch (err) {
            setError(errorText(err));
            setBusy(false);
        }
    }

    if (mode === "direct" && broadcast) {
        return (
            <BroadcastDialog
                people={people}
                peopleLoading={peopleLoading}
                onClose={onClose}
                onSent={(sent, skipped) => onBroadcastSent?.(sent, skipped)}
            />
        );
    }

    if (mode === "direct") {
        return (
            <ChatModal title="Yeni mesaj" onClose={onClose}>
                {canBroadcast && (
                    <button
                        type="button"
                        onClick={() => setBroadcast(true)}
                        className="mx-4 mt-3 flex items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-left transition-colors hover:bg-muted/60"
                    >
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                            <Megaphone className="size-4" />
                        </span>
                        <span className="min-w-0">
                            <span className="block text-sm font-medium">Toplu mesaj gönder</span>
                            <span className="block text-xs text-muted-foreground">
                                Birden çok kişiye, her birine ayrı ayrı. Cevaplar yalnız size gelir.
                            </span>
                        </span>
                    </button>
                )}
                {error && <p className="mx-4 mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
                <PeoplePicker people={people} loading={peopleLoading || busy} mode="single" onPick={pickDirect} />
            </ChatModal>
        );
    }

    return (
        <ChatModal
            title={step === "people" ? "Yeni grup: kişileri seçin" : "Yeni grup: grup adı"}
            onClose={onClose}
            footer={
                <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">{selected.size} kişi seçildi</span>
                    {step === "people" ? (
                        <Button onClick={() => setStep("name")} disabled={selected.size === 0}>
                            İleri
                        </Button>
                    ) : (
                        <div className="flex gap-2">
                            <Button variant="outline" onClick={() => setStep("people")} disabled={busy}>
                                Geri
                            </Button>
                            <Button onClick={submitGroup} disabled={busy}>
                                {busy && <Loader2 className="animate-spin" />}
                                Grubu oluştur
                            </Button>
                        </div>
                    )}
                </div>
            }
        >
            {error && <p className="mx-4 mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
            {step === "people" ? (
                <>
                    <SelectedChips people={[...selected.values()]} onRemove={toggle} />
                    <PeoplePicker
                        people={people}
                        loading={peopleLoading}
                        mode="multiple"
                        selected={selectedIds}
                        onToggle={toggle}
                        onSetMany={setMany}
                    />
                </>
            ) : (
                <div className="flex flex-col gap-3 px-5 py-4">
                    <label className="flex flex-col gap-1.5">
                        <span className="text-sm font-medium">Grup adı</span>
                        <input
                            autoFocus
                            value={name}
                            maxLength={80}
                            onChange={(event) => setName(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === "Enter") submitGroup();
                            }}
                            placeholder="Örn. Yazılım Ekibi"
                            className={inputClass}
                        />
                    </label>
                    <p className="text-xs text-muted-foreground">
                        Grubu siz yönetirsiniz: kişi ekleyip çıkarabilir, grup adını değiştirebilir, başka bir üyeyi
                        yönetici yapabilirsiniz.
                    </p>
                    <SelectedChips people={[...selected.values()]} onRemove={toggle} />
                </div>
            )}
        </ChatModal>
    );
}

/* ------------------------------------------------------------------ */
/* Toplu mesaj                                                          */
/* ------------------------------------------------------------------ */

const BROADCAST_MAX_FILES = 5;

function BroadcastDialog({
    people,
    peopleLoading,
    onClose,
    onSent,
}: {
    people: ChatPerson[] | null;
    peopleLoading: boolean;
    onClose: () => void;
    onSent: (sent: number, skipped: number) => void;
}) {
    const [step, setStep] = useState<"people" | "message">("people");
    const [selected, setSelected] = useState<Map<number, ChatPerson>>(new Map());
    const [body, setBody] = useState("");
    const [files, setFiles] = useState<File[]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const fileInput = useRef<HTMLInputElement>(null);

    const selectedIds = useMemo(() => new Set(selected.keys()), [selected]);

    function toggle(person: ChatPerson) {
        setSelected((current) => {
            const next = new Map(current);
            if (next.has(person.id)) next.delete(person.id);
            else next.set(person.id, person);
            return next;
        });
    }

    function setMany(list: ChatPerson[], select: boolean) {
        setSelected((current) => {
            const next = new Map(current);
            list.forEach((person) => (select ? next.set(person.id, person) : next.delete(person.id)));
            return next;
        });
    }

    async function submit() {
        if (!body.trim() && files.length === 0) {
            setError("Mesaj yazın ya da dosya ekleyin.");
            return;
        }
        setBusy(true);
        setError(null);
        try {
            const result = await sendBroadcast([...selected.keys()], body.trim(), files);
            onSent(result.sent, result.skipped);
        } catch (err) {
            setError(errorText(err));
            setBusy(false);
        }
    }

    return (
        <ChatModal
            title={step === "people" ? "Toplu mesaj: kişileri seçin" : "Toplu mesaj: mesajınız"}
            onClose={onClose}
            footer={
                <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">{selected.size} kişi seçildi</span>
                    {step === "people" ? (
                        <Button onClick={() => setStep("message")} disabled={selected.size === 0}>
                            İleri
                        </Button>
                    ) : (
                        <div className="flex gap-2">
                            <Button variant="outline" onClick={() => setStep("people")} disabled={busy}>
                                Geri
                            </Button>
                            <Button onClick={submit} disabled={busy}>
                                {busy ? <Loader2 className="animate-spin" /> : <Megaphone />}
                                {selected.size} kişiye gönder
                            </Button>
                        </div>
                    )}
                </div>
            }
        >
            {error && <p className="mx-4 mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
            {step === "people" ? (
                <>
                    <SelectedChips people={[...selected.values()]} onRemove={toggle} />
                    <PeoplePicker
                        people={people}
                        loading={peopleLoading}
                        mode="multiple"
                        selected={selectedIds}
                        onToggle={toggle}
                        onSetMany={setMany}
                    />
                </>
            ) : (
                <div className="flex flex-col gap-3 px-5 py-4">
                    <label className="flex flex-col gap-1.5">
                        <span className="text-sm font-medium">Mesaj</span>
                        <textarea
                            autoFocus
                            value={body}
                            rows={5}
                            maxLength={4000}
                            onChange={(event) => setBody(event.target.value)}
                            placeholder="Mesajınızı yazın"
                            className="w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40"
                        />
                    </label>

                    <div className="flex flex-col gap-2">
                        <input
                            ref={fileInput}
                            type="file"
                            multiple
                            hidden
                            onChange={(event) => {
                                const picked = Array.from(event.target.files ?? []);
                                setFiles((current) => [...current, ...picked].slice(0, BROADCAST_MAX_FILES));
                                event.target.value = "";
                            }}
                        />
                        <Button
                            variant="outline"
                            size="sm"
                            className="self-start"
                            onClick={() => fileInput.current?.click()}
                            disabled={files.length >= BROADCAST_MAX_FILES}
                        >
                            <Paperclip /> Dosya ekle
                        </Button>
                        {files.length > 0 && (
                            <ul className="flex flex-col gap-1">
                                {files.map((file, index) => (
                                    <li
                                        key={`${file.name}-${index}`}
                                        className="flex items-center justify-between gap-2 rounded-lg bg-muted/60 px-3 py-1.5 text-xs"
                                    >
                                        <span className="truncate">
                                            {file.name} · {formatFileSize(file.size)}
                                        </span>
                                        <button
                                            type="button"
                                            aria-label={`${file.name} dosyasını çıkar`}
                                            onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}
                                            className="shrink-0 text-muted-foreground hover:text-foreground"
                                        >
                                            <X className="size-3.5" />
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>

                    <p className="text-xs text-muted-foreground">
                        Mesaj her kişiye kendi birebir sohbetinde ayrı ayrı gider ve &quot;Toplu mesaj&quot; olarak
                        işaretlenir. Alıcılar birbirini görmez; cevaplar yalnız size gelir.
                    </p>
                    <SelectedChips people={[...selected.values()]} onRemove={toggle} />
                </div>
            )}
        </ChatModal>
    );
}

/* ------------------------------------------------------------------ */
/* Grup bilgisi                                                         */
/* ------------------------------------------------------------------ */

export function GroupInfoDialog({
    conversation,
    currentUserId,
    people,
    peopleLoading,
    onClose,
    onChanged,
    onLeft,
}: {
    conversation: ChatConversationDetail;
    currentUserId: number;
    people: ChatPerson[] | null;
    peopleLoading: boolean;
    onClose: () => void;
    onChanged: (conversation: ChatConversationDetail) => void;
    onLeft: () => void;
}) {
    const [view, setView] = useState<"info" | "add">("info");
    const [editingName, setEditingName] = useState(false);
    const [name, setName] = useState(conversation.name);
    const [toAdd, setToAdd] = useState<Map<number, ChatPerson>>(new Map());
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    /** Onay bekleyen işlem: üyeyi çıkarma ya da gruptan ayrılma */
    const [confirm, setConfirm] = useState<
        { kind: "remove"; memberId: number; memberName: string } | { kind: "leave" } | null
    >(null);

    const isAdmin = conversation.isAdmin;
    const isGroup = conversation.type === "GROUP";
    const photoInputRef = useRef<HTMLInputElement>(null);
    const [editingDescription, setEditingDescription] = useState(false);
    const [description, setDescription] = useState(conversation.description ?? "");
    const [mediaTab, setMediaTab] = useState<"media" | "docs">("media");
    const [media, setMedia] = useState<ChatMediaItem[] | null>(null);
    const [viewer, setViewer] = useState<{ images: ChatAttachment[]; index: number } | null>(null);

    useEffect(() => {
        let cancelled = false;
        fetchConversationMedia(conversation.id)
            .then((items) => {
                if (!cancelled) setMedia(items);
            })
            .catch(() => {
                if (!cancelled) setMedia([]);
            });
        return () => {
            cancelled = true;
        };
    }, [conversation.id]);

    const mediaItems = (media ?? []).filter((item) => item.attachment.isImage || item.attachment.isVideo);
    const docItems = (media ?? []).filter((item) => !item.attachment.isImage && !item.attachment.isVideo);
    const memberIds = useMemo(() => new Set(conversation.members.map((member) => member.id)), [conversation.members]);
    const toAddIds = useMemo(() => new Set(toAdd.keys()), [toAdd]);

    async function run(action: () => Promise<ChatConversationDetail | null>, after?: () => void) {
        setBusy(true);
        setError(null);
        try {
            const result = await action();
            if (result) onChanged(result);
            after?.();
        } catch (err) {
            setError(errorText(err));
        } finally {
            setBusy(false);
        }
    }

    function toggleAdd(person: ChatPerson) {
        setToAdd((current) => {
            const next = new Map(current);
            if (next.has(person.id)) next.delete(person.id);
            else next.set(person.id, person);
            return next;
        });
    }

    function setManyAdd(list: ChatPerson[], select: boolean) {
        setToAdd((current) => {
            const next = new Map(current);
            list.forEach((person) => (select ? next.set(person.id, person) : next.delete(person.id)));
            return next;
        });
    }

    if (view === "add") {
        return (
            <ChatModal
                title="Gruba kişi ekle"
                onClose={onClose}
                footer={
                    <div className="flex justify-end gap-2">
                        <Button variant="outline" onClick={() => setView("info")} disabled={busy}>
                            Geri
                        </Button>
                        <Button
                            disabled={busy || toAdd.size === 0}
                            onClick={() =>
                                run(
                                    () => addGroupMembers(conversation.id, [...toAdd.keys()]),
                                    () => {
                                        setToAdd(new Map());
                                        setView("info");
                                    },
                                )
                            }
                        >
                            {busy && <Loader2 className="animate-spin" />}
                            {toAdd.size > 0 ? `${toAdd.size} kişiyi ekle` : "Ekle"}
                        </Button>
                    </div>
                }
            >
                {error && <p className="mx-4 mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
                <SelectedChips people={[...toAdd.values()]} onRemove={toggleAdd} />
                <PeoplePicker
                    people={people}
                    loading={peopleLoading}
                    exclude={memberIds}
                    mode="multiple"
                    selected={toAddIds}
                    onToggle={toggleAdd}
                    onSetMany={setManyAdd}
                />
            </ChatModal>
        );
    }

    return (
        <ChatModal title={isGroup ? "Grup bilgisi" : "Sohbet bilgisi"} onClose={onClose}>
            <div className="flex flex-col items-center gap-2 border-b border-border px-5 py-5 text-center">
                <div className="relative">
                    <ConversationAvatar conversation={conversation} className="size-20 text-2xl" />
                    {isGroup && isAdmin && (
                        <>
                            <input
                                ref={photoInputRef}
                                type="file"
                                accept=".png,.jpg,.jpeg,.webp"
                                className="hidden"
                                onChange={(event) => {
                                    const file = event.target.files?.[0];
                                    event.target.value = "";
                                    if (file) run(() => uploadGroupPhoto(conversation.id, file));
                                }}
                            />
                            <button
                                type="button"
                                onClick={() => photoInputRef.current?.click()}
                                disabled={busy}
                                className="absolute -right-1 -bottom-1 flex size-8 items-center justify-center rounded-full border-2 border-card bg-primary text-primary-foreground shadow"
                                aria-label="Grup fotoğrafını değiştir"
                                title="Grup fotoğrafını değiştir"
                            >
                                <Camera className="size-4" />
                            </button>
                        </>
                    )}
                </div>
                {isGroup && isAdmin && conversation.photoPath && (
                    <button
                        type="button"
                        onClick={() => run(() => removeGroupPhoto(conversation.id))}
                        className="text-xs text-muted-foreground hover:text-destructive hover:underline"
                    >
                        Fotoğrafı kaldır
                    </button>
                )}
                {editingName ? (
                    <div className="flex w-full max-w-xs items-center gap-2">
                        <input
                            autoFocus
                            value={name}
                            maxLength={80}
                            onChange={(event) => setName(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === "Enter" && name.trim()) {
                                    run(() => renameGroup(conversation.id, name.trim()), () => setEditingName(false));
                                }
                            }}
                            className={inputClass}
                        />
                        <Button
                            size="sm"
                            disabled={busy || !name.trim()}
                            onClick={() => run(() => renameGroup(conversation.id, name.trim()), () => setEditingName(false))}
                        >
                            Kaydet
                        </Button>
                    </div>
                ) : (
                    <div className="flex items-center gap-1.5">
                        <h3 className="text-lg font-semibold">{conversation.name}</h3>
                        {isAdmin && (
                            <Button variant="ghost" size="icon-xs" onClick={() => setEditingName(true)} aria-label="Grup adını değiştir">
                                <Pencil />
                            </Button>
                        )}
                    </div>
                )}
                <p className="text-sm text-muted-foreground">
                    {isGroup ? `${conversation.memberCount} üye` : (conversation.otherUser?.subtitle ?? "")}
                </p>

                {isGroup &&
                    (editingDescription ? (
                        <div className="flex w-full flex-col gap-2">
                            <textarea
                                autoFocus
                                value={description}
                                maxLength={500}
                                rows={3}
                                onChange={(event) => setDescription(event.target.value)}
                                placeholder="Grubun amacı, kuralları…"
                                className="w-full resize-none rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40"
                            />
                            <div className="flex justify-end gap-2">
                                <Button variant="outline" size="sm" onClick={() => setEditingDescription(false)}>
                                    Vazgeç
                                </Button>
                                <Button
                                    size="sm"
                                    disabled={busy}
                                    onClick={() =>
                                        run(
                                            () => updateGroup(conversation.id, { description: description.trim() || null }),
                                            () => setEditingDescription(false),
                                        )
                                    }
                                >
                                    Kaydet
                                </Button>
                            </div>
                        </div>
                    ) : conversation.description ? (
                        <p className="w-full rounded-lg bg-muted/60 px-3 py-2 text-left text-sm whitespace-pre-wrap">
                            {conversation.description}
                            {isAdmin && (
                                <button
                                    type="button"
                                    onClick={() => setEditingDescription(true)}
                                    className="ml-2 text-xs font-medium text-primary hover:underline"
                                >
                                    Düzenle
                                </button>
                            )}
                        </p>
                    ) : (
                        isAdmin && (
                            <button
                                type="button"
                                onClick={() => setEditingDescription(true)}
                                className="text-sm font-medium text-primary hover:underline"
                            >
                                Grup açıklaması ekle
                            </button>
                        )
                    ))}
            </div>

            {/* Kişiye özel ayarlar */}
            <div className="flex flex-col border-b border-border px-2 py-2">
                <SettingRow
                    icon={<BellOff className="size-4" />}
                    label="Sessize al"
                    hint="Bu sohbetin mesajları menüdeki sayıya ve zile eklenmez."
                    checked={conversation.muted}
                    disabled={busy}
                    onChange={(value) => run(() => updateConversationSettings(conversation.id, { muted: value }))}
                />
                <SettingRow
                    icon={<Pin className="size-4" />}
                    label="Sohbeti sabitle"
                    hint="Sohbet listenin en üstünde durur."
                    checked={conversation.pinned}
                    disabled={busy}
                    onChange={(value) => run(() => updateConversationSettings(conversation.id, { pinned: value }))}
                />
            </div>

            {/* Medya ve belgeler */}
            <div className="border-b border-border px-5 py-3">
                <div className="mb-2 flex items-center gap-1">
                    {(
                        [
                            ["media", `Medya (${mediaItems.length})`],
                            ["docs", `Belgeler (${docItems.length})`],
                        ] as const
                    ).map(([id, label]) => (
                        <button
                            key={id}
                            type="button"
                            onClick={() => setMediaTab(id)}
                            className={cn(
                                "rounded-full px-3 py-1 text-xs font-medium",
                                mediaTab === id ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground",
                            )}
                        >
                            {label}
                        </button>
                    ))}
                </div>
                {media === null ? (
                    <p className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
                        <Loader2 className="size-3.5 animate-spin" /> Yükleniyor
                    </p>
                ) : mediaTab === "media" ? (
                    mediaItems.length === 0 ? (
                        <p className="py-2 text-xs text-muted-foreground">Paylaşılan fotoğraf ya da video yok.</p>
                    ) : (
                        <div className="grid max-h-56 grid-cols-4 gap-1 overflow-y-auto">
                            {mediaItems.map((item) => {
                                const images = mediaItems.filter((entry) => entry.attachment.isImage).map((entry) => entry.attachment);
                                return item.attachment.isImage ? (
                                    <button
                                        key={item.attachment.id}
                                        type="button"
                                        onClick={() =>
                                            setViewer({ images, index: images.findIndex((image) => image.id === item.attachment.id) })
                                        }
                                        className="aspect-square overflow-hidden rounded-md bg-muted"
                                        title={`${item.senderName ?? ""} · ${formatListTime(item.createdAt)}`}
                                    >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img src={chatFileUrl(item.attachment)} alt="" loading="lazy" className="size-full object-cover" />
                                    </button>
                                ) : (
                                    <a
                                        key={item.attachment.id}
                                        href={chatFileUrl(item.attachment)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="flex aspect-square items-center justify-center rounded-md bg-black text-[10px] font-medium text-white"
                                    >
                                        Video
                                    </a>
                                );
                            })}
                        </div>
                    )
                ) : docItems.length === 0 ? (
                    <p className="py-2 text-xs text-muted-foreground">Paylaşılan belge yok.</p>
                ) : (
                    <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto">
                        {docItems.map((item) => {
                            const Icon = fileIcon(item.attachment.fileName);
                            return (
                                <li key={item.attachment.id}>
                                    <a
                                        href={chatFileUrl(item.attachment, !item.attachment.inline)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted"
                                    >
                                        <Icon className="size-4 shrink-0 text-muted-foreground" />
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate text-xs font-medium">{item.attachment.fileName}</span>
                                            <span className="block text-[11px] text-muted-foreground">
                                                {formatFileSize(item.attachment.size)} · {item.senderName ?? ""} · {formatListTime(item.createdAt)}
                                            </span>
                                        </span>
                                        <Download className="size-3.5 shrink-0 text-muted-foreground" />
                                    </a>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>

            {viewer && <ImageViewer images={viewer.images} startIndex={viewer.index} onClose={() => setViewer(null)} />}

            {error && <p className="mx-4 mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

            {isGroup && (
            <>
            <div className="flex items-center justify-between px-5 pt-4 pb-1">
                <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Üyeler</span>
                {isAdmin && (
                    <Button variant="ghost" size="sm" onClick={() => setView("add")}>
                        <UserPlus /> Kişi ekle
                    </Button>
                )}
            </div>
            <ul className="px-2 pb-2">
                {conversation.members.map((member) => {
                    const isMe = member.id === currentUserId;
                    return (
                        <li key={member.id} className="group flex items-center gap-3 rounded-lg px-3 py-2 hover:bg-muted/60">
                            <PersonAvatar
                                person={{ id: member.id, firstName: member.firstName, lastName: member.lastName }}
                                className="size-9 text-xs"
                            />
                            <span className="min-w-0 flex-1">
                                <span className="flex items-center gap-1.5 text-sm font-medium">
                                    <span className="truncate">{isMe ? `${member.fullName} (Siz)` : member.fullName}</span>
                                    {member.isAdmin && (
                                        <span className="shrink-0 rounded-full bg-primary/10 px-1.5 py-px text-[10px] font-semibold text-primary">
                                            Yönetici
                                        </span>
                                    )}
                                    {!member.isActive && (
                                        <span className="shrink-0 rounded-full bg-muted px-1.5 py-px text-[10px] font-medium text-muted-foreground">
                                            Pasif
                                        </span>
                                    )}
                                </span>
                                {member.subtitle && (
                                    <span className="block truncate text-xs text-muted-foreground">{member.subtitle}</span>
                                )}
                            </span>
                            {isAdmin && !isMe && (
                                <span className="flex shrink-0 gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                                    <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        disabled={busy}
                                        title={member.isAdmin ? "Yöneticilikten al" : "Yönetici yap"}
                                        aria-label={member.isAdmin ? "Yöneticilikten al" : "Yönetici yap"}
                                        onClick={() => run(() => setGroupAdmin(conversation.id, member.id, !member.isAdmin))}
                                    >
                                        {member.isAdmin ? <ShieldOff /> : <Crown />}
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        disabled={busy}
                                        title="Gruptan çıkar"
                                        aria-label="Gruptan çıkar"
                                        className="text-destructive hover:text-destructive"
                                        onClick={() =>
                                            setConfirm({ kind: "remove", memberId: member.id, memberName: member.fullName })
                                        }
                                    >
                                        <UserMinus />
                                    </Button>
                                </span>
                            )}
                        </li>
                    );
                })}
            </ul>

            <div className="mt-auto border-t border-border px-5 py-3">
                <Button
                    variant="destructive"
                    className="w-full"
                    disabled={busy}
                    onClick={() => setConfirm({ kind: "leave" })}
                >
                    <LogOut /> Gruptan ayrıl
                </Button>
            </div>
            </>
            )}

            <ConfirmDialog
                open={confirm !== null}
                title={confirm?.kind === "leave" ? "Gruptan ayrıl" : "Gruptan çıkar"}
                confirmLabel={confirm?.kind === "leave" ? "Ayrıl" : "Çıkar"}
                isBusy={busy}
                onCancel={() => setConfirm(null)}
                onConfirm={() => {
                    const current = confirm;
                    setConfirm(null);
                    if (current?.kind === "leave") {
                        run(() => removeGroupMember(conversation.id, currentUserId), onLeft);
                    } else if (current?.kind === "remove") {
                        run(() => removeGroupMember(conversation.id, current.memberId));
                    }
                }}
            >
                {confirm?.kind === "leave"
                    ? `"${conversation.name}" grubundan ayrılacaksınız. Grubun mesajlarını artık göremezsiniz.`
                    : confirm?.kind === "remove"
                      ? `${confirm.memberName} gruptan çıkarılacak ve grubun mesajlarını artık göremeyecek.`
                      : null}
            </ConfirmDialog>
        </ChatModal>
    );
}

/** Açma/kapama satırı (sessize al, sabitle) */
function SettingRow({
    icon,
    label,
    hint,
    checked,
    disabled,
    onChange,
}: {
    icon: React.ReactNode;
    label: string;
    hint: string;
    checked: boolean;
    disabled?: boolean;
    onChange: (value: boolean) => void;
}) {
    return (
        <label className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 hover:bg-muted/60">
            <span className="text-muted-foreground">{icon}</span>
            <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{label}</span>
                <span className="block text-xs text-muted-foreground">{hint}</span>
            </span>
            <input
                type="checkbox"
                role="switch"
                checked={checked}
                disabled={disabled}
                onChange={(event) => onChange(event.target.checked)}
                className="size-4 accent-[var(--primary)]"
            />
        </label>
    );
}

/* ------------------------------------------------------------------ */
/* Mesajı ilet                                                          */
/* ------------------------------------------------------------------ */

export function ForwardDialog({
    message,
    currentConversationId,
    onClose,
    onDone,
}: {
    message: ChatMessage;
    currentConversationId: number;
    onClose: () => void;
    onDone: (count: number) => void;
}) {
    const [conversations, setConversations] = useState<ChatConversation[] | null>(null);
    const [selected, setSelected] = useState<Set<number>>(new Set());
    const [query, setQuery] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        fetchConversations()
            .then(setConversations)
            .catch(() => setConversations([]));
    }, []);

    const list = (conversations ?? []).filter(
        (item) =>
            item.id !== currentConversationId &&
            item.name.toLocaleLowerCase("tr-TR").includes(query.trim().toLocaleLowerCase("tr-TR")),
    );

    async function submit() {
        setBusy(true);
        setError(null);
        try {
            onDone(await forwardMessage(message.id, [...selected]));
        } catch (err) {
            setError(errorText(err));
            setBusy(false);
        }
    }

    return (
        <ChatModal
            title="Mesajı ilet"
            onClose={onClose}
            footer={
                <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">{selected.size} sohbet seçildi</span>
                    <Button onClick={submit} disabled={busy || selected.size === 0}>
                        {busy && <Loader2 className="animate-spin" />}
                        İlet
                    </Button>
                </div>
            }
        >
            {error && <p className="mx-4 mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
            <div className="px-4 pt-3 pb-2">
                <p className="mb-2 line-clamp-2 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
                    {message.body || message.attachments.map((file) => file.fileName).join(", ")}
                </p>
                <input
                    autoFocus
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Sohbet ara"
                    className={inputClass}
                />
            </div>
            <ul className="min-h-[200px] flex-1 overflow-y-auto px-2 pb-2">
                {conversations === null && (
                    <li className="flex justify-center py-8 text-muted-foreground">
                        <Loader2 className="size-4 animate-spin" />
                    </li>
                )}
                {conversations !== null && list.length === 0 && (
                    <li className="py-8 text-center text-sm text-muted-foreground">Sohbet bulunamadı.</li>
                )}
                {list.map((item) => {
                    const isSelected = selected.has(item.id);
                    return (
                        <li key={item.id}>
                            <button
                                type="button"
                                onClick={() =>
                                    setSelected((current) => {
                                        const next = new Set(current);
                                        if (next.has(item.id)) next.delete(item.id);
                                        else next.add(item.id);
                                        return next;
                                    })
                                }
                                className={cn(
                                    "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-muted",
                                    isSelected && "bg-primary/10 hover:bg-primary/15",
                                )}
                            >
                                <ConversationAvatar conversation={item} className="size-9 text-xs" />
                                <span className="min-w-0 flex-1 truncate text-sm font-medium">{item.name}</span>
                                <input type="checkbox" readOnly checked={isSelected} className="size-4 accent-[var(--primary)]" tabIndex={-1} />
                            </button>
                        </li>
                    );
                })}
            </ul>
        </ChatModal>
    );
}

/* ------------------------------------------------------------------ */
/* Mesaj bilgisi: kim okudu, kim okumadı                                 */
/* ------------------------------------------------------------------ */

export function MessageInfoDialog({
    message,
    members,
    readState,
    currentUserId,
    onClose,
}: {
    message: ChatMessage;
    members: ChatMember[];
    readState: Map<number, number>;
    currentUserId: number;
    onClose: () => void;
}) {
    const others = members.filter((member) => member.id !== currentUserId);
    const readers = others.filter((member) => (readState.get(member.id) ?? 0) >= message.id);
    const waiting = others.filter((member) => (readState.get(member.id) ?? 0) < message.id);

    const section = (title: string, list: ChatMember[], empty: string) => (
        <div className="px-5 py-3">
            <p className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {title} ({list.length})
            </p>
            {list.length === 0 ? (
                <p className="text-sm text-muted-foreground">{empty}</p>
            ) : (
                <ul className="flex flex-col gap-1">
                    {list.map((member) => (
                        <li key={member.id} className="flex items-center gap-2.5 py-1">
                            <PersonAvatar
                                person={{ id: member.id, firstName: member.firstName, lastName: member.lastName }}
                                className="size-8 text-xs"
                                zoomable={false}
                            />
                            <span className="text-sm">{member.fullName}</span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );

    return (
        <ChatModal title="Mesaj bilgisi" onClose={onClose}>
            <div className="border-b border-border px-5 py-3">
                <p className="line-clamp-3 rounded-lg bg-muted px-3 py-2 text-sm">
                    {message.body || message.attachments.map((file) => file.fileName).join(", ")}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">{formatListTime(message.createdAt)} gönderildi</p>
            </div>
            {section("Okudu", readers, "Henüz kimse okumadı.")}
            {section("Henüz okumadı", waiting, "Herkes okudu.")}
        </ChatModal>
    );
}
