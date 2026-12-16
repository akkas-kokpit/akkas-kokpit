"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Loader2, Search, Users, X } from "lucide-react";

import { PersonAvatar } from "@/components/person-avatar";
import { Button } from "@/components/ui/button";
import { chatPhotoUrl, type ChatConversation, type ChatPerson } from "@/lib/chat";
import { cn } from "@/lib/utils";

/** Türkçe harfleri ve büyük/küçük harfi yok sayan arama */
export function normalizeSearch(text: string): string {
    return text
        .toLocaleLowerCase("tr-TR")
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/ı/g, "i");
}

/** Sohbetin avatarı: birebirde kişinin fotoğrafı, grupta baş harfler */
export function ConversationAvatar({
    conversation,
    className,
}: {
    conversation: Pick<ChatConversation, "type" | "name" | "otherUser" | "photoPath">;
    className?: string;
}) {
    if (conversation.type === "GROUP" && conversation.photoPath) {
        return (
            // eslint-disable-next-line @next/next/no-img-element
            <img
                src={chatPhotoUrl(conversation.photoPath)}
                alt=""
                className={cn("size-10 shrink-0 rounded-full object-cover", className)}
            />
        );
    }
    if (conversation.type === "DIRECT" && conversation.otherUser) {
        const person = conversation.otherUser;
        return (
            <PersonAvatar
                person={{ id: person.id, firstName: person.firstName, lastName: person.lastName }}
                className={cn("size-10 text-sm", className)}
                zoomable={false}
            />
        );
    }
    // Fotoğrafı olmayan grup: baş harf yerine grup simgesi (kişiyle karışmasın)
    return (
        <span
            aria-hidden
            className={cn(
                "flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary",
                className,
            )}
        >
            <Users className="size-[45%]" />
        </span>
    );
}

/** Ortada açılan pencere (yeni sohbet, grup bilgisi) */
export function ChatModal({
    title,
    onClose,
    children,
    footer,
}: {
    title: string;
    onClose: () => void;
    children: React.ReactNode;
    footer?: React.ReactNode;
}) {
    useEffect(() => {
        function onKey(event: KeyboardEvent) {
            // Üstte açık bir onay kutusu varsa Esc yalnızca onu kapatır
            if (event.key === "Escape" && !document.querySelector("dialog[open]")) onClose();
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onClose]);

    return (
        <div role="dialog" aria-modal aria-label={title} className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6">
            <div aria-hidden className="fixed inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
            <div className="relative flex max-h-[min(720px,calc(100dvh-24px))] w-full max-w-md flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl">
                <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
                    <h2 className="text-base font-semibold">{title}</h2>
                    <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Kapat">
                        <X />
                    </Button>
                </header>
                <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{children}</div>
                {footer && <footer className="border-t border-border px-5 py-3">{footer}</footer>}
            </div>
        </div>
    );
}

/**
 * Kişi seçici. single: tıklanan kişi hemen seçilir (birebir mesaj).
 * multiple: kutucuklarla birden fazla kişi seçilir (grup kurma, kişi ekleme).
 */
export function PeoplePicker({
    people,
    loading,
    exclude,
    mode,
    selected,
    onToggle,
    onSetMany,
    onPick,
    autoFocus = true,
}: {
    /** Çoklu seçimde "Tümünü seç / Seçimi kaldır" (aramaya uyan kişilere uygulanır) */
    onSetMany?: (people: ChatPerson[], selected: boolean) => void;
    people: ChatPerson[] | null;
    loading: boolean;
    exclude?: Set<number>;
    mode: "single" | "multiple";
    selected?: Set<number>;
    onToggle?: (person: ChatPerson) => void;
    onPick?: (person: ChatPerson) => void;
    autoFocus?: boolean;
}) {
    const [query, setQuery] = useState("");
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (autoFocus) inputRef.current?.focus();
    }, [autoFocus]);

    const filtered = useMemo(() => {
        const list = (people ?? []).filter((person) => !exclude?.has(person.id));
        const term = normalizeSearch(query.trim());
        if (!term) return list;
        return list.filter((person) =>
            normalizeSearch(`${person.fullName} ${person.subtitle ?? ""}`).includes(term),
        );
    }, [people, exclude, query]);

    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="px-4 pt-3 pb-2">
                <label className="relative block">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                    <input
                        ref={inputRef}
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="Kişi ara"
                        className="h-9 w-full rounded-lg border border-input bg-background pr-3 pl-8 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40"
                    />
                </label>
            </div>
            {mode === "multiple" && onSetMany && !loading && filtered.length > 0 && (() => {
                const allSelected = filtered.every((person) => selected?.has(person.id));
                return (
                    <div className="flex items-center justify-between px-4 pb-1.5 text-xs">
                        <span className="text-muted-foreground">
                            {query.trim() ? `${filtered.length} kişi bulundu` : `${filtered.length} kişi`}
                        </span>
                        <button
                            type="button"
                            onClick={() => onSetMany(filtered, !allSelected)}
                            className="font-semibold text-primary hover:underline"
                        >
                            {allSelected ? "Seçimi kaldır" : query.trim() ? "Bulunanların tümünü seç" : "Tümünü seç"}
                        </button>
                    </div>
                );
            })()}
            <ul className="min-h-[200px] flex-1 overflow-y-auto px-2 pb-2">
                {loading && (
                    <li className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                        <Loader2 className="size-4 animate-spin" /> Kişiler yükleniyor
                    </li>
                )}
                {!loading && filtered.length === 0 && (
                    <li className="py-8 text-center text-sm text-muted-foreground">Kişi bulunamadı.</li>
                )}
                {filtered.map((person) => {
                    const isSelected = selected?.has(person.id) ?? false;
                    return (
                        <li key={person.id}>
                            <button
                                type="button"
                                onClick={() => (mode === "single" ? onPick?.(person) : onToggle?.(person))}
                                className={cn(
                                    "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted",
                                    isSelected && "bg-primary/10 hover:bg-primary/15",
                                )}
                            >
                                <PersonAvatar
                                    person={{ id: person.id, firstName: person.firstName, lastName: person.lastName }}
                                    className="size-9 text-xs"
                                    zoomable={false}
                                />
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-medium">{person.fullName}</span>
                                    {person.subtitle && (
                                        <span className="block truncate text-xs text-muted-foreground">{person.subtitle}</span>
                                    )}
                                </span>
                                {mode === "multiple" && (
                                    <span
                                        aria-hidden
                                        className={cn(
                                            "flex size-5 shrink-0 items-center justify-center rounded-md border border-input",
                                            isSelected && "border-primary bg-primary text-primary-foreground",
                                        )}
                                    >
                                        {isSelected && <Check className="size-3.5" />}
                                    </span>
                                )}
                            </button>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

/** Seçilen kişiler: küçük etiketler, çarpıyla çıkarılır */
export function SelectedChips({ people, onRemove }: { people: ChatPerson[]; onRemove: (person: ChatPerson) => void }) {
    if (people.length === 0) return null;
    return (
        <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto px-4 pt-1">
            {people.map((person) => (
                <span
                    key={person.id}
                    className="inline-flex items-center gap-1 rounded-full bg-primary/10 py-0.5 pr-1 pl-2.5 text-xs font-medium text-primary"
                >
                    {person.fullName}
                    <button
                        type="button"
                        onClick={() => onRemove(person)}
                        className="rounded-full p-0.5 hover:bg-primary/20"
                        aria-label={`${person.fullName} kişisini çıkar`}
                    >
                        <X className="size-3" />
                    </button>
                </span>
            ))}
        </div>
    );
}
