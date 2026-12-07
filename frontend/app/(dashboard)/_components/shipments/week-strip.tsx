"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { addDays, startOfWeek } from "@/lib/daily-entries";
import { SHIPMENTS_CHANGED_EVENT, fetchShipmentDayCounts } from "@/lib/shipments";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

function rangeTitle(from: string, to: string): string {
    const fmt = (date: string, opts: Intl.DateTimeFormatOptions) =>
        new Intl.DateTimeFormat("tr-TR", { ...opts, timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
    const sameMonth = from.slice(0, 7) === to.slice(0, 7);
    return sameMonth
        ? `${Number(from.slice(8))} – ${fmt(to, { day: "numeric", month: "long", year: "numeric" })}`
        : `${fmt(from, { day: "numeric", month: "short" })} – ${fmt(to, { day: "numeric", month: "short", year: "numeric" })}`;
}

/**
 * Teslim edilenler hafta şeridi: Ziyaretçiler ekranındaki şeritle aynı görünümde
 * 7 gün. Her günde o gün kapanan (teslim edilen, ulaşan, yönlendirilen, iade,
 * iptal) kargo sayısı görünür. Gelecek günler seçilemez.
 */
export function ShipmentWeekStrip({
    day,
    today,
    locationId,
    reloadKey,
    onChange,
}: {
    day: string;
    today: string;
    locationId?: number;
    /** Ekran verisi yenilendikçe artar; şerit de yeniden yüklenir */
    reloadKey: number;
    onChange: (day: string) => void;
}) {
    const weekStart = startOfWeek(day);
    const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
    const weekEnd = days[6];
    const [counts, setCounts] = useState<Record<string, number>>({});
    const [eventKey, setEventKey] = useState(0);

    useEffect(() => {
        const reload = () => setEventKey((k) => k + 1);
        window.addEventListener(SHIPMENTS_CHANGED_EVENT, reload);
        return () => window.removeEventListener(SHIPMENTS_CHANGED_EVENT, reload);
    }, []);

    useEffect(() => {
        let cancelled = false;
        fetchShipmentDayCounts({ from: weekStart, to: weekEnd, locationId })
            .then((result) => {
                if (!cancelled) setCounts(result);
            })
            .catch(() => {
                // Şerit yalnızca özet; hata ana listede gösterilir
            });
        return () => {
            cancelled = true;
        };
    }, [weekStart, weekEnd, locationId, reloadKey, eventKey]);

    const nextWeek = addDays(day, 7);

    return (
        <div className="flex flex-col gap-1.5 rounded-2xl border border-border bg-card px-2 py-1.5">
            <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon-sm" onClick={() => onChange(addDays(day, -7))} aria-label="Önceki hafta">
                    <ChevronLeft aria-hidden />
                </Button>
                <h2 className="min-w-40 text-center text-sm font-semibold">{rangeTitle(weekStart, weekEnd)}</h2>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    // Gelecekte kapanan kargo olmaz: en fazla bugüne gidilir
                    onClick={() => onChange(nextWeek > today ? today : nextWeek)}
                    disabled={weekEnd >= today}
                    aria-label="Sonraki hafta"
                >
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
                    const count = counts[date] ?? 0;
                    const isSelected = date === day;
                    const isToday = date === today;
                    const isFuture = date > today;
                    const isWeekend = i >= 5;
                    return (
                        <button
                            key={date}
                            type="button"
                            onClick={() => onChange(date)}
                            disabled={isFuture}
                            aria-pressed={isSelected}
                            aria-label={`${WEEKDAYS[i]} ${Number(date.slice(8))}, ${count} kargo`}
                            className={cn(
                                "flex min-h-12 flex-col gap-1 p-1.5 text-left transition-colors",
                                isWeekend ? "bg-secondary/30" : "bg-card",
                                isFuture ? "cursor-default opacity-50" : "hover:bg-secondary/60",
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
                                {count > 0 && (
                                    <span className="rounded-full bg-sky-500/15 px-1.5 text-[11px] font-semibold text-sky-700 tabular-nums dark:text-sky-300">
                                        {count}
                                    </span>
                                )}
                            </span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}