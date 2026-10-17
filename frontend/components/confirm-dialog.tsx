"use client";

import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  /** Silme gibi geri alınamayan işlemlerde kırmızı düğme */
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = "Vazgeç",
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-description"
      // Esc'e basınca
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      // Pencerenin dışına (karartılmış alana) tıklayınca
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
      className="m-auto w-[min(420px,calc(100vw-32px))] rounded-xl border border-border bg-popover p-0 text-foreground shadow-xl backdrop:bg-black/40"
    >
      <div className="flex flex-col gap-2 px-6 pt-6 pb-5">
        <h2 id="confirm-dialog-title" className="text-lg font-semibold">
          {title}
        </h2>
        <p
          id="confirm-dialog-description"
          className="text-sm leading-relaxed text-muted-foreground"
        >
          {description}
        </p>
      </div>
      <div className="flex justify-end gap-2.5 border-t border-border px-6 py-4">
        <Button
          variant="outline"
          onClick={onCancel}
          autoFocus
          className="h-10"
        >
          {cancelLabel}
        </Button>
        <Button
          variant={destructive ? "destructive" : "default"}
          onClick={onConfirm}
          className="h-10"
        >
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}