"use client";

import { useCallback, useRef, useState } from "react";
import { CircleAlert, CircleCheck, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type Toast = {
  id: number;
  kind: "success" | "error" | "confirm";
  title: string;
  description?: string;
  actionLabel?: string;
  /** Onay kutusunda vazgeçme düğmesinin yazısı (varsayılan: "Vazgeç") */
  cancelLabel?: string;
  danger?: boolean;
  onAction?: () => void;
};

export type ToastInput = Omit<Toast, "id">;

const TOAST_DURATION = 4000;

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);

  const dismissToast = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (input: ToastInput) => {
      const id = ++nextId.current;
      setToasts((list) => [
        // Aynı anda tek onay toast'ı olsun
        ...list.filter(
          (t) => !(input.kind === "confirm" && t.kind === "confirm"),
        ),
        { ...input, id },
      ]);
      if (input.kind !== "confirm") {
        // "Geri al" gibi bir düğmesi varsa okumaya ve basmaya zaman kalsın
        setTimeout(
          () => dismissToast(id),
          input.onAction ? TOAST_DURATION * 2 : TOAST_DURATION,
        );
      }
    },
    [dismissToast],
  );

  return { toasts, showToast, dismissToast };
}

export function Toaster({
  toasts,
  onDismiss,
}: {
  toasts: Toast[];
  onDismiss: (id: number) => void;
}) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 right-4 z-[120] flex w-[min(380px,calc(100vw-32px))] flex-col gap-2.5"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.kind === "error" ? "alert" : "status"}
          className="pointer-events-auto flex items-start gap-3 rounded-xl border border-border bg-popover p-4 text-sm shadow-lg animate-in fade-in slide-in-from-bottom-2"
        >
          {toast.kind === "success" && (
            <CircleCheck
              className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
              aria-hidden
            />
          )}
          {toast.kind === "error" && (
            <CircleAlert
              className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400"
              aria-hidden
            />
          )}
          {toast.kind === "confirm" && (
            <CircleAlert
              className={cn(
                "mt-0.5 size-4 shrink-0",
                toast.danger
                  ? "text-red-600 dark:text-red-400"
                  : "text-warning",
              )}
              aria-hidden
            />
          )}

          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="font-medium">{toast.title}</p>
            {toast.description && (
              <p className="text-[13px] leading-normal text-muted-foreground">
                {toast.description}
              </p>
            )}

            {toast.kind !== "confirm" && toast.onAction && (
              <button
                type="button"
                onClick={() => {
                  onDismiss(toast.id);
                  toast.onAction?.();
                }}
                className="mt-1 w-fit text-[13px] font-semibold text-teal-700 underline-offset-2 hover:underline dark:text-teal-300"
              >
                {toast.actionLabel ?? "Geri al"}
              </button>
            )}

            {toast.kind === "confirm" && (
              <div className="mt-2 flex justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  // Geri alınamayan işlemde Enter yanlışlıkla onaylamasın
                  autoFocus={toast.danger}
                  onClick={() => onDismiss(toast.id)}
                  className="h-8"
                >
                  {toast.cancelLabel ?? "Vazgeç"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  autoFocus={!toast.danger}
                  onClick={() => {
                    onDismiss(toast.id);
                    toast.onAction?.();
                  }}
                  className={cn(
                    "h-8 font-semibold",
                    toast.danger &&
                      "bg-red-600 text-white hover:bg-red-700 dark:bg-red-500 dark:hover:bg-red-600",
                  )}
                >
                  {toast.actionLabel ?? "Onayla"}
                </Button>
              </div>
            )}
          </div>

          {toast.kind !== "confirm" && (
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Bildirimi kapat"
              className="-mr-1 -mt-1 rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
