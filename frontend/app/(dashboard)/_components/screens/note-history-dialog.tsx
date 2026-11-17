"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
    History,
    Loader2,
    MessageSquarePlus,
    Trash2,
    X,
} from "lucide-react";

import { Button } from "@/components/ui/button";

import { fullName } from "@/lib/assignments";
import {
    fetchVehicleNoteHistory,
    formatClock,
    updateDailyManagerNote,
    type NoteHistoryItem,
} from "@/lib/daily-reports";
import { cn } from "@/lib/utils";

/** Geçmişi gösterilecek araç (rapordaki ve atamalardaki araç tipine uyar) */
type HistoryVehicle = {
    id: number;
    plate: string;
    brandModel: string;
    usageType?: string | null;
};

/** "2026-06-19" → "19.06" */
function shortDate(date: string) {
    return `${date.slice(8, 10)}.${date.slice(5, 7)}`;
}

/**
 * Not geçmişi ikonu. Tıklayınca aracın tüm yönetici notları açılır.
 * Düzenleme yetkisi olmayanlar ve geçmiş günlere bakanlar da görebilir.
 */
export function NoteHistoryButton({
    vehicle,
    className,
}: {
    vehicle: HistoryVehicle;
    className?: string;
}) {
    const [isOpen, setIsOpen] = useState(false);

    return (
        <>
            <button
                type="button"
                aria-label={`${vehicle.plate} not geçmişi`}
                title="Not geçmişi"
                onClick={() => setIsOpen(true)}
                className={cn(
                    "shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground",
                    className,
                )}
            >
                <History className="size-3.5" aria-hidden />
            </button>
            {isOpen && (
                <NoteHistoryDialog vehicle={vehicle} onClose={() => setIsOpen(false)} />
            )}
        </>
    );
}

/**
 * Yeni not ikonu (atamalar ekranı için).
 * Kaydedince günlük rapordaki notla aynı yere yazılır:
 * sabit araçta atamanın notu, değişken araçta o günün notu.
 * Eski not silinmez, not geçmişine iner.
 */
export function NoteEditButton({
    assignmentId,
    date,
    vehicle,
    personName,
    currentNote,
    onSaved,
    className,
}: {
    assignmentId: number;
    /** Notun kaydedileceği gün (YYYY-MM-DD) */
    date: string;
    vehicle: HistoryVehicle;
    personName: string;
    currentNote: string | null;
    onSaved: () => void;
    className?: string;
}) {
    const [isOpen, setIsOpen] = useState(false);

    return (
        <>
            <button
                type="button"
                aria-label={`${vehicle.plate} için yeni not ekle`}
                title="Yeni not ekle"
                onClick={() => setIsOpen(true)}
                className={cn(
                    "shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground",
                    className,
                )}
            >
                <MessageSquarePlus className="size-3.5" aria-hidden />
            </button>
            {isOpen && (
                <NoteEditDialog
                    assignmentId={assignmentId}
                    date={date}
                    vehicle={vehicle}
                    personName={personName}
                    currentNote={currentNote ?? ""}
                    onClose={() => setIsOpen(false)}
                    onSaved={() => {
                        setIsOpen(false);
                        onSaved();
                    }}
                />
            )}
        </>
    );
}

function NoteEditDialog({
    assignmentId,
    date,
    vehicle,
    personName,
    currentNote,
    onClose,
    onSaved,
}: {
    assignmentId: number;
    date: string;
    vehicle: HistoryVehicle;
    personName: string;
    currentNote: string;
    onClose: () => void;
    onSaved: () => void;
}) {
    // Kutu boş açılır: yazılan her not yeni nottur, şu anki not geçmişe iner
    const [value, setValue] = useState("");
    const [isSaving, setIsSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const isFixed = vehicle.usageType === "FIXED";

    async function save(next: string) {
        if (isSaving) return;
        setIsSaving(true);
        setError(null);
        try {
            await updateDailyManagerNote(assignmentId, date, next.trim());
            onSaved();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Not kaydedilemedi.");
            setIsSaving(false);
        }
    }

    function close() {
        if (!isSaving) onClose();
    }

    return createPortal(
        <div
            className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-4"
            role="presentation"
            onClick={(event) => event.stopPropagation()}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="note-edit-title"
                onKeyDown={(event) => {
                    if (event.key === "Escape") {
                        event.stopPropagation();
                        close();
                    }
                }}
                className="w-full max-w-lg rounded-xl border border-border bg-card p-5 shadow-xl"
            >
                <div className="mb-4 flex items-start justify-between gap-3">
                    <div>
                        <h2 id="note-edit-title" className="text-lg font-semibold">
                            Yeni not
                        </h2>
                        <p className="mt-1 text-xs text-muted-foreground">
                            {personName} · {vehicle.plate}
                        </p>
                    </div>
                    <button
                        type="button"
                        aria-label="Kapat"
                        disabled={isSaving}
                        onClick={close}
                        className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary disabled:opacity-50"
                    >
                        <X className="size-4" aria-hidden />
                    </button>
                </div>

                {currentNote.trim() ? (
                    <div className="mb-3 rounded-lg border border-border bg-muted/50 px-3 py-2">
                        <p className="text-[11px] font-medium text-muted-foreground">
                            Şu anki not
                        </p>
                        <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-muted-foreground">
                            {currentNote.trim()}
                        </p>
                    </div>
                ) : null}

                <label
                    htmlFor="assignment-manager-note"
                    className="mb-2 block text-sm font-medium"
                >
                    Yeni not
                </label>
                <p className="-mt-1 mb-2 text-xs text-muted-foreground">
                    {currentNote.trim() ? "Kaydedince şu anki not geçmişe iner. " : ""}
                    {isFixed
                        ? "Yeni not girilene kadar her gün bu not görünür."
                        : "Not seçilen güne ait olur."}
                </p>
                <textarea
                    id="assignment-manager-note"
                    autoFocus
                    rows={4}
                    maxLength={500}
                    value={value}
                    disabled={isSaving}
                    onChange={(event) => setValue(event.target.value)}
                    placeholder="Yeni notu yazın..."
                    className="w-full resize-y rounded-lg border border-input bg-background p-3 text-sm outline-none focus:ring-2 focus:ring-ring disabled:opacity-50"
                />
                <p className="mt-1 text-right text-xs text-muted-foreground">
                    {value.length}/500
                </p>
                {error && (
                    <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">
                        {error}
                    </p>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        disabled={isSaving || !currentNote.trim()}
                        onClick={() => void save("")}
                        className="gap-2 text-red-600 dark:text-red-400"
                    >
                        <Trash2 className="size-4" aria-hidden />
                        Notu kaldır
                    </Button>
                    <div className="flex gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            disabled={isSaving}
                            onClick={close}
                        >
                            Vazgeç
                        </Button>
                        <Button
                            type="button"
                            disabled={
                                isSaving ||
                                !value.trim() ||
                                value.trim() === currentNote.trim()
                            }
                            onClick={() => void save(value)}
                        >
                            {isSaving ? "Kaydediliyor..." : "Kaydet"}
                        </Button>
                    </div>
                </div>
            </div>
        </div>,
        document.body,
    );
}

/** Aracın tüm yönetici notları: en yeni üstte, güncel not işaretli */
function NoteHistoryDialog({
    vehicle,
    onClose,
}: {
    vehicle: HistoryVehicle;
    onClose: () => void;
}) {
    const [items, setItems] = useState<NoteHistoryItem[] | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let active = true;
        fetchVehicleNoteHistory(vehicle.id)
            .then((result) => {
                if (active) setItems(result);
            })
            .catch((err) => {
                if (active) {
                    setError(
                        err instanceof Error ? err.message : "Not geçmişi yüklenemedi.",
                    );
                }
            });
        return () => {
            active = false;
        };
    }, [vehicle.id]);

    const isPool = vehicle.usageType === "POOL";

    return createPortal(
        <div
            className="fixed inset-0 z-[110] flex items-center justify-center bg-black/50 p-4"
            role="presentation"
            onClick={(event) => {
                // Pencerenin içine tıklamak alttaki satırı / paneli tetiklemesin
                event.stopPropagation();
                if (event.target === event.currentTarget) onClose();
            }}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="note-history-title"
                onKeyDown={(event) => {
                    if (event.key === "Escape") {
                        // Sadece bu pencere kapansın, arkadaki detay paneli açık kalsın
                        event.stopPropagation();
                        onClose();
                    }
                }}
                className="w-full max-w-lg rounded-xl border border-border bg-card p-5 shadow-xl"
            >
                <div className="mb-3 flex items-start justify-between gap-3">
                    <div>
                        <h2 id="note-history-title" className="text-lg font-semibold">
                            Not geçmişi
                        </h2>
                        <p className="mt-1 text-xs text-muted-foreground">
                            {vehicle.plate} · {vehicle.brandModel}
                        </p>
                    </div>
                    <button
                        type="button"
                        aria-label="Kapat"
                        autoFocus
                        onClick={onClose}
                        className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary"
                    >
                        <X className="size-4" aria-hidden />
                    </button>
                </div>

                {error ? (
                    <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                        {error}
                    </p>
                ) : items === null ? (
                    <p className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Loader2 className="size-4 animate-spin" aria-hidden />
                        Yükleniyor...
                    </p>
                ) : items.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">
                        Bu araca henüz not girilmemiş.
                    </p>
                ) : (
                    <ol className="max-h-[60vh] divide-y divide-secondary overflow-y-auto">
                        {items.map((item) => (
                            <li key={item.id} className="flex gap-3 py-2.5 text-[13px]">
                                <span className="w-11 shrink-0 pt-px font-mono text-xs text-muted-foreground">
                                    {shortDate(item.reportDate)}
                                </span>
                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                        <span className="font-medium">
                                            {fullName(item.assignment.user)}
                                        </span>
                                        {isPool && (
                                            <span className="font-mono text-xs text-muted-foreground">
                                                {formatClock(item.assignment.startedAt)}–
                                                {item.assignment.endedAt
                                                    ? formatClock(item.assignment.endedAt)
                                                    : "…"}
                                            </span>
                                        )}
                                        {item.isCurrent && (
                                            <span className="rounded bg-emerald-100 px-1.5 text-[11px] leading-[18px] text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                                                güncel
                                            </span>
                                        )}
                                    </div>
                                    <p
                                        className={cn(
                                            "break-words leading-snug whitespace-pre-wrap",
                                            !item.isCurrent && "text-muted-foreground",
                                        )}
                                    >
                                        {item.action === "CLEARED" ? (
                                            <span className="text-subtle italic">Not silindi</span>
                                        ) : (
                                            item.note
                                        )}
                                    </p>
                                    <p className="text-[11px] text-subtle">
                                        Yazan: {fullName(item.actor)} · {formatClock(item.at)}
                                    </p>
                                </div>
                            </li>
                        ))}
                    </ol>
                )}
            </div>
        </div>,
        document.body,
    );
}