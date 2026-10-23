"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";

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

const WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

/** "2026-10-16" → { year, month (0-11), day } */
function parseIso(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return { year, month: month - 1, day };
}

function toIso(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Tarih seçici: tarihe tıklayınca altında küçük bir takvim açılır.
 * Tarihler "YYYY-MM-DD" biçiminde; `max` sonrasındaki günler seçilemez.
 */
export function DatePicker({
  value,
  max,
  label,
  sublabel,
  onSelect,
}: {
  /** Seçili gün (YYYY-MM-DD) */
  value: string;
  /** Seçilebilecek en son gün, genelde bugün (YYYY-MM-DD) */
  max: string;
  /** Butonda görünen yazı, ör. "16 Ekim Cuma" */
  label: string;
  /** Altındaki küçük yazı, ör. "Bugün", "Dün" */
  sublabel?: string | null;
  onSelect: (date: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = parseIso(value);
  const limit = parseIso(max);
  const [view, setView] = useState({
    year: selected.year,
    month: selected.month,
  });
  const ref = useRef<HTMLDivElement>(null);

  // Her açılışta seçili günün ayından başla.
  function toggle() {
    if (!open) setView({ year: selected.year, month: selected.month });
    setOpen((value) => !value);
  }

  useEffect(() => {
    if (!open) return;

    function handlePointer(event: MouseEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    }

    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);

    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  /** Takvim hücreleri: Pazartesi'den başlayan haftalar, boşluklar null */
  const cells = useMemo(() => {
    const firstWeekday = (new Date(view.year, view.month, 1).getDay() + 6) % 7;
    const daysInMonth = new Date(view.year, view.month + 1, 0).getDate();
    const result: (number | null)[] = Array(firstWeekday).fill(null);

    for (let day = 1; day <= daysInMonth; day++) result.push(day);
    while (result.length % 7 !== 0) result.push(null);

    return result;
  }, [view]);

  const isLastMonth =
    view.year > limit.year ||
    (view.year === limit.year && view.month >= limit.month);

  function shiftMonth(delta: number) {
    setView(({ year, month }) => {
      const next = new Date(year, month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  }

  function choose(iso: string) {
    setOpen(false);
    if (iso !== value) onSelect(iso);
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Tarih seç, seçili: ${label}`}
        className={cn(
          "flex min-w-[124px] items-center justify-center gap-1.5 rounded-md px-2 py-1 leading-tight transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          open && "bg-secondary",
        )}
      >
        <CalendarDays className="size-3.5 shrink-0 text-subtle" aria-hidden />
        <span className="text-center">
          <span className="block text-sm font-medium capitalize">{label}</span>
          {sublabel && (
            <span className="block text-[11px] text-subtle">{sublabel}</span>
          )}
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Takvim"
          className="absolute right-1/2 top-full z-40 mt-2 w-[268px] translate-x-1/2 rounded-xl border border-border bg-card p-3 shadow-lg"
        >
          {/* Ay başlığı */}
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label="Önceki ay"
              className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <ChevronLeft className="size-4" aria-hidden />
            </button>
            <span className="text-sm font-semibold">
              {MONTHS[view.month]} {view.year}
            </span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              disabled={isLastMonth}
              aria-label="Sonraki ay"
              className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-30"
            >
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>

          {/* Gün adları */}
          <div className="grid grid-cols-7 text-center text-[11px] font-medium text-subtle">
            {WEEKDAYS.map((day) => (
              <span key={day} className="py-1">
                {day}
              </span>
            ))}
          </div>

          {/* Günler */}
          <div className="grid grid-cols-7 gap-0.5">
            {cells.map((day, index) => {
              if (day === null) return <span key={`e${index}`} />;

              const iso = toIso(view.year, view.month, day);
              const isSelected = iso === value;
              const isMax = iso === max;
              const isFuture = iso > max;
              const isWeekend = index % 7 >= 5;

              return (
                <button
                  key={iso}
                  type="button"
                  disabled={isFuture}
                  onClick={() => choose(iso)}
                  aria-pressed={isSelected}
                  aria-label={`${day} ${MONTHS[view.month]} ${view.year}`}
                  className={cn(
                    "flex h-8 items-center justify-center rounded-md text-[13px] tabular-nums transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    isSelected
                      ? "bg-teal-600 font-semibold text-white hover:bg-teal-600"
                      : "hover:bg-secondary",
                    !isSelected && isMax && "font-semibold text-teal-700 ring-1 ring-teal-500/50 ring-inset dark:text-teal-300",
                    !isSelected && !isMax && isWeekend && "text-muted-foreground",
                    isFuture && "pointer-events-none opacity-25",
                  )}
                >
                  {day}
                </button>
              );
            })}
          </div>

          {/* Alt kısım */}
          <div className="mt-2 flex justify-end border-t border-border pt-2">
            <button
              type="button"
              onClick={() => choose(max)}
              className="h-8 rounded-md px-2.5 text-xs font-medium text-teal-700 hover:bg-teal-500/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:text-teal-300"
            >
              Bugüne git
            </button>
          </div>
        </div>
      )}
    </div>
  );
}