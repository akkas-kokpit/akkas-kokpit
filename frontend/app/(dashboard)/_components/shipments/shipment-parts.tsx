"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink, Landmark } from "lucide-react";

import { cn } from "@/lib/utils";
import {
    SHIPMENT_STATUS_STYLES,
    shipmentStatusLabel,
    waitingLabel,
    type Shipment,
} from "@/lib/shipments";

/**
 * Kargo firması ve takip numarası. Takip adresi tanımlıysa numara firmanın
 * takip sayfasına bağlanır; numara tek tıkla kopyalanır.
 */
export function TrackingInfo({ shipment, tone = "default" }: { shipment: Shipment; tone?: "default" | "inverted" }) {
    const [copied, setCopied] = useState(false);
    const muted = tone === "inverted" ? "opacity-80" : "text-muted-foreground";

    async function copy() {
        if (!shipment.trackingNo) return;
        try {
            await navigator.clipboard.writeText(shipment.trackingNo);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
        } catch {
            // Pano izni yoksa sessizce geçilir; numara ekranda zaten görünüyor
        }
    }

    const missingTracking = shipment.direction === "OUTGOING" && shipment.status === "SHIPPED";

    if (!shipment.carrier && !shipment.trackingNo && !missingTracking) {
        return <span className={muted}>—</span>;
    }

    return (
        <span className="flex flex-col gap-0.5">
            {shipment.carrier && <span>{shipment.carrier.name}</span>}
            {shipment.trackingNo ? (
                <span className="flex items-center gap-1 text-xs">
                    {shipment.trackingLink ? (
                        <a
                            href={shipment.trackingLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={cn(
                                "inline-flex items-center gap-1 font-mono underline-offset-2 hover:underline",
                                tone === "inverted" ? "" : "text-primary",
                            )}
                            title="Kargo firmasının takip sayfasında aç"
                        >
                            {shipment.trackingNo}
                            <ExternalLink className="size-3" aria-hidden />
                            <span className="sr-only"> (takip sayfası yeni sekmede açılır)</span>
                        </a>
                    ) : (
                        <span className="font-mono">{shipment.trackingNo}</span>
                    )}
                    <button
                        type="button"
                        onClick={() => void copy()}
                        className={cn("rounded p-0.5 hover:bg-secondary/60", muted)}
                        aria-label={`Takip numarasını kopyala: ${shipment.trackingNo}`}
                        title="Kopyala"
                    >
                        {copied ? (
                            <Check className="size-3 text-emerald-600" aria-hidden />
                        ) : (
                            <Copy className="size-3" aria-hidden />
                        )}
                    </button>
                </span>
            ) : (
                missingTracking && (
                    <span className="text-[11px] font-semibold text-orange-700 dark:text-orange-300">
                        Takip no girilmedi
                    </span>
                )
            )}
        </span>
    );
}

export function StatusBadge({ shipment, className }: { shipment: Shipment; className?: string }) {
    return (
        <span
            className={cn(
                "inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap",
                SHIPMENT_STATUS_STYLES[shipment.status],
                className,
            )}
        >
            {shipmentStatusLabel(shipment)}
        </span>
    );
}

/** Paket türü; tebligat / resmi evrak öne çıkar */
export function PackageBadge({ shipment }: { shipment: Shipment }) {
    const official = shipment.packageType.isOfficial;
    return (
        <span
            className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap",
                official ? "bg-rose-500/15 text-rose-800 dark:text-rose-200" : "bg-secondary",
            )}
            title={official ? "Resmi evrak: süresi geliş günü işlemeye başlayabilir" : undefined}
        >
            {official && <Landmark className="size-3" aria-hidden />}
            {shipment.packageType.name}
            {shipment.pieces > 1 && <span className="tabular-nums">· {shipment.pieces} adet</span>}
        </span>
    );
}

/** Gelen kargonun bekleme süresi; hatırlatma süresini aştıysa turuncu */
export function WaitInfo({ shipment }: { shipment: Shipment }) {
    if (shipment.waitingWorkDays === null) return null;
    return (
        <span
            className={cn(
                "text-xs",
                shipment.isOverdue
                    ? "font-semibold text-orange-700 dark:text-orange-300"
                    : "text-muted-foreground",
            )}
        >
            {waitingLabel(shipment.waitingWorkDays)}
        </span>
    );
}

/** Kapanmış kaydın kısa açıklaması: kim teslim aldı, nereye gönderildi */
export function ClosingInfo({ shipment }: { shipment: Shipment }) {
    const parts: string[] = [];
    if (shipment.status === "DELIVERED" && shipment.deliveredTo) {
        const isRecipient =
            shipment.employee &&
            `${shipment.employee.firstName} ${shipment.employee.lastName}` === shipment.deliveredTo;
        parts.push(isRecipient ? "Kendisi teslim aldı" : `Teslim alan: ${shipment.deliveredTo}`);
    }
    if (shipment.closeNote) parts.push(shipment.closeNote);
    if (parts.length === 0) return null;
    return <span className="block text-xs text-muted-foreground">{parts.join(" · ")}</span>;
}