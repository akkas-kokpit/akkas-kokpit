"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { CircleAlert, Undo2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
    fullName,
    splitIso,
    todayInIstanbul,
    updateReturnHold,
    type Assignment,
} from "@/lib/assignments";
import { addDays } from "@/lib/daily-entries";
import { cn } from "@/lib/utils";

import { withDative } from "./day-availability";

/** Hazır açıklamalar: tamir / bakım seçilince araç kullanılamaz işaretlenir */
export const RETURN_REASONS: { label: string; unavailable: boolean }[] = [
    { label: "Tamirde", unavailable: true },
    { label: "Periyodik bakımda", unavailable: true },
    { label: "Kaza sonrası serviste", unavailable: true },
    { label: "Muayenede", unavailable: true },
    { label: "İzinli", unavailable: false },
    { label: "Raporlu", unavailable: false },
];

/** Yazılan açıklama tamir / bakım gibiyse "araç kullanılamaz" kendiliğinden işaretlenir */
export function looksUnavailable(text: string): boolean {
    return /tamir|bakım|bakim|servis|muayene|kaza|arıza|ariza|lastik/i.test(text);
}

interface ReturnHoldDialogProps {
    /** Bekleyen sahibine dönüş kaydı */
    pendingReturn: Assignment;
    onClose: () => void;
    onSaved: (message: string) => void | Promise<void>;
    /** "Şimdi sahibine döndür" (onay toast'ı ekranda) */
    onReturnNow: (pendingReturn: Assignment) => void;
}

/**
 * Geçici geri alınmış aracın dönüşünü düzenler: dönüş günü, açıklama ve
 * "araç kullanılamaz" (tamir, bakım). Kutu işaretlenmeden geri alınmış aracı
 * sonradan "Tamirde" yapmak ya da tamir uzayınca dönüşü ertelemek için.
 */
export function ReturnHoldDialog({
    pendingReturn,
    onClose,
    onSaved,
    onReturnNow,
}: ReturnHoldDialogProps) {
    const tomorrow = addDays(todayInIstanbul(), 1);
    const [returnDate, setReturnDate] = useState(
        splitIso(pendingReturn.startedAt).date,
    );
    const [reason, setReason] = useState(pendingReturn.note ?? "");
    const [unavailable, setUnavailable] = useState(
        !!pendingReturn.vehicleUnavailable,
    );
    const [error, setError] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);

    const owner = fullName(pendingReturn.user);
    const dateValid =
        !!returnDate &&
        returnDate >= tomorrow &&
        returnDate <= addDays(todayInIstanbul(), 60);

    async function save() {
        if (!dateValid) return;
        setIsSaving(true);
        setError(null);
        try {
            await updateReturnHold(pendingReturn.id, {
                returnDate,
                reason: reason.trim() || null,
                vehicleUnavailable: unavailable,
            });
            await onSaved(
                unavailable
                    ? `${pendingReturn.vehicle.plate} dönüşe kadar kullanılamaz olarak işaretlendi.`
                    : `${pendingReturn.vehicle.plate} dönüş bilgisi güncellendi.`,
            );
        } catch (err) {
            setError(err instanceof Error ? err.message : "Kaydedilemedi.");
            setIsSaving(false);
        }
    }

    return createPortal(
        <div
            className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-4 animate-in fade-in"
            onKeyDown={(e) => e.key === "Escape" && !isSaving && onClose()}
        >
            <div
                role="dialog"
                aria-label={`${pendingReturn.vehicle.plate} dönüşü`}
                className="vehicle-compact-scale relative flex w-full max-w-[380px] md:max-w-[310px] flex-col gap-4 rounded-xl border border-border bg-popover p-4 text-sm shadow-lg"
            >
                <button
                    type="button"
                    onClick={onClose}
                    disabled={isSaving}
                    aria-label="Kapat"
                    className="absolute top-3 right-3 rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                    <X className="size-4" aria-hidden />
                </button>

                <div className="flex flex-col gap-0.5 pr-8">
                    <p className="font-semibold">{pendingReturn.vehicle.plate} geri alındı</p>
                    <p className="text-[13px] text-muted-foreground">
                        Dönüş gününde 08:00&apos;de {withDative(owner)} döner.
                    </p>
                </div>

                <div className="flex flex-col gap-1.5">
                    <label htmlFor="hold-date" className="text-[13px] font-medium">
                        Dönüş günü
                    </label>
                    <input
                        id="hold-date"
                        type="date"
                        min={tomorrow}
                        max={addDays(todayInIstanbul(), 60)}
                        value={returnDate}
                        onChange={(e) => setReturnDate(e.target.value)}
                        className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm [color-scheme:dark]"
                    />
                </div>

                <div className="flex flex-col gap-1.5">
                    <label htmlFor="hold-reason" className="text-[13px] font-medium">
                        Açıklama{" "}
                        <span className="font-normal text-subtle">(isteğe bağlı)</span>
                    </label>
                    <input
                        id="hold-reason"
                        type="text"
                        value={reason}
                        maxLength={200}
                        onChange={(e) => {
                            setReason(e.target.value);
                            if (looksUnavailable(e.target.value)) setUnavailable(true);
                        }}
                        placeholder="Araç neden geri alındı?"
                        className="h-9 rounded-lg border border-input bg-background px-3 text-sm placeholder:text-subtle"
                    />
                    <div className="flex flex-wrap gap-1.5">
                        {RETURN_REASONS.map((option) => (
                            <button
                                key={option.label}
                                type="button"
                                onClick={() => {
                                    const selected = reason === option.label;
                                    setReason(selected ? "" : option.label);
                                    setUnavailable(selected ? false : option.unavailable);
                                }}
                                aria-pressed={reason === option.label}
                                className={cn(
                                    "h-6.5 rounded-full border px-2.5 text-xs transition-colors",
                                    reason === option.label
                                        ? "border-foreground bg-accent text-foreground"
                                        : "border-input text-muted-foreground hover:text-foreground",
                                )}
                            >
                                {option.label}
                            </button>
                        ))}
                    </div>
                </div>

                <label className="flex cursor-pointer items-start gap-2 text-[13px] leading-snug">
                    <input
                        type="checkbox"
                        checked={unavailable}
                        onChange={(e) => setUnavailable(e.target.checked)}
                        className="mt-0.5 size-4 accent-[var(--primary)]"
                    />
                    <span className="flex flex-col">
                        <span className="font-medium">Araç bu sürede kullanılamaz</span>
                        <span className="text-xs text-muted-foreground">
                            Tamir, bakım, muayene. İşaretliyse dönüşe kadar kimseye atanamaz.
                        </span>
                    </span>
                </label>

                {error && (
                    <p role="alert" className="flex items-start gap-2 text-[13px] text-warning">
                        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                        {error}
                    </p>
                )}

                <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
                    <button
                        type="button"
                        onClick={() => onReturnNow(pendingReturn)}
                        disabled={isSaving}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-sky-300 bg-sky-50 px-2.5 text-xs font-semibold text-sky-700 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-300 dark:hover:bg-sky-900"
                    >
                        <Undo2 className="size-3.5" aria-hidden />
                        Şimdi sahibine döndür
                    </button>
                    <div className="flex gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={onClose}
                            disabled={isSaving}
                            className="h-8"
                        >
                            Vazgeç
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            onClick={save}
                            disabled={isSaving || !dateValid}
                            className="h-8 font-semibold"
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