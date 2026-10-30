"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface SidePanelProps {
  /** Ekran okuyucular için panelin adı */
  label: string;
  onClose: () => void;
  children: ReactNode;
  /** İçerik kendi kapatma düğmesini gösteriyorsa false yap */
  showClose?: boolean;
  /** Panel genişliği (telefonda her zaman tam ekran) */
  size?: "md" | "lg";
}

/**
 * Sağdan açılan standart panel. Arka plan kararır; Esc, dışarı tıklama ya da
 * X düğmesi kapatır. Formlar, ayrıntılar ve kayıt düzenleme hep bununla açılır.
 *
 * İçindeki kartın kendi çerçevesi ve köşe yuvarlaklığı otomatik kaldırılır,
 * böylece mevcut kart bileşenleri değiştirilmeden kullanılabilir.
 */
export function SidePanel({
  label,
  onClose,
  children,
  showClose = true,
  size = "md",
}: SidePanelProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog?.close();
      document.body.style.overflow = previous;
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none bg-transparent p-0 text-foreground backdrop:bg-foreground/30"
    >
      <div
        className={cn(
          "relative ml-auto flex h-dvh w-full flex-col overflow-y-auto border-l border-border bg-card shadow-xl",
          size === "lg" ? "sm:max-w-2xl" : "sm:max-w-lg",
        )}
      >
        {showClose && (
          <Button
            variant="ghost"
            className="absolute right-3 top-3 z-10 size-9 p-0"
            onClick={onClose}
            aria-label="Paneli kapat"
          >
            <X className="size-4" aria-hidden />
          </Button>
        )}
        <div className="flex min-h-full flex-1 flex-col [&>*]:flex-1 [&>*]:rounded-none [&>*]:border-0 [&>*]:shadow-none">
          {children}
        </div>
      </div>
    </dialog>
  );
}