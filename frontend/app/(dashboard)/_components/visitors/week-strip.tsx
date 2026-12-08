"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import type { ColorOf } from "@/app/(dashboard)/_components/visitors/room-colors";
import { Button } from "@/components/ui/button";
import { addDays, startOfWeek } from "@/lib/daily-entries";
import { cn } from "@/lib/utils";
import { VISITORS_CHANGED_EVENT, fetchVisitHistory, istanbulDate, type Visit } from "@/lib/visitors";

const WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
/** Bir gün karesinde gösterilen en fazla renkli nokta */
const DOT_LIMIT = 8;

function rangeTitle(from: string, to: string): string {
    const fmt = (date: string, opts: Intl.DateTimeFormatOptions) =>
        new Intl.DateTimeFormat("tr-TR", { ...opts, timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
    const sameMonth = from.slice(0, 7) === to.slice(0, 7);
    return sameMonth
        ? `${Number(from.slice(8))} – ${fmt(to, { day: "numeric", month: "long", year: "numeric" })}`
        : `${fmt(from, { day: "numeric", month: "short" })} – ${fmt(to, { day: "numeric", month: "short", year: "numeric" })}`;
}

/**
 * Hafta şeridi: takvimin gün kareleriyle aynı görünümde 7 gün. Her günde o
 * günün ziyaretleri toplantı yeri rengiyle nokta olarak görünür. Ekranın tek
 * gün seçicisi (takvim sekmesi dışında).
 */
export function WeekStrip({
    day,
    today,
    locationId,
    colorOf,
    reloadKey,
    onChange,
}: {
    day: string;
    today: string;
    locationId?: number;
    colorOf: ColorOf;
    /** Ekran verisi yenilendikçe artar; şerit de yeniden yüklenir */
    reloadKey: number;
    onChange: (day: string) => void;
}) {
    const weekStart = startOfWeek(day);
    const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
    const weekEnd = days[6];
    const [visits, setVisits] = useState<Visit[]>([]);
    const [eventKey, setEventKey] = useState(0);

    useEffect(() => {
        const reload = () => setEventKey((k) => k + 1);
        window.addEventListener(VISITORS_CHANGED_EVENT, reload);
        return () => window.removeEventListener(VISITORS_CHANGED_EVENT, reload);
    }, []);

    useEffect(() => {
        let cancelled = false;
        fetchVisitHistory({ from: weekStart, to: weekEnd })
            .then((list) => {
                if (!cancelled) setVisits(list);
            })
            .catch(() => {
                // Şerit yalnızca özet; hata ana listede gösterilir
            });
        return () => {
            cancelled = true;
        };
    }, [weekStart, weekEnd, reloadKey, eventKey]);

    const byDay = useMemo(() => {
        const map = new Map<string, Visit[]>();
        for (const visit of visits) {
            if (visit.status === "CANCELLED") continue;
            if (locationId && visit.location.id !== locationId) continue;
            const at = visit.checkedInAt ?? visit.expectedAt;
            if (!at) continue;
            const key = istanbulDate(at);
            const list = map.get(key) ?? [];
            list.push(visit);
            map.set(key, list);
        }
        return map;
    }, [visits, locationId]);

    return (
        <div className="flex flex-col gap-1.5 rounded-2xl border border-border bg-card px-2 py-1.5">
            <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon-sm" onClick={() => onChange(addDays(day, -7))} aria-label="Önceki hafta">
                    <ChevronLeft aria-hidden />
                </Button>
                <h2 className="min-w-40 text-center text-sm font-semibold">{rangeTitle(weekStart, weekEnd)}</h2>
                <Button variant="ghost" size="icon-sm" onClick={() => onChange(addDays(day, 7))} aria-label="Sonraki hafta">
                    <ChevronRight aria-hidden />
                </Button>
                {day !== today && (
                    <Button variant="outline" size="default" className="ml-auto" onClick={() => onChange(today)}>
                        Bugüne dön
                    </Button>
                )}
            </div>

            <div className="grid grid-cols-7 gap-px overflow-hidden rounded-xl border border-border bg-border">
                {days.map((date, i) => {
                    const list = byDay.get(date) ?? [];
                    const isSelected = date === day;
                    const isToday = date === today;
                    const isWeekend = i >= 5;
                    return (
                        <button
                            key={date}
                            type="button"
                            onClick={() => onChange(date)}
                            aria-pressed={isSelected}
                            aria-label={`${WEEKDAYS[i]} ${Number(date.slice(8))}, ${list.length} ziyaret`}
                            className={cn(
                                "flex min-h-12 flex-col gap-1 p-1.5 text-left transition-colors",
                                isWeekend ? "bg-secondary/30" : "bg-card",
                                "hover:bg-secondary/60",
                                isSelected && "relative z-[1] ring-2 ring-primary ring-inset",
                            )}
                        >
                            <span className="flex items-center justify-between gap-1">
                                <span className="flex items-center gap-1">
                                    <span
                                        className={cn(
                                            "text-[11px] font-medium",
                                            isWeekend ? "text-subtle" : "text-muted-foreground",
                                        )}
                                    >
                                        {WEEKDAYS[i]}
                                    </span>
                                    <span
                                        className={cn(
                                            "flex size-5 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums",
                                            isToday ? "bg-primary text-primary-foreground" : "text-foreground",
                                        )}
                                    >
                                        {Number(date.slice(8))}
                                    </span>
                                </span>
                                {list.length > 0 && (
                                    <span className="rounded-full bg-sky-500/15 px-1.5 text-[11px] font-semibold text-sky-700 tabular-nums dark:text-sky-300">
                                        {list.length}
                                    </span>
                                )}
                            </span>
                            {list.length > 0 && (
                                <span className="flex flex-wrap gap-0.5">
                                    {list.slice(0, DOT_LIMIT).map((visit) => (
                                        <span
                                            key={visit.id}
                                            className={cn("size-1.5 rounded-full", colorOf(visit.room?.id).dot)}
                                            aria-hidden
                                        />
                                    ))}
                                </span>
                            )}
                        </button>
                    );
                })}
            </div>
        </div>
    );
}