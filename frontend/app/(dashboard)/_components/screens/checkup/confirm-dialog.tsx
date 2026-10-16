"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";

/**
 * Silme gibi geri alınamaz işlemler için onay kutusu.
 * Tarayıcının kendi <dialog> öğesini kullanır: Esc ile kapanır,
 * klavye odağı kutunun içinde kalır.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  busyLabel,
  isBusy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  busyLabel: string;
  isBusy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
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
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-warning-muted text-warning">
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
            Vazgeç
          </Button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isBusy}
            className="h-10 min-w-[120px] rounded-md bg-warning px-4 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {isBusy ? busyLabel : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
