"use client";

import { useMemo } from "react";

import { addDays, formatDayLong, type DailyEntry } from "@/lib/daily-entries";
import { cn } from "@/lib/utils";

interface UpcomingPlansProps {
  entries: DailyEntry[];
  today: string;
  selected: string;
  onSelect: (date: string) => void;
}

/** Sadece yarının planlarını gösterir */
export function UpcomingPlans({
  entries,
  today,
  selected,
  onSelect,
}: UpcomingPlansProps) {
  const tomorrow = addDays(today, 1);

  const items = useMemo(
    () => entries.filter((entry) => entry.entryDate === tomorrow),
    [entries, tomorrow],
  );

  if (selected !== today) return null;

  return (
    <section
      aria-labelledby="upcoming-title"
      className="flex flex-col gap-2 rounded-xl border border-border bg-card px-4 py-3.5"
    >
      <h2 id="upcoming-title" className="text-sm font-semibold">
        Yarının planı
      </h2>

      {items.length === 0 ? (
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          Yarın için planın yok.{" "}
          <button
            type="button"
            onClick={() => onSelect(tomorrow)}
            className="font-medium text-foreground underline-offset-4 hover:underline"
          >
            Plan ekle
          </button>
        </p>
      ) : (
        <button
          type="button"
          onClick={() => onSelect(tomorrow)}
          aria-current={tomorrow === selected ? "date" : undefined}
          className={cn(
            "-mx-2 flex flex-col gap-1 rounded-lg px-2 py-2 text-left transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            tomorrow === selected && "bg-secondary",
          )}
        >
          <span className="flex items-baseline justify-between gap-2">
            <span className="text-[13px] text-subtle capitalize">
              {formatDayLong(tomorrow)}
            </span>
            <span className="shrink-0 text-xs text-subtle">
              {items.length} plan
            </span>
          </span>
          {items.map((entry) => (
            <span
              key={entry.id}
              className="line-clamp-2 text-[13px] leading-snug text-muted-foreground"
            >
              {entry.description}
            </span>
          ))}
        </button>
      )}
    </section>
  );
}