"use client";

import { useMemo, useState } from "react";
import { Crown, Loader2, LogOut, Pencil, ShieldOff, UserMinus, UserPlus } from "lucide-react";

import { PersonAvatar } from "@/components/person-avatar";
import { Button } from "@/components/ui/button";
import {
    addGroupMembers,
    createGroup,
    openDirectConversation,
    removeGroupMember,
    renameGroup,
    setGroupAdmin,
    type ChatConversationDetail,
    type ChatPerson,
} from "@/lib/chat";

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
}: {
    mode: "direct" | "group";
    people: ChatPerson[] | null;
    peopleLoading: boolean;
    onClose: () => void;
    onOpened: (conversation: ChatConversationDetail) => void;
}) {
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

    if (mode === "direct") {
        return (
            <ChatModal title="Yeni mesaj" onClose={onClose}>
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
                />
            </ChatModal>
        );
    }

    return (
        <ChatModal title="Grup bilgisi" onClose={onClose}>
            <div className="flex flex-col items-center gap-2 border-b border-border px-5 py-5 text-center">
                <ConversationAvatar conversation={conversation} className="size-16 text-xl" />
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
                <p className="text-sm text-muted-foreground">{conversation.memberCount} üye</p>
            </div>

            {error && <p className="mx-4 mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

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
