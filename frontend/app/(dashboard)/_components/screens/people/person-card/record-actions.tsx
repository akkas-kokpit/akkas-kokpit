"use client";

import { Lock, Pencil, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { editDaysLeft } from "@/lib/personnel";

/**
 * Aile ve acil durum satırının sağındaki işlemler.
 * Kayıt eklendikten sonra 7 gün düzenlenip silinebilir, sonra kilitlenir.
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
    const daysLeft = editDaysLeft(editableUntil);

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

    return (
        <div className="flex items-center gap-1 sm:justify-self-end">
            <span className="mr-1 text-xs text-subtle">
                {daysLeft > 0 ? `${daysLeft} gün kaldı` : "Kilitli (Admin)"}
            </span>
            <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-7"
                aria-label="Düzenle"
                title="Düzenle"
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
                title="Sil"
                disabled={disabled}
                onClick={onDelete}
            >
                <Trash2 className="size-3.5" aria-hidden />
            </Button>
        </div>
    );
}