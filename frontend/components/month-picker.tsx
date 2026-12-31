"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";

const MONTHS = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];

/**
 * Ay seçici: üstte yıl, altında on iki ay. Yıllar geçse de boyu değişmez.
 * value ve min "2026-12" biçimindedir; min'den önceki aylar seçilemez.
 */
export function MonthPicker({
  value,
  current,
  min,
  onChange,
}: {
  value: string;
  /** İçinde bulunulan ay; çerçeveyle belli olur */
  current: string;
  min: string;
  onChange: (month: string) => void;
}) {
  const [year, index] = value.split("-").map(Number);
  /** Açıkken görünen yıl; null: kapalı */
  const [shownYear, setShownYear] = useState<number | null>(null);
  const open = shownYear !== null;
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Dışarı tıklanınca kapanır
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setShownYear(null);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  const arrow =
    "flex size-9 cursor-pointer items-center justify-center rounded-lg hover:bg-muted disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent";
  return (
    <div
      ref={rootRef}
      className="relative"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.preventDefault();
        setShownYear(null);
        buttonRef.current?.focus();
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Ay seç: ${MONTHS[index - 1]} ${year}`}
        onClick={() => setShownYear(open ? null : year)}
        className="flex h-9 w-40 cursor-pointer items-center justify-between gap-2 rounded-lg border-2 border-teal-600 bg-background px-2.5 text-base font-semibold"
      >
        {MONTHS[index - 1]} {year}
        <ChevronDown className="size-4 shrink-0" aria-hidden />
      </button>
      {shownYear !== null && (
        <div
          role="dialog"
          aria-label="Ay seç"
          className="absolute top-full left-0 z-40 mt-1 w-72 rounded-xl border border-border bg-card p-3 shadow-lg max-sm:-left-11"
        >
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              aria-label="Önceki yıl"
              disabled={`${shownYear - 1}-12` < min}
              onClick={() => setShownYear(shownYear - 1)}
              className={arrow}
            >
              <ChevronLeft className="size-5" aria-hidden />
            </button>
            <span className="text-base font-semibold" aria-live="polite">
              {shownYear}
            </span>
            <button
              type="button"
              aria-label="Sonraki yıl"
              onClick={() => setShownYear(shownYear + 1)}
              className={arrow}
            >
              <ChevronRight className="size-5" aria-hidden />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {MONTHS.map((name, order) => {
              const month = `${shownYear}-${String(order + 1).padStart(2, "0")}`;
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={month === value}
                  aria-label={`${name} ${shownYear}`}
                  disabled={month < min}
                  onClick={() => {
                    setShownYear(null);
                    buttonRef.current?.focus();
                    onChange(month);
                  }}
                  className={cn(
                    "h-10 cursor-pointer rounded-lg border border-transparent text-sm hover:bg-muted disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent",
                    month === current && "border-teal-600 font-semibold",
                    month === value &&
                      "bg-primary font-semibold text-primary-foreground hover:bg-primary",
                  )}
                >
                  {name}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
