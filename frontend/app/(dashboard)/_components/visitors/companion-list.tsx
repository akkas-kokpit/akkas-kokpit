"use client";

import { Popover } from "@base-ui/react/popover";
import { ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";
import type { Visit } from "@/lib/visitors";

/** Satırda en fazla bu kadar ad yazılır; gerisi tıklanınca açılan listede */
const VISIBLE_NAMES = 2;

/**
 * Ziyaretçinin yanındakiler. Satırda kısa özet: "+19 · Ali Kaya, Ayşe Nur ve 17 kişi".
 * Tıklanınca bütün adların listesi açılır. Adların tutulmadığı eski kayıtlarda
 * yalnızca "+4 kişi" yazar.
 * tone="inverted": koyu zeminli kartlar için (Ziyaretçilerim "Şu an binada").
 */
export function CompanionList({
    visit,
    tone = "default",
    className,
}: {
    visit: Pick<Visit, "visitorName" | "companions" | "guestCount">;
    tone?: "default" | "inverted";
    className?: string;
}) {
    const names = visit.companions;
    const extra = Math.max(names.length, visit.guestCount - 1);
    if (extra <= 0) return null;

    const inverted = tone === "inverted";
    const badge = (
        <span
            className={cn(
                "rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
                inverted ? "bg-white/20" : "bg-primary/10 text-primary",
            )}
        >
            +{extra}
        </span>
    );
    const muted = inverted ? "opacity-80" : "text-muted-foreground";

    // Eski kayıt: ad yok, yalnızca sayı
    if (names.length === 0) {
        return (
            <span className={cn("flex w-fit items-center gap-1.5 text-xs", className)}>
                {badge}
                <span className={muted}>kişi, adları girilmemiş</span>
            </span>
        );
    }

    const shown = names.slice(0, VISIBLE_NAMES).join(", ");
    const rest = names.length - VISIBLE_NAMES;

    return (
        <Popover.Root>
            <Popover.Trigger
                className={cn(
                    "flex w-fit max-w-full items-center gap-1.5 rounded-md text-left text-xs outline-none",
                    "focus-visible:ring-2 focus-visible:ring-ring/50",
                    inverted ? "hover:opacity-90" : "hover:text-foreground",
                    className,
                )}
                aria-label={`${visit.visitorName} ile gelen ${names.length} kişiyi göster`}
            >
                {badge}
                <span className={cn("truncate", muted)}>
                    {shown}
                    {rest > 0 && <> ve {rest} kişi</>}
                </span>
                <ChevronDown className={cn("size-3.5 shrink-0", muted)} aria-hidden />
            </Popover.Trigger>
            <Popover.Portal>
                <Popover.Positioner side="bottom" align="start" sideOffset={6} className="z-50">
                    <Popover.Popup className="w-64 rounded-lg border border-border bg-popover p-1 text-sm text-popover-foreground shadow-lg outline-none">
                        <Popover.Title className="px-2.5 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">
                            {visit.visitorName} ile gelenler ({names.length})
                        </Popover.Title>
                        <ol className="max-h-64 overflow-y-auto">
                            {names.map((name, index) => (
                                <li key={name} className="flex gap-2 rounded-md px-2.5 py-1.5">
                                    <span className="w-5 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                                        {index + 1}.
                                    </span>
                                    {name}
                                </li>
                            ))}
                        </ol>
                    </Popover.Popup>
                </Popover.Positioner>
            </Popover.Portal>
        </Popover.Root>
    );
}