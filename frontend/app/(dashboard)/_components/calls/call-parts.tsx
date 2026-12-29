"use client";

import { useEffect, useRef, useState } from "react";
import { PhoneForwarded, PhoneCall, CheckCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
    markCallbackDone,
    OUTCOME_SHORT,
    personName,
    callerTitle,
    type SwitchboardCall,
} from "@/lib/calls";
import { visitDateTime } from "@/lib/visitors";
import { cn } from "@/lib/utils";
import { formatPhone } from "@/lib/phone";

/** Sonuç rozeti. Geri dönüş yapıldıysa yeşil "Geri dönüldü" görünür. */
export function OutcomeBadge({ call, className }: { call: SwitchboardCall; className?: string }) {
    const done = call.outcome === "CALLBACK" && !!call.callbackAt;
    const callback = call.outcome === "CALLBACK";
    const Icon = done ? CheckCheck : callback ? PhoneCall : PhoneForwarded;
    return (
        <span
            className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap",
                done
                    ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                    : callback
                        ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                        : "bg-sky-500/12 text-sky-700 dark:text-sky-300",
                className,
            )}
        >
            <Icon className="size-3.5" aria-hidden />
            {done ? "Geri dönüldü" : OUTCOME_SHORT[call.outcome]}
        </span>
    );
}

/** Geri dönüşün kim tarafından, ne zaman yapıldığı */
export function CallbackInfo({ call }: { call: SwitchboardCall }) {
    if (!call.callbackAt) return null;
    return (
        <span className="mt-0.5 block text-[11px] text-muted-foreground">
            {visitDateTime(call.callbackAt)}
            {call.callbackBy && ` · ${personName(call.callbackBy)}`}
            {call.callbackNote && ` · ${call.callbackNote}`}
        </span>
    );
}

/**
 * "Geri döndüm" penceresi: isteğe bağlı kısa notla geri dönüşü kapatır.
 * call null ise kapalıdır.
 */
export function CallbackDialog({
    call,
    onClose,
    onDone,
    onError,
}: {
    call: SwitchboardCall | null;
    onClose: () => void;
    onDone: (call: SwitchboardCall) => void;
    onError: (message: string) => void;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    const [note, setNote] = useState("");
    const [isSaving, setIsSaving] = useState(false);
    const [triedSubmit, setTriedSubmit] = useState(false);

    useEffect(() => {
        const dialog = ref.current;
        if (!dialog) return;
        if (call && !dialog.open) {
            setNote("");
            setIsSaving(false);
            setTriedSubmit(false);
            dialog.showModal();
        }
        if (!call && dialog.open) dialog.close();
    }, [call]);

    async function confirm() {
        if (!call || isSaving) return;
        setTriedSubmit(true);
        // Geri dönüşte ne konuşulduğu zorunlu
        if (!note.trim()) return;
        setIsSaving(true);
        try {
            onDone(await markCallbackDone(call.id, note));
        } catch (err) {
            onError(err instanceof Error ? err.message : "Kaydedilemedi.");
        }
    }

    return (
        <dialog
            ref={ref}
            aria-labelledby="callback-dialog-title"
            onCancel={(event) => {
                event.preventDefault();
                onClose();
            }}
            onClick={(event) => {
                if (event.target === event.currentTarget) onClose();
            }}
            className="m-auto w-[min(440px,calc(100vw-32px))] md:max-w-[360px] rounded-xl border border-border bg-popover p-0 text-foreground shadow-xl backdrop:bg-black/40"
        >
            {call && (
                <>
                    <div className="flex flex-col gap-3 px-6 pt-6 pb-5">
                        <h2 id="callback-dialog-title" className="text-lg font-semibold">
                            Geri dönüldü olarak işaretle
                        </h2>
                        <p className="text-sm text-muted-foreground">
                            <span className="font-medium text-foreground">{callerTitle(call)}</span>
                            {call.callerPhone && call.callerName && ` · ${formatPhone(call.callerPhone)}`}
                            <span className="block">{visitDateTime(call.calledAt)} aramıştı.</span>
                        </p>
                        <label className="flex flex-col gap-1.5 text-sm font-medium">
                            <span>
                                Ne konuşuldu? <span className="text-destructive">*</span>
                            </span>
                            <textarea
                                rows={2}
                                maxLength={500}
                                value={note}
                                onChange={(e) => setNote(e.target.value)}
                                placeholder="Örn. arandı, yarın teklif gönderilecek"
                                aria-invalid={triedSubmit && !note.trim()}
                                className={cn(
                                    "resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm font-normal placeholder:text-subtle",
                                    triedSubmit && !note.trim() && "border-destructive",
                                )}
                            />
                            {triedSubmit && !note.trim() && (
                                <span className="text-xs font-normal text-destructive">
                                    Geri dönüşte ne konuşulduğunu yazın.
                                </span>
                            )}
                        </label>
                    </div>
                    <div className="flex justify-end gap-2.5 border-t border-border px-6 py-4">
                        <Button variant="outline" className="h-10" onClick={onClose} disabled={isSaving}>
                            Vazgeç
                        </Button>
                        <Button className="h-10" onClick={() => void confirm()} disabled={isSaving}>
                            <CheckCheck aria-hidden />
                            {isSaving ? "Kaydediliyor..." : "Geri döndüm"}
                        </Button>
                    </div>
                </>
            )}
        </dialog>
    );
}