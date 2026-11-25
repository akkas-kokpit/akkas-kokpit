"use client";

import { useEffect, type ReactNode } from "react";
import { Upload, X } from "lucide-react";

import {
    ASSET_STATUS_LABELS,
    DOCUMENT_ACCEPT,
    fetchAssetEventReport,
    fetchMyAssetEventReport,
    type AssetStatus,
} from "@/lib/personnel";

/* Zimmet ekranlarında ortak kullanılan küçük parçalar ve yardımcılar. */

export const inputClass =
    "h-9 w-full rounded-md border border-input bg-background px-3 text-sm font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";
export const textAreaClass =
    "min-h-20 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm font-normal outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";
export const buttonClass =
    "inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-border bg-background px-3 text-sm font-medium transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60";
export const primaryButtonClass =
    "inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60";

/* ----------------------------- Yardımcılar ----------------------------- */

/** Bugün, yerel saatle "YYYY-MM-DD" */
export function today(): string {
    return new Date().toLocaleDateString("sv-SE");
}

/** "2026-11-04" → "04.11.2026" */
export function dateLabel(value: string | null | undefined): string {
    if (!value) return "—";
    const [year, month, day] = value.slice(0, 10).split("-");
    return `${day}.${month}.${year}`;
}

/** Verilen tarihten bugüne kaç gün geçti */
export function daysSince(value: string): number {
    const from = Date.parse(`${value.slice(0, 10)}T00:00:00Z`);
    const to = Date.parse(`${today()}T00:00:00Z`);
    return Math.max(0, Math.round((to - from) / 86_400_000));
}

export function readableError(error: unknown): string {
    return error instanceof Error ? error.message : "İşlem tamamlanamadı.";
}

export function initials(fullName: string): string {
    const parts = fullName.split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "?";
    const first = parts[0]?.[0] ?? "";
    const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
    return `${first}${last}`.toLocaleUpperCase("tr");
}

/**
 * Tutanağı açar: PDF ve görseller yeni sekmede, Word dosyaları indirilir.
 * Giriş Bearer token ile yapıldığı için dosya önce blob olarak alınır.
 */
/** Blob'u açar: PDF ve görseller yeni sekmede, Word dosyaları indirilir. */
function openReportBlob(blob: Blob, fileName: string | null): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    if (blob.type === "application/pdf" || blob.type.startsWith("image/")) {
        link.target = "_blank";
        link.rel = "noopener noreferrer";
    } else {
        link.download = fileName ?? "tutanak";
    }
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Zimmet Yönetimi ekranı için */
export async function openAssetReport(assetId: number, eventId: number, fileName: string | null) {
    openReportBlob(await fetchAssetEventReport(assetId, eventId), fileName);
}

/** Zimmetlerim ekranı için */
export async function openMyAssetReport(assetId: number, eventId: number, fileName: string | null) {
    openReportBlob(await fetchMyAssetEventReport(assetId, eventId), fileName);
}
/* ---------------------------- Durum rozetleri ---------------------------- */

const STATUS_CLASS: Record<AssetStatus, { badge: string; dot: string }> = {
    ASSIGNED: {
        badge: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300",
        dot: "bg-blue-600",
    },
    IN_STOCK: {
        badge: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
        dot: "bg-emerald-600",
    },
    FAULTY: {
        badge: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
        dot: "bg-red-600",
    },
    IN_SERVICE: {
        badge: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300",
        dot: "bg-orange-600",
    },
    DISPOSED: {
        badge: "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
        dot: "bg-zinc-500",
    },
};

/** Durum filtresi ve özet kartlarında kullanılan yazı renkleri */
export const STATUS_TEXT_CLASS: Record<AssetStatus, string> = {
    ASSIGNED: "text-blue-700 dark:text-blue-400",
    IN_STOCK: "text-emerald-700 dark:text-emerald-400",
    FAULTY: "text-red-700 dark:text-red-400",
    IN_SERVICE: "text-orange-700 dark:text-orange-400",
    DISPOSED: "text-zinc-600 dark:text-zinc-400",
};

export function StatusBadge({ status }: { status: AssetStatus }) {
    const cls = STATUS_CLASS[status];
    return (
        <Badge className={cls.badge}>
            <span aria-hidden className={`size-1.5 rounded-full ${cls.dot}`} />
            {ASSET_STATUS_LABELS[status]}
        </Badge>
    );
}

export function Badge({
    children,
    className,
    title,
}: {
    children: ReactNode;
    className: string;
    title?: string;
}) {
    return (
        <span
            title={title}
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 text-[11px] font-semibold leading-5 ${className}`}
        >
            {children}
        </span>
    );
}

/** "Değişim" etiketi: cihaz arızalı bir cihazın yerine verildi */
export function SwapBadge({ label }: { label: string }) {
    return (
        <Badge
            className="bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300"
            title={`${label} cihazının yerine verildi`}
        >
            Değişim
        </Badge>
    );
}

/** Dosya seçince hemen yükleyen buton */
export function UploadButton({
    label,
    disabled,
    onFile,
    className = buttonClass,
}: {
    label: string;
    disabled?: boolean;
    onFile: (file: File | undefined) => void;
    className?: string;
}) {
    return (
        <label className={`${className} cursor-pointer ${disabled ? "pointer-events-none opacity-60" : ""}`}>
            <Upload className="size-3.5" aria-hidden /> {label}
            <input
                type="file"
                className="sr-only"
                accept={DOCUMENT_ACCEPT}
                disabled={disabled}
                onChange={(e) => {
                    onFile(e.target.files?.[0]);
                    e.target.value = "";
                }}
            />
        </label>
    );
}

/** Ekranın ortasında açılan pencere çerçevesi (Esc ve dışarı tıklama ile kapanır) */
export function Modal({
    title,
    subtitle,
    busy,
    onClose,
    children,
    footer,
    onSubmit,
}: {
    title: string;
    subtitle?: string;
    busy: boolean;
    onClose: () => void;
    children: ReactNode;
    footer: ReactNode;
    onSubmit: () => void;
}) {
    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (e.key === "Escape" && !busy) onClose();
        }
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, [busy, onClose]);

    return (
        <div
            className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 sm:p-8"
            onMouseDown={(e) => {
                if (e.target === e.currentTarget && !busy) onClose();
            }}
        >
            <form
                role="dialog"
                aria-modal="true"
                aria-label={title}
                onSubmit={(e) => {
                    e.preventDefault();
                    onSubmit();
                }}
                className="w-full max-w-xl rounded-lg border border-border bg-card shadow-xl"
            >
                <div className="flex items-start justify-between gap-3 border-b border-border p-5">
                    <div>
                        <h2 className="text-lg font-semibold">{title}</h2>
                        {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
                    </div>
                    <button
                        type="button"
                        aria-label="Kapat"
                        disabled={busy}
                        onClick={onClose}
                        className="rounded-md p-2 text-muted-foreground hover:bg-secondary"
                    >
                        <X className="size-4" />
                    </button>
                </div>
                <div className="space-y-4 p-5">{children}</div>
                <div className="flex justify-end gap-2 border-t border-border bg-secondary/30 p-4">{footer}</div>
            </form>
        </div>
    );
}

export function FormError({ message }: { message: string | null }) {
    if (!message) return null;
    return (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {message}
        </p>
    );
}