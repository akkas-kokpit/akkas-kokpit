"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { CircleAlert, Wrench, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { createServiceHold, todayInIstanbul } from "@/lib/assignments";
import { addDays } from "@/lib/daily-entries";
import { cn } from "@/lib/utils";
import type { Vehicle } from "@/lib/vehicles";

/** Servise alma penceresindeki hazır açıklamalar */
const SERVICE_REASONS = [
    "Tamirde",
    "Periyodik bakımda",
    "Kaza sonrası serviste",
    "Muayenede",
    "Lastik değişiminde",
];

interface ServiceHoldDialogProps {
    vehicle: Vehicle;
    onClose: () => void;
    onSaved: (message: string) => void | Promise<void>;
}

/**
 * Kimseye atanmamış aracı servise alır (tamir, bakım, muayene).
 * Araç dönüş gününe kadar (ya da "Servisten döndü" denene kadar) atanamaz.
 */
export function ServiceHoldDialog({
    vehicle,
    onClose,
    onSaved,
}: ServiceHoldDialogProps) {
    const tomorrow = addDays(todayInIstanbul(), 1);
    const [reason, setReason] = useState("Tamirde");
    /** Dönüş tarihi belli değilse araç "Servisten döndü" denene kadar kilitli kalır */
    const [dateUnknown, setDateUnknown] = useState(true);
    const [returnDate, setReturnDate] = useState(tomorrow);
    const [error, setError] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);

    const dateValid = dateUnknown || (!!returnDate && returnDate >= tomorrow);

    async function save() {
        if (!dateValid) return;
        setIsSaving(true);
        setError(null);
        try {
            await createServiceHold({
                vehicleId: vehicle.id,
                expectedReturnDate: dateUnknown ? null : returnDate,
                reason: reason.trim() || null,
            });
            await onSaved(`${vehicle.plate} servise alındı, dönene kadar atanamaz.`);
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
                aria-label={`${vehicle.plate} servise al`}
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

                <div className="flex items-start gap-2 pr-8">
                    <Wrench className="mt-0.5 size-4 shrink-0 text-red-600" aria-hidden />
                    <div className="flex flex-col gap-0.5">
                        <p className="font-semibold">{vehicle.plate} servise alınsın mı?</p>
                        <p className="text-[13px] text-muted-foreground">
                            Araç dönene kadar kilitlenir, kimseye atanamaz.
                        </p>
                    </div>
                </div>

                <div className="flex flex-col gap-1.5">
                    <label htmlFor="service-reason" className="text-[13px] font-medium">
                        Açıklama
                    </label>
                    <input
                        id="service-reason"
                        type="text"
                        value={reason}
                        maxLength={200}
                        onChange={(e) => setReason(e.target.value)}
                        placeholder="Araç neden serviste?"
                        className="h-9 rounded-lg border border-input bg-background px-3 text-sm placeholder:text-subtle"
                    />
                    <div className="flex flex-wrap gap-1.5">
                        {SERVICE_REASONS.map((option) => (
                            <button
                                key={option}
                                type="button"
                                onClick={() => setReason(option)}
                                aria-pressed={reason === option}
                                className={cn(
                                    "h-6.5 rounded-full border px-2.5 text-xs transition-colors",
                                    reason === option
                                        ? "border-foreground bg-accent text-foreground"
                                        : "border-input text-muted-foreground hover:text-foreground",
                                )}
                            >
                                {option}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="flex flex-col gap-1.5">
                    <span className="text-[13px] font-medium">Ne zaman dönecek?</span>
                    <label className="flex cursor-pointer items-center gap-2 text-[13px]">
                        <input
                            type="checkbox"
                            checked={dateUnknown}
                            onChange={(e) => setDateUnknown(e.target.checked)}
                            className="size-4 accent-[var(--primary)]"
                        />
                        Belli değil
                    </label>
                    {!dateUnknown && (
                        <>
                            <input
                                type="date"
                                aria-label="Servisten dönüş günü"
                                min={tomorrow}
                                value={returnDate}
                                onChange={(e) => setReturnDate(e.target.value)}
                                className="h-9 rounded-lg border border-input bg-background px-2.5 text-sm [color-scheme:dark]"
                            />
                            <span className="text-xs text-subtle">
                                Araç o gün 08:00&apos;de kendiliğinden atanabilir olur.
                            </span>
                        </>
                    )}
                    {dateUnknown && (
                        <span className="text-xs text-subtle">
                            Araç, kartta &quot;Servisten döndü&quot;ye basılana kadar kilitli kalır.
                        </span>
                    )}
                </div>

                {error && (
                    <p role="alert" className="flex items-start gap-2 text-[13px] text-warning">
                        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                        {error}
                    </p>
                )}

                <div className="flex justify-end gap-2 border-t border-border pt-3">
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
                        className="h-8 bg-red-600 font-semibold text-white hover:bg-red-700 dark:bg-red-500 dark:hover:bg-red-600"
                    >
                        {isSaving ? "Kaydediliyor..." : "Servise al"}
                    </Button>
                </div>
            </div>
        </div>,
        document.body,
    );
}