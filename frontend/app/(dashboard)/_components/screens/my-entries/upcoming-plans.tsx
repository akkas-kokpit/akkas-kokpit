"use client";

import { useMemo } from "react";

import {
  formatDayLong,
  relativeDayLabel,
  type DailyEntry,
} from "@/lib/daily-entries";
import { cn } from "@/lib/utils";

interface UpcomingPlansProps {
  entries: DailyEntry[];
  today: string;
  selected: string;
  onSelect: (date: string) => void;
}

export function UpcomingPlans({
  entries,
  today,
  selected,
  onSelect,
}: UpcomingPlansProps) {
  const groups = useMemo(() => {
    const byDate = new Map<string, DailyEntry[]>();

    for (const entry of entries) {
      const list = byDate.get(entry.entryDate) ?? [];
      list.push(entry);
      byDate.set(entry.entryDate, list);
    }

    return [...byDate.entries()].map(([date, items]) => ({ date, items }));
  }, [entries]);

  return (
    <section
      aria-labelledby="upcoming-title"
      className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5"
    >
      <h2 id="upcoming-title" className="text-base font-semibold">
        Yaklaşan planların
      </h2>

      {groups.length === 0 ? (
        <p className="text-sm leading-relaxed text-muted-foreground">
          İleri tarihli planın yok. Takvimden yarını seçip plan ekleyebilirsin.
        </p>
      ) : (
        <ul className="-mx-2 flex flex-col gap-1">
          {groups.map(({ date, items }) => (
            <li key={date}>
              <button
                type="button"
                onClick={() => onSelect(date)}
                aria-current={date === selected ? "date" : undefined}
                className={cn(
                  "flex w-full flex-col gap-1.5 rounded-xl px-3 py-3 text-left transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  date === selected && "bg-secondary",
                )}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium">
                    {relativeDayLabel(date, today) ?? formatDayLong(date)}
                  </span>
                  <span className="text-xs text-subtle">
                    {items.length} plan
                  </span>
                </span>
                {items.slice(0, 2).map((entry) => (
                  <span
                    key={entry.id}
                    className="line-clamp-2 text-[13px] leading-snug text-muted-foreground"
                  >
                    {entry.description}
                  </span>
                ))}
                {items.length > 2 && (
                  <span className="text-xs text-subtle">
                    {items.length - 2} plan daha
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
