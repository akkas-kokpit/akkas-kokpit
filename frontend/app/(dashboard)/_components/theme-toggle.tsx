"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { Check, Moon, Palette, Snowflake, Sun } from "lucide-react";

import {
  ACCENTS,
  DEFAULT_ACCENT,
  accentSwatch,
  applyAccent,
  applyTheme,
  getCurrentAccent,
  getCurrentTheme,
  subscribeTheme,
  type Accent,
  type Theme,
} from "@/lib/theme";
import { useWinter } from "@/hooks/use-season";
import { setWinterEnabled } from "@/lib/season";
import { cn } from "@/lib/utils";

/**
 * Üst çubukta görünüm butonu. Basınca küçük bir panel açılır:
 *   - Açık / Koyu tema
 *   - Hazır renkler (Kurumsal, Mavi, Lila, Pembe …)
 * Seçim anında uygulanır ve bu tarayıcıda hatırlanır.
 */
export function ThemeToggle({ className }: { className?: string }) {
  // Sunucuda tema bilinmez; ilk çizimde varsayılanlar, tarayıcıda gerçeği okunur
  const theme = useSyncExternalStore<Theme>(
    subscribeTheme,
    getCurrentTheme,
    () => "light",
  );
  const accent = useSyncExternalStore<Accent>(
    subscribeTheme,
    getCurrentAccent,
    () => DEFAULT_ACCENT,
  );

  const winter = useWinter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Sayfa değişince panel kapansın
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(false);
  }, [pathname]);

  // Dışarı tıklayınca ya da Esc'e basınca panel kapanır
  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const themes: { value: Theme; label: string; icon: typeof Sun }[] = [
    { value: "light", label: "Açık", icon: Sun },
    { value: "dark", label: "Koyu", icon: Moon },
  ];

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Görünüm: tema ve renk"
        title="Görünüm"
        className={cn(
          "flex size-10 items-center justify-center rounded-xl border text-sidebar-foreground transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none sm:size-[50px]",
          open
            ? "border-white/30 bg-white/15"
            : "border-white/15 bg-white/5 hover:border-white/30 hover:bg-white/10",
        )}
      >
        <Palette className="size-[18px] sm:size-5" aria-hidden />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Görünüm"
          className="absolute top-full right-0 z-50 mt-2 w-64 rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-lg animate-in fade-in slide-in-from-top-1"
        >
          <p className="mb-2 text-xs font-medium text-muted-foreground">Tema</p>
          <div
            role="radiogroup"
            aria-label="Tema"
            className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
          >
            {themes.map(({ value, label, icon: Icon }) => {
              const selected = theme === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => applyTheme(value)}
                  className={cn(
                    "flex h-9 items-center justify-center gap-2 rounded-md text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    selected
                      ? "bg-card font-medium text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="size-4" aria-hidden />
                  {label}
                </button>
              );
            })}
          </div>

          <p className="mt-4 mb-2 text-xs font-medium text-muted-foreground">Renk</p>
          <div role="radiogroup" aria-label="Renk" className="grid grid-cols-4 gap-x-1 gap-y-2">
            {ACCENTS.map((item) => {
              const selected = accent === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => applyAccent(item.id)}
                  className="group flex flex-col items-center gap-1 rounded-lg py-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <span
                    aria-hidden
                    style={{ backgroundColor: accentSwatch(item) }}
                    className={cn(
                      "flex size-8 items-center justify-center rounded-full text-white ring-offset-2 ring-offset-popover transition-shadow",
                      selected ? "ring-2 ring-foreground/70" : "group-hover:ring-2 group-hover:ring-border",
                    )}
                  >
                    {selected && <Check className="size-4" strokeWidth={3} />}
                  </span>
                  <span
                    className={cn(
                      "text-[11px] leading-tight",
                      selected ? "font-medium text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Yalnızca kış teması günlerinde görünür */}
          {winter.inSeason && (
            <button
              type="button"
              role="switch"
              aria-checked={winter.enabled}
              onClick={() => setWinterEnabled(!winter.enabled)}
              className="mt-4 flex h-10 w-full items-center gap-2 rounded-lg bg-muted px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <Snowflake className="size-4 text-ring" aria-hidden />
              Kar ve ışıklar
              <span className="ml-auto text-xs font-medium text-muted-foreground">
                {winter.enabled ? "Açık" : "Kapalı"}
              </span>
            </button>
          )}

          <p className="mt-3 text-[11px] leading-snug text-muted-foreground">
            Seçimin bu tarayıcıda hatırlanır.
          </p>
        </div>
      )}
    </div>
  );
}
