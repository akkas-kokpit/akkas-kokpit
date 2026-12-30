"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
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
  /** xl: geniş içerik (PDF önizleme gibi) */
  size?: "md" | "lg" | "xl";
  /**
   * Bilgisayarda (lg ve üstü) panelin içeriği bu oranda küçük görünür, ör.
   * 0.75. Sayfası küçültülmüş ekranlar (layout'ta lg:[zoom:...]) aynı oranı
   * verir; panel yine sağ kenarda ve tam boyda açılır. Telefonda etkisizdir.
   */
  zoom?: number;
  /** Sayfası .compact-scale ile küçültülmüş ekranlar (Resepsiyon): bilgisayarda form da aynı ölçüde açılır */
  compact?: boolean;
  /** Sayfası .person-card-scale ile küçültülmüş ekranlar: panel genişliği aynı kalır, içeriği aynı ölçüde açılır */
  scaled?: boolean;
}

/**
 * Sağdan açılan standart panel. Arka plan kararır; Esc, dışarı tıklama ya da
 * X düğmesi kapatır. Kaydedilmemiş değişiklik soruları onClose içinde yapılır. Formlar, ayrıntılar ve kayıt düzenleme hep bununla açılır.
 *
 * İçindeki kartın kendi çerçevesi ve köşe yuvarlaklığı otomatik kaldırılır,
 * böylece mevcut kart bileşenleri değiştirilmeden kullanılabilir.
 *
 * Panel sayfanın içinde değil, doğrudan <body> altında açılır: sayfa
 * küçültülmüş olsa da (layout'ta zoom, ör. Teklifler, Müşteri Ziyaret Raporum)
 * panel normal boyutta, ekranın sağ kenarında ve tam boyda görünür.
 */
export function SidePanel({
  label,
  onClose,
  children,
  showClose = true,
  size = "md",
  zoom,
  compact = false,
  scaled = false,
}: SidePanelProps) {
  const ref = useRef<HTMLDialogElement>(null);
  // Tıklama gri alanda mı başladı? (Yazı seçerken fare dışarıda bırakılırsa panel kapanmasın)
  const pressedOnBackdrop = useRef(false);
  // Küçültme yalnız bilgisayarda (Tailwind lg: 1024px ve üstü), sayfayla aynı
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    if (!zoom || zoom === 1) return;
    const query = window.matchMedia("(min-width: 1024px)");
    const update = () => setIsDesktop(query.matches);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [zoom]);
  const scale = zoom && zoom !== 1 && isDesktop ? zoom : null;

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

  // Sunucuda çizilirken document yok (panel zaten yalnız tarayıcıda açılır)
  if (typeof document === "undefined") return null;

  return createPortal(
    <dialog
      ref={ref}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => {
        pressedOnBackdrop.current = event.target === ref.current;
      }}
      onClick={(event) => {
        // Yalnızca gri alanda başlayıp gri alanda biten tıklama kapatır
        if (event.target === ref.current && pressedOnBackdrop.current) {
          onClose();
        }
        pressedOnBackdrop.current = false;
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none bg-transparent p-0 text-foreground backdrop:bg-foreground/30"
    >
      <div
        className={cn(
          "relative ml-auto flex h-dvh w-full flex-col overflow-y-auto border-l border-border bg-card shadow-xl",
          size === "xl"
            ? "sm:max-w-[min(1100px,94vw)]"
            : size === "lg"
              ? "sm:max-w-2xl"
              : "sm:max-w-lg",
          compact && "compact-scale md:max-w-[400px]",
          scaled && "person-card-scale",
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
        <div
          className="flex min-h-full flex-1 flex-col [&>*]:flex-1 [&>*]:rounded-none [&>*]:border-0 [&>*]:shadow-none"
          style={scale ? { zoom: scale } : undefined}
        >
          {children}
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
