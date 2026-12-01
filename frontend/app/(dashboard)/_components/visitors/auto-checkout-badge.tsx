import { cn } from "@/lib/utils";
import type { Visit } from "@/lib/visitors";

/**
 * Çıkışı sistem otomatik çıkış saatinde verdiyse "Otomatik" etiketi.
 * Kişi gerçekte o saatte çıkmamış olabilir: çıkışı verilmemiş, sistem kapatmış.
 */
export function AutoCheckoutBadge({
    visit,
    className,
}: {
    visit: Pick<Visit, "checkedOutAutomatically">;
    className?: string;
}) {
    if (!visit.checkedOutAutomatically) return null;
    return (
        <span
            title="Çıkışı verilmedi; sistem otomatik çıkış saatinde kapattı. Çıkış saati tahminidir."
            className={cn(
                "inline-block rounded-full bg-warning-muted px-1.5 py-0.5 align-middle text-[11px] font-semibold text-warning",
                className,
            )}
        >
            Otomatik
        </span>
    );
}