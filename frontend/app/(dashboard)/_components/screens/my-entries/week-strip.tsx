"use client";

import { ChevronLeft, ChevronRight, Lock } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  addDays,
  dayOfMonth,
  formatDayLong,
  formatWeekRange,
  formatWeekdayShort,
  startOfWeek,
} from "@/lib/daily-entries";
import { cn } from "@/lib/utils";

interface WeekStripProps {
  selected: string;
  today: string;
  markedDates: Set<string>;
  onSelect: (date: string) => void;
}

export function WeekStrip({
  selected,
  today,
  markedDates,
  onSelect,
}: WeekStripProps) {
  const weekStart = startOfWeek(selected);
  const days = Array.from({ length: 7 }, (_, index) =>
    addDays(weekStart, index),
  );

  return (
    <nav aria-label="Gün seçimi" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {formatWeekRange(weekStart)}
        </p>

        <div className="flex flex-wrap items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            aria-label="Önceki hafta"
            onClick={() => onSelect(addDays(selected, -7))}
            className="h-8 w-8 p-0"
          >
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onSelect(today)}
            disabled={selected === today}
            className="h-8 px-3"
          >
            Bugün
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Sonraki hafta"
            onClick={() => onSelect(addDays(selected, 7))}
            className="h-8 w-8 p-0"
          >
            <ChevronRight className="size-4" aria-hidden />
          </Button>

          <label htmlFor="jump-to-date" className="sr-only">
            Tarihe git
          </label>
          <input
            id="jump-to-date"
            type="date"
            value={selected}
            onChange={(event) => {
              if (event.target.value) onSelect(event.target.value);
            }}
            className="h-8 rounded-lg border border-input bg-popover px-2 text-sm [color-scheme:dark]"
          />
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
        {days.map((date) => {
          const isSelected = date === selected;
          const isToday = date === today;
          const isPast = date < today;
          const hasPlan = markedDates.has(date);

          const description = [
            formatDayLong(date),
            isToday && "bugün",
            isPast && "kilitli",
            hasPlan && "planın var",
          ]
            .filter(Boolean)
            .join(", ");

          return (
            <button
              key={date}
              type="button"
              onClick={() => onSelect(date)}
              aria-pressed={isSelected}
              aria-label={description}
              className={cn(
                "flex flex-col items-center gap-0.5 rounded-lg border px-1 py-1.5 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                isSelected
                  ? "border-primary bg-primary text-primary-foreground"
                  : isToday
                    ? "border-ring bg-card"
                    : "border-border bg-card hover:border-ring",
                isPast && !isSelected && "text-muted-foreground",
              )}
            >
              <span className="text-[11px] capitalize">
                {formatWeekdayShort(date)}
              </span>
              <span className="text-base leading-tight font-semibold tabular-nums">
                {dayOfMonth(date)}
              </span>
              <span className="flex h-2.5 items-center" aria-hidden>
                {isPast ? (
                  <Lock className="size-2.5 opacity-60" />
                ) : hasPlan ? (
                  <span className="size-1.5 rounded-full bg-current" />
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}