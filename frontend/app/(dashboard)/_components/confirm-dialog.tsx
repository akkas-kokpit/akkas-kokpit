"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Onay kutusu (tarayıcının window.confirm penceresi yerine).
 * tone="danger": silme gibi geri alınamaz işlemler (kırmızı)
 * tone="default": kaydedilmemiş değişiklik gibi uyarılar (nötr)
 * Tarayıcının kendi <dialog> öğesini kullanır: Esc ile kapanır,
 * klavye odağı kutunun içinde kalır.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  cancelLabel = "Vazgeç",
  busyLabel,
  isBusy = false,
  tone = "danger",
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  busyLabel?: string;
  isBusy?: boolean;
  tone?: "danger" | "default";
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const isDanger = tone === "danger";
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-description"
      onCancel={(event) => {
        // Esc tuşu: işlem sürerken kapatma
        event.preventDefault();
        if (!isBusy) onCancel();
      }}
      onClick={(event) => {
        // Kutunun dışına (karartılmış alana) tıklayınca kapat
        if (event.target === event.currentTarget && !isBusy) onCancel();
      }}
      className="m-auto w-[calc(100%-32px)] max-w-[440px] rounded-xl border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/40"
    >
      <div className="flex flex-col gap-5 p-6">
        <div className="flex items-start gap-4">
          <span
            className={cn(
              "flex size-10 shrink-0 items-center justify-center rounded-full",
              isDanger ? "bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400" : "bg-accent text-accent-foreground",
            )}
          >
            <TriangleAlert className="size-5" aria-hidden />
          </span>
          <div className="flex flex-col gap-1.5 pt-1">
            <h2 id="confirm-dialog-title" className="text-base font-semibold">
              {title}
            </h2>
            <div
              id="confirm-dialog-description"
              className="text-sm leading-relaxed text-muted-foreground"
            >
              {children}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={isBusy}
            autoFocus
            className="h-10 min-w-[96px]"
          >
            {cancelLabel}
          </Button>
          {isDanger ? (
            <button
              type="button"
              onClick={onConfirm}
              disabled={isBusy}
              className="h-10 min-w-[120px] rounded-md bg-red-600 px-4 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-60"
            >
              {isBusy && busyLabel ? busyLabel : confirmLabel}
            </button>
          ) : (
            <Button
              type="button"
              onClick={onConfirm}
              disabled={isBusy}
              className="h-10 min-w-[120px]"
            >
              {isBusy && busyLabel ? busyLabel : confirmLabel}
            </Button>
          )}
        </div>
      </div>
    </dialog>
  );
}
