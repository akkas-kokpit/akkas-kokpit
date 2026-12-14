"use client";

import { ChevronDown, Clock, Info, Lock, Pencil, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { editDaysLeft } from "@/lib/personnel";
import { cn } from "@/lib/utils";

/** "2026-12-21T10:00:00Z" → "21 Aralık" */
function formatDay(iso: string): string {
    return new Date(iso).toLocaleDateString("tr-TR", { day: "numeric", month: "long" });
}

/**
 * Kaydın düzenleme süresi: adın altındaki küçük etiket.
 * - Süre içinde: "5 gün düzenlenebilir" (son 2 gün turuncu, son gün "Bugün son gün")
 * - Süre doldu: "Kilitli"
 * - otherSource verildiyse (kayıt başka yerden eklendi): o metin, kilit simgesiyle
 */
export function EditWindowBadge({
    editableUntil,
    otherSource,
    className,
}: {
    editableUntil: string;
    /** Kayıt bu ekrandan değiştirilemiyorsa nedeni ("Çalışan ekledi", "İK ekledi") */
    otherSource?: string;
    className?: string;
}) {
    const daysLeft = editDaysLeft(editableUntil);
    const base = "inline-flex w-fit shrink-0 items-center gap-1 rounded px-1 text-[10px] font-medium leading-4";

    if (otherSource || daysLeft === 0) {
        return (
            <span className={cn(base, "bg-secondary text-muted-foreground", className)}>
                <Lock className="size-2.5" aria-hidden />
                {otherSource ?? "Kilitli"}
            </span>
        );
    }

    const soon = daysLeft <= 2;
    return (
        <span
            title={`${formatDay(editableUntil)} tarihine kadar düzenlenip silinebilir`}
            className={cn(
                base,
                soon
                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                    : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
                className,
            )}
        >
            <Clock className="size-2.5" aria-hidden />
            {daysLeft === 1 ? "Bugün son gün" : `${daysLeft} gün düzenlenebilir`}
        </span>
    );
}

/**
 * Aile ve acil durum satırının sağındaki işlemler: düzenle / sil ya da kilit.
 * Kuralın açıklaması bölümün üstündeki "Düzenleme ve silme kuralı" kutusunda;
 * burada yalnızca düğmeler var, son tarih düğmelerin ipucunda görünür.
 * canEdit backend'den gelir (süre, kaydı kimin eklediği ve Admin kuralı orada).
 */
export function RecordActions({
    canEdit,
    editableUntil,
    disabled,
    lockedHint = "Eklendikten 7 gün sonra kilitlendi; düzenlenemez ve silinemez.",
    onEdit,
    onDelete,
}: {
    canEdit: boolean;
    editableUntil: string;
    disabled?: boolean;
    /** Kilit simgesinin üzerine gelince görünen açıklama */
    lockedHint?: string;
    onEdit: () => void;
    onDelete: () => void;
}) {
    if (!canEdit) {
        return (
            <span
                title={lockedHint}
                className="flex items-center gap-1 text-xs text-subtle sm:justify-self-end"
            >
                <Lock className="size-3.5" aria-hidden />
                <span className="sr-only">{lockedHint}</span>
            </span>
        );
    }

    const open = new Date(editableUntil).getTime() > Date.now();
    const until = open ? ` (${formatDay(editableUntil)} tarihine kadar)` : "";

    return (
        <div className="flex items-center gap-1 sm:justify-self-end">
            <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-7"
                aria-label="Düzenle"
                title={`Düzenle${until}`}
                disabled={disabled}
                onClick={onEdit}
            >
                <Pencil className="size-3.5" aria-hidden />
            </Button>
            <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-7 text-red-600 hover:text-red-700 dark:text-red-400"
                aria-label="Sil"
                title={`Sil${until}`}
                disabled={disabled}
                onClick={onDelete}
            >
                <Trash2 className="size-3.5" aria-hidden />
            </Button>
        </div>
    );
}

/**
 * Bölümün üstündeki açılır bilgi kutusu: kayıtlar ne zamana kadar
 * düzenlenip silinebilir (İzinler sekmesindeki "Nasıl hesaplanır?" ile aynı görünüm).
 */
export function EditRuleInfo({ kind }: { kind: "family" | "emergency" }) {
    return (
        <details className="group mb-2 rounded-md bg-secondary/40 px-3 py-2 text-[12px] leading-5 text-muted-foreground">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-foreground [&::-webkit-details-marker]:hidden">
                <Info className="size-3.5" aria-hidden />
                Düzenleme ve silme kuralı
                <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <ul className="mt-2 flex list-disc flex-col gap-1 pl-4">
                <li>
                    Eklenen kayıt <strong className="text-foreground">7 gün boyunca</strong> düzenlenip
                    silinebilir. Süre kaydın eklendiği andan sayılır; düzenlemek süreyi uzatmaz.
                </li>
                <li>
                    Kalan süre her kaydın adının altında yazar (ör. &quot;5 gün düzenlenebilir&quot;).
                    7 gün dolunca kayıt <strong className="text-foreground">kilitlenir</strong>.
                </li>
                {kind === "emergency" && (
                    <li>
                        Çalışanın Profilim&apos;den eklediği kişiyi yalnızca çalışan değiştirebilir;
                        burada kilitli görünür.
                    </li>
                )}
                <li>Admin için süre sınırı yoktur; kilitli kayıtları da düzeltebilir.</li>
            </ul>
        </details>
    );
}