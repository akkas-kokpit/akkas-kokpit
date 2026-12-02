"use client";

import { useState } from "react";

import { ConfirmDialog } from "@/app/(dashboard)/_components/confirm-dialog";
import { cn } from "@/lib/utils";
import {
    cancelShipment,
    deliverShipment,
    forwardShipment,
    personName,
    recipientLabel,
    returnShipment,
    type Shipment,
} from "@/lib/shipments";

export type CloseAction = "deliver" | "forward" | "return" | "cancel";

const TEXTS: Record<CloseAction, { title: (s: Shipment) => string; confirm: (s: Shipment) => string }> = {
    deliver: {
        title: (s) => (s.direction === "INCOMING" ? "Teslim et" : "Alıcıya ulaştı"),
        confirm: (s) => (s.direction === "INCOMING" ? "Teslimi kaydet" : "Ulaştı olarak kapat"),
    },
    forward: { title: () => "Başka yere gönder", confirm: () => "Yönlendirildi olarak kapat" },
    return: {
        title: (s) => (s.direction === "INCOMING" ? "Göndericiye iade et" : "İade döndü"),
        confirm: () => "İade olarak kapat",
    },
    cancel: { title: () => "Gönderiyi iptal et", confirm: () => "Gönderiyi iptal et" },
};

/**
 * Kargoyu kapatan işlemlerin onay kutusu: teslim (kim teslim aldı),
 * yönlendirme (nereye, zorunlu), iade ve iptal (isteğe bağlı not).
 */
export function CloseShipmentDialog({
    target,
    onClose,
    onDone,
    onError,
}: {
    target: { action: CloseAction; shipment: Shipment } | null;
    onClose: () => void;
    onDone: (shipment: Shipment, message: string) => void;
    onError: (message: string) => void;
}) {
    return (
        <DialogBody
            // Her açılışta alanlar boş başlar
            key={target ? `${target.action}-${target.shipment.id}` : "closed"}
            target={target}
            onClose={onClose}
            onDone={onDone}
            onError={onError}
        />
    );
}

function DialogBody({
    target,
    onClose,
    onDone,
    onError,
}: {
    target: { action: CloseAction; shipment: Shipment } | null;
    onClose: () => void;
    onDone: (shipment: Shipment, message: string) => void;
    onError: (message: string) => void;
}) {
    const [someoneElse, setSomeoneElse] = useState(false);
    const [deliveredTo, setDeliveredTo] = useState("");
    const [note, setNote] = useState("");
    const [fieldError, setFieldError] = useState<string | null>(null);
    const [isBusy, setIsBusy] = useState(false);

    const action = target?.action ?? "deliver";
    const shipment = target?.shipment;
    const isIncoming = shipment?.direction === "INCOMING";
    const subject = shipment
        ? isIncoming
            ? `${shipment.employee ? personName(shipment.employee) : "Alıcı"} · ${shipment.senderName ?? ""}`
            : recipientLabel(shipment)
        : "";

    async function confirm() {
        if (!shipment || isBusy) return;
        if (action === "deliver" && isIncoming && someoneElse && deliveredTo.trim().length < 2) {
            setFieldError("Teslim alan kişinin adını yazın.");
            return;
        }
        if (action === "forward" && note.trim().length < 2) {
            setFieldError("Nereye gönderildiğini yazın.");
            return;
        }

        setIsBusy(true);
        try {
            let saved: Shipment;
            let message: string;
            if (action === "deliver") {
                saved = await deliverShipment(shipment.id, isIncoming && someoneElse ? deliveredTo.trim() : null);
                message = isIncoming ? `Kargo teslim edildi: ${saved.deliveredTo ?? ""}` : "Gönderi alıcısına ulaştı.";
            } else if (action === "forward") {
                saved = await forwardShipment(shipment.id, note.trim());
                message = "Kargo yönlendirildi olarak kapatıldı.";
            } else if (action === "return") {
                saved = await returnShipment(shipment.id, note.trim() || null);
                message = "Kargo iade olarak kapatıldı.";
            } else {
                saved = await cancelShipment(shipment.id, note.trim() || null);
                message = "Gönderi iptal edildi.";
            }
            onDone(saved, message);
        } catch (err) {
            onError(err instanceof Error ? err.message : "İşlem yapılamadı.");
        } finally {
            setIsBusy(false);
        }
    }

    const inputClass =
        "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm placeholder:text-subtle";

    return (
        <ConfirmDialog
            open={target !== null}
            tone={action === "cancel" ? "danger" : "default"}
            title={shipment ? TEXTS[action].title(shipment) : ""}
            confirmLabel={shipment ? TEXTS[action].confirm(shipment) : ""}
            busyLabel="Kaydediliyor…"
            isBusy={isBusy}
            onCancel={() => !isBusy && onClose()}
            onConfirm={() => void confirm()}
        >
            {shipment && (
                <div className="flex flex-col gap-3">
                    <p className="text-muted-foreground">
                        <span className="font-medium">{subject}</span>
                        <br />
                        {shipment.packageType.name}
                        {shipment.pieces > 1 && ` · ${shipment.pieces} adet`}
                        {shipment.carrier && ` · ${shipment.carrier.name}`}
                        {shipment.trackingNo && ` · ${shipment.trackingNo}`}
                    </p>

                    {action === "deliver" && isIncoming && (
                        <fieldset className="flex flex-col gap-2 text-sm text-foreground">
                            <legend className="sr-only">Kim teslim aldı</legend>
                            <label className="flex items-center gap-2">
                                <input
                                    type="radio"
                                    name="delivered-to"
                                    checked={!someoneElse}
                                    onChange={() => {
                                        setSomeoneElse(false);
                                        setFieldError(null);
                                    }}
                                    className="size-4 accent-primary"
                                />
                                {shipment.employee ? `${personName(shipment.employee)} teslim aldı` : "Alıcı teslim aldı"}
                            </label>
                            <label className="flex items-center gap-2">
                                <input
                                    type="radio"
                                    name="delivered-to"
                                    checked={someoneElse}
                                    onChange={() => setSomeoneElse(true)}
                                    className="size-4 accent-primary"
                                />
                                Başkası teslim aldı
                            </label>
                            {someoneElse && (
                                <input
                                    autoFocus
                                    aria-label="Teslim alan kişi"
                                    placeholder="Teslim alanın adı soyadı"
                                    maxLength={150}
                                    value={deliveredTo}
                                    onChange={(e) => {
                                        setDeliveredTo(e.target.value);
                                        setFieldError(null);
                                    }}
                                    className={cn(inputClass, fieldError && "border-destructive")}
                                />
                            )}
                        </fieldset>
                    )}

                    {action !== "deliver" && (
                        <label className="flex flex-col gap-1.5 text-sm text-foreground">
                            <span className="font-medium">
                                {action === "forward" ? (
                                    <>
                                        Nereye gönderildi <span className="text-destructive">*</span>
                                    </>
                                ) : (
                                    "Not (isteğe bağlı)"
                                )}
                            </span>
                            <input
                                autoFocus
                                maxLength={300}
                                placeholder={
                                    action === "forward"
                                        ? "Örn. Ankara şubeye Aras ile gönderildi"
                                        : action === "return"
                                            ? "Örn. alıcı adres yanlış"
                                            : "Örn. yanlış kayıt"
                                }
                                value={note}
                                onChange={(e) => {
                                    setNote(e.target.value);
                                    setFieldError(null);
                                }}
                                className={cn(inputClass, fieldError && "border-destructive")}
                            />
                        </label>
                    )}

                    {fieldError && <p className="text-xs text-destructive">{fieldError}</p>}
                </div>
            )}
        </ConfirmDialog>
    );
}