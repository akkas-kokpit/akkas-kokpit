"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, CircleAlert, Pencil, X } from "lucide-react";

import {
    NO_ROOM_COLOR,
    useRoomColors,
    type ColorOf,
} from "@/app/(dashboard)/_components/visitors/room-colors";
import { Button } from "@/components/ui/button";
import { addDays, startOfWeek } from "@/lib/daily-entries";
import { cn } from "@/lib/utils";
import {
    VISITORS_CHANGED_EVENT,
    VISIT_STATUS_LABELS,
    VISIT_STATUS_STYLES,
    fetchVisitHistory,
    istanbulDate,
    personName,
    visitTime,
    type Visit,
    type VisitOptions,
} from "@/lib/visitors";

/** Geçmiş uç noktasının en fazla döndürdüğü kayıt sayısı (backend HISTORY_LIMIT) */
const FETCH_LIMIT = 500;
/** Bir gün hücresinde gösterilen en fazla ziyaret; fazlası "+N daha" olur */
const CELL_LIMIT = 3;

const WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

/** Ziyaretin takvimdeki zamanı: giriş yaptıysa giriş, yoksa beklenen saat */
function visitAt(visit: Visit): string | null {
    return visit.checkedInAt ?? visit.expectedAt;
}

function monthStart(date: string): string {
    return `${date.slice(0, 7)}-01`;
}

function addMonths(date: string, months: number): string {
    const [y, m] = date.split("-").map(Number);
    const value = new Date(Date.UTC(y, m - 1 + months, 1));
    return value.toISOString().slice(0, 10);
}

function monthTitle(date: string): string {
    return new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric", timeZone: "UTC" }).format(
        new Date(`${date}T00:00:00Z`),
    );
}

function longDay(date: string): string {
    return new Intl.DateTimeFormat("tr-TR", {
        day: "numeric",
        month: "long",
        weekday: "long",
        timeZone: "UTC",
    }).format(new Date(`${date}T00:00:00Z`));
}

/**
 * Ziyaretçi takvimi. Ay görünümünde her günün ziyaretleri toplantı yerinin
 * rengiyle görünür; bir güne tıklanınca sağda o günün detay paneli açılır
 * (Liste: saate göre, Çizelge: toplantı yerlerinin doluluğu). Seçilen gün
 * ekranın gün seçicisiyle ortaktır.
 *
 * `source` verilirse takvim kendisi yüklemez, verilen ziyaretleri gösterir
 * (Ziyaretçilerim: çalışanın yalnızca kendi ziyaretleri).
 */
export function VisitorCalendar({
    day,
    today,
    locationId,
    options,
    onSelectDay,
    source,
    onEdit,
    onCancel,
}: {
    day: string;
    today: string;
    locationId?: number;
    options: VisitOptions | null;
    onSelectDay: (day: string) => void;
    /** Dışarıdan gelen ziyaret listesi; null = yükleniyor */
    source?: Visit[] | null;
    /** Verilmezse düzenleme düğmesi görünmez */
    onEdit?: (visit: Visit) => void;
    /** Verilirse beklenen ziyaretlerde "İptal" düğmesi görünür */
    onCancel?: (visit: Visit) => void;
}) {
    const [month, setMonth] = useState(() => monthStart(day));
    const [roomFilter, setRoomFilter] = useState<string>("all");
    const [fetchedVisits, setFetchedVisits] = useState<Visit[] | null>(null);
    const external = source !== undefined;
    const visits = external ? source : fetchedVisits;
    const [error, setError] = useState<string | null>(null);
    const [reloadKey, setReloadKey] = useState(0);
    // Gün detay paneli: sayfa açılınca seçili gün (bugün) için açık gelir
    const [detailOpen, setDetailOpen] = useState(true);

    function selectDay(date: string) {
        onSelectDay(date);
        setDetailOpen(true);
    }

    // Gün seçicide başka aya geçilirse takvim de o aya gider
    const dayMonth = monthStart(day);
    const [shownDayMonth, setShownDayMonth] = useState(dayMonth);
    if (dayMonth !== shownDayMonth) {
        setShownDayMonth(dayMonth);
        setMonth(dayMonth);
    }

    // Pazartesiden başlayan 6 haftalık ızgara
    const gridStart = startOfWeek(month);
    const gridDays = useMemo(() => Array.from({ length: 42 }, (_, i) => addDays(gridStart, i)), [gridStart]);
    const gridEnd = gridDays[gridDays.length - 1];

    useEffect(() => {
        const reload = () => setReloadKey((k) => k + 1);
        window.addEventListener(VISITORS_CHANGED_EVENT, reload);
        return () => window.removeEventListener(VISITORS_CHANGED_EVENT, reload);
    }, []);

    useEffect(() => {
        if (external) return;
        let cancelled = false;
        fetchVisitHistory({ from: gridStart, to: gridEnd })
            .then((list) => {
                if (cancelled) return;
                setFetchedVisits(list);
                setError(null);
            })
            .catch((err) => {
                if (!cancelled) setError(err instanceof Error ? err.message : "Takvim yüklenemedi.");
            });
        return () => {
            cancelled = true;
        };
    }, [gridStart, gridEnd, reloadKey, external]);

    // Seçilen lokasyonun (yoksa tümünün) toplantı yerleri, sabit renk sırasıyla
    const rooms = useMemo(() => {
        const locations = (options?.locations ?? []).filter((l) => !locationId || l.id === locationId);
        const showLocation = locations.length > 1;
        return locations.flatMap((l) =>
            l.rooms.map((r) => ({
                id: r.id,
                name: r.name,
                label: showLocation ? `${r.name} · ${l.name}` : r.name,
                capacity: r.capacity,
            })),
        );
    }, [options, locationId]);

    const colorOf = useRoomColors(options);

    // Güne göre gruplanmış, filtrelenmiş ziyaretler (iptaller hariç)
    const byDay = useMemo(() => {
        const map = new Map<string, Visit[]>();
        for (const visit of visits ?? []) {
            if (visit.status === "CANCELLED") continue;
            if (locationId && visit.location.id !== locationId) continue;
            if (roomFilter === "none" && visit.room) continue;
            if (roomFilter !== "all" && roomFilter !== "none" && visit.room?.id !== Number(roomFilter)) continue;
            const at = visitAt(visit);
            if (!at) continue;
            const key = istanbulDate(at);
            const list = map.get(key) ?? [];
            list.push(visit);
            map.set(key, list);
        }
        for (const list of map.values()) {
            list.sort((a, b) => (visitAt(a) ?? "").localeCompare(visitAt(b) ?? ""));
        }
        return map;
    }, [visits, locationId, roomFilter]);

    const monthVisitCount = useMemo(() => {
        let count = 0;
        for (const [key, list] of byDay) if (key.startsWith(month.slice(0, 7))) count += list.length;
        return count;
    }, [byDay, month]);

    const selectedVisits = byDay.get(day) ?? [];
    const truncated = !external && visits !== null && visits.length >= FETCH_LIMIT;

    return (
        <div className="flex flex-col">
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-2 py-1">
                <Button variant="ghost" size="icon-lg" onClick={() => setMonth(addMonths(month, -1))} aria-label="Önceki ay">
                    <ChevronLeft aria-hidden />
                </Button>
                <h2 className="min-w-36 text-center text-base font-semibold capitalize">{monthTitle(month)}</h2>
                <Button variant="ghost" size="icon-lg" onClick={() => setMonth(addMonths(month, 1))} aria-label="Sonraki ay">
                    <ChevronRight aria-hidden />
                </Button>
                {/* Ekranın tek gün seçicisi bu takvim: "Bugüne dön" burada */}
                {(month !== monthStart(today) || day !== today) && (
                    <Button
                        variant="outline"
                        size="default"
                        onClick={() => {
                            setMonth(monthStart(today));
                            selectDay(today);
                        }}
                    >
                        Bugüne dön
                    </Button>
                )}
                <span className="text-xs text-muted-foreground">{monthVisitCount} ziyaret</span>

                <select
                    aria-label="Toplantı yeri"
                    value={roomFilter}
                    onChange={(e) => setRoomFilter(e.target.value)}
                    className="ml-auto h-8 rounded-lg border border-input bg-background px-2.5 text-sm"
                >
                    <option value="all">Tüm toplantı yerleri</option>
                    {rooms.map((room) => (
                        <option key={room.id} value={room.id}>
                            {room.label}
                        </option>
                    ))}
                    <option value="none">Yer belirtilmemiş</option>
                </select>
            </div>

            {rooms.length > 0 && (
                <ul className="flex flex-wrap gap-x-3 gap-y-0.5 border-b border-border px-3 py-1 text-[11px] text-muted-foreground">
                    {rooms.map((room) => (
                        <li key={room.id} className="flex items-center gap-1.5">
                            <span className={cn("size-2 rounded-full", colorOf(room.id).dot)} aria-hidden />
                            {room.label}
                        </li>
                    ))}
                    <li className="flex items-center gap-1.5">
                        <span className={cn("size-2 rounded-full", NO_ROOM_COLOR.dot)} aria-hidden />
                        Yer belirtilmemiş
                    </li>
                </ul>
            )}

            {error && (
                <p className="flex items-start gap-2 px-3 py-2 text-sm text-destructive">
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    {error}
                </p>
            )}
            {truncated && (
                <p className="flex items-start gap-2 px-3 py-2 text-xs text-warning">
                    <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                    Bu ayda çok kayıt var; takvimde ilk {FETCH_LIMIT} kayıt gösteriliyor.
                </p>
            )}

            <div className={cn("grid", detailOpen && "lg:grid-cols-[minmax(0,1fr)_17rem]")}>
                {/* Ay ızgarası */}
                <div className="min-w-0 p-2">
                    <div className="grid grid-cols-7 gap-px overflow-hidden rounded-xl border border-border bg-border">
                        {WEEKDAYS.map((name, i) => (
                            <div
                                key={name}
                                className={cn(
                                    "bg-secondary/60 px-2 py-1 text-xs font-medium text-muted-foreground",
                                    i >= 5 && "text-subtle",
                                )}
                            >
                                {name}
                            </div>
                        ))}
                        {gridDays.map((date, i) => {
                            const inMonth = date.startsWith(month.slice(0, 7));
                            const list = byDay.get(date) ?? [];
                            const isSelected = date === day;
                            const isToday = date === today;
                            const isWeekend = i % 7 >= 5;
                            return (
                                <button
                                    key={date}
                                    type="button"
                                    onClick={() => selectDay(date)}
                                    aria-pressed={isSelected}
                                    aria-label={`${longDay(date)}, ${list.length} ziyaret`}
                                    className={cn(
                                        "flex min-h-12 flex-col gap-0.5 p-1 text-left transition-colors sm:min-h-[5.25rem] md:min-h-[4.25rem]",
                                        inMonth ? (isWeekend ? "bg-secondary/30" : "bg-card") : "bg-card/60",
                                        "hover:bg-secondary/60",
                                        isSelected && "relative z-[1] ring-2 ring-primary ring-inset",
                                    )}
                                >
                                    <span className="flex items-center justify-between gap-1">
                                        <span
                                            className={cn(
                                                "flex size-5 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums",
                                                isToday
                                                    ? "bg-primary text-primary-foreground"
                                                    : inMonth
                                                        ? "text-foreground"
                                                        : "text-subtle",
                                            )}
                                        >
                                            {Number(date.slice(8))}
                                        </span>
                                        {list.length > 0 && (
                                            <span className="rounded-full bg-sky-500/15 px-1.5 text-[11px] font-semibold text-sky-700 tabular-nums sm:hidden dark:text-sky-300">
                                                {list.length}
                                            </span>
                                        )}
                                    </span>

                                    {/* Telefonda yalnızca renkli noktalar */}
                                    {list.length > 0 && (
                                        <span className="flex flex-wrap gap-0.5 sm:hidden">
                                            {list.slice(0, 6).map((visit) => (
                                                <span
                                                    key={visit.id}
                                                    className={cn("size-1.5 rounded-full", colorOf(visit.room?.id).dot)}
                                                    aria-hidden
                                                />
                                            ))}
                                        </span>
                                    )}

                                    <span className="hidden flex-col gap-0.5 sm:flex">
                                        {list.slice(0, CELL_LIMIT).map((visit) => {
                                            const at = visitAt(visit);
                                            return (
                                                <span
                                                    key={visit.id}
                                                    title={`${at ? visitTime(at) : ""} ${visit.visitorName} · ${visit.room?.name ?? "Yer belirtilmemiş"} · ${personName(visit.host)}`}
                                                    className={cn(
                                                        "truncate rounded border px-1 py-px text-[11px] leading-tight",
                                                        colorOf(visit.room?.id).chip,
                                                        !inMonth && "opacity-60",
                                                    )}
                                                >
                                                    <span className="font-semibold tabular-nums">{at ? visitTime(at) : ""}</span>{" "}
                                                    {visit.visitorName}
                                                </span>
                                            );
                                        })}
                                        {list.length > CELL_LIMIT && (
                                            <span className="px-1 text-[11px] font-medium text-muted-foreground">
                                                +{list.length - CELL_LIMIT} daha
                                            </span>
                                        )}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Seçilen günün detayı: sağda panel (dar ekranda takvimin altında) */}
                {detailOpen && (
                    <DayDetail
                        day={day}
                        today={today}
                        visits={selectedVisits}
                        loading={visits === null}
                        rooms={roomFilter === "all" ? rooms : rooms.filter((r) => String(r.id) === roomFilter)}
                        colorOf={colorOf}
                        onEdit={onEdit}
                        onCancel={onCancel}
                        onClose={() => setDetailOpen(false)}
                    />
                )}
            </div>
        </div>
    );
}

/* ---------- Gün detayı ---------- */

type RoomRef = { id: number; label: string; capacity: number | null };

/** Çizelgenin varsayılan saat aralığı; dışına taşan ziyaret olursa genişler */
const TIMELINE_START = 8 * 60;
const TIMELINE_END = 20 * 60;
/** Bitiş saati bilinmeyen ziyaret için varsayılan süre (dakika) */
const DEFAULT_DURATION = 60;

const istanbulClock = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Europe/Istanbul",
});

/** Bir anın İstanbul saatine göre gün içindeki dakikası */
function minuteOfDay(value: string | Date): number {
    const parts = istanbulClock.formatToParts(typeof value === "string" ? new Date(value) : value);
    const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
    const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
    return hour * 60 + minute;
}

/** Ziyaretin o gün içindeki başlangıç-bitiş dakikaları; bitiş bilinmiyorsa varsayılır */
function visitSpan(visit: Visit, day: string, isToday: boolean) {
    const at = visitAt(visit);
    if (!at) return null;
    const start = minuteOfDay(at);
    if (visit.checkedOutAt) {
        const end = istanbulDate(visit.checkedOutAt) === day ? minuteOfDay(visit.checkedOutAt) : 24 * 60;
        return { start, end: Math.max(end, start + 15), assumed: false };
    }
    if (visit.expectedEndAt) {
        // Kayıttaki planlanan bitiş
        const end = istanbulDate(visit.expectedEndAt) === day ? minuteOfDay(visit.expectedEndAt) : 24 * 60;
        return { start, end: Math.max(end, start + 15), assumed: false };
    }
    if (visit.status === "CHECKED_IN" && isToday) {
        // İçeride: şu ana kadar dolu, en az varsayılan süre kadar
        return { start, end: Math.max(minuteOfDay(new Date()), start + DEFAULT_DURATION), assumed: true };
    }
    return { start, end: Math.min(start + DEFAULT_DURATION, 24 * 60), assumed: true };
}

/** Kayıtta tanımlı olup listede olmayan (pasif) yerler ve yer belirtilmeyenler sona eklenir */
function groupByRoom(rooms: RoomRef[], visits: Visit[]) {
    const result: { key: string; roomId: number | null; label: string; visits: Visit[] }[] = rooms.map((room) => ({
        key: `r${room.id}`,
        roomId: room.id,
        label: room.label,
        visits: visits.filter((v) => v.room?.id === room.id),
    }));
    const known = new Set(rooms.map((r) => r.id));
    const others = new Map<number, { name: string; visits: Visit[] }>();
    for (const visit of visits) {
        if (!visit.room || known.has(visit.room.id)) continue;
        const entry = others.get(visit.room.id) ?? { name: visit.room.name, visits: [] };
        entry.visits.push(visit);
        others.set(visit.room.id, entry);
    }
    for (const [id, entry] of others) {
        result.push({ key: `r${id}`, roomId: id, label: entry.name, visits: entry.visits });
    }
    const noRoom = visits.filter((v) => !v.room);
    if (noRoom.length > 0) {
        result.push({ key: "none", roomId: null, label: "Yer belirtilmemiş", visits: noRoom });
    }
    return result;
}

function statusLabelOf(visit: Visit, isPast: boolean): string {
    return visit.status === "EXPECTED" && isPast ? "Gelmedi" : VISIT_STATUS_LABELS[visit.status];
}

function isEditable(visit: Visit): boolean {
    return visit.status === "EXPECTED" || visit.status === "CHECKED_IN";
}

function DayDetail({
    day,
    today,
    visits,
    loading,
    rooms,
    colorOf,
    onEdit,
    onCancel,
    onClose,
}: {
    day: string;
    today: string;
    visits: Visit[];
    loading: boolean;
    rooms: RoomRef[];
    colorOf: ColorOf;
    onEdit?: (visit: Visit) => void;
    onCancel?: (visit: Visit) => void;
    onClose: () => void;
}) {
    const [view, setView] = useState<"list" | "timeline">("list");
    const isPast = day < today;
    const isToday = day === today;

    return (
        <aside
            aria-label={`${longDay(day)} ziyaretleri`}
            className="flex min-w-0 flex-col border-t border-border lg:border-t-0 lg:border-l"
        >
            <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5">
                <div className="flex min-w-0 flex-col">
                    <h3 className="truncate text-sm font-semibold">{longDay(day)}</h3>
                    <span className="text-xs text-muted-foreground">{visits.length} ziyaret</span>
                </div>
                <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Gün detayını kapat">
                    <X aria-hidden />
                </Button>
            </div>

            <div className="px-3 pt-2">
                <div role="tablist" aria-label="Görünüm" className="inline-flex gap-0.5 rounded-lg bg-secondary/60 p-0.5">
                    {(
                        [
                            ["list", "Liste"],
                            ["timeline", "Çizelge"],
                        ] as const
                    ).map(([value, text]) => (
                        <button
                            key={value}
                            type="button"
                            role="tab"
                            aria-selected={view === value}
                            onClick={() => setView(value)}
                            className={cn(
                                "rounded-md px-2.5 py-0.5 text-xs font-medium transition-colors",
                                view === value
                                    ? "bg-card text-foreground shadow-sm"
                                    : "text-muted-foreground hover:text-foreground",
                            )}
                        >
                            {text}
                        </button>
                    ))}
                </div>
            </div>

            <div className="overflow-auto p-3 pt-2 lg:max-h-[calc(100dvh-22rem)]">
                {loading ? (
                    <p className="py-4 text-sm text-muted-foreground">Yükleniyor...</p>
                ) : view === "list" ? (
                    <DayList
                        visits={visits}
                        isPast={isPast}
                        isToday={isToday}
                        colorOf={colorOf}
                        onEdit={onEdit}
                        onCancel={onCancel}
                    />
                ) : (
                    <DayTimeline
                        day={day}
                        visits={visits}
                        rooms={rooms}
                        isPast={isPast}
                        isToday={isToday}
                        colorOf={colorOf}
                        onEdit={onEdit}
                    />
                )}
            </div>
        </aside>
    );
}

/** Saate göre liste; bugünse "şu an" çizgisi araya girer */
function DayList({
    visits,
    isPast,
    isToday,
    colorOf,
    onEdit,
    onCancel,
}: {
    visits: Visit[];
    isPast: boolean;
    isToday: boolean;
    colorOf: ColorOf;
    onEdit?: (visit: Visit) => void;
    onCancel?: (visit: Visit) => void;
}) {
    if (visits.length === 0) {
        return <p className="py-6 text-center text-sm text-muted-foreground">Bu gün için ziyaret yok.</p>;
    }

    const now = Date.now();
    const nextIndex = isToday
        ? visits.findIndex((v) => {
            const at = visitAt(v);
            return at !== null && new Date(at).getTime() > now;
        })
        : -1;

    return (
        <ul className="flex flex-col gap-1.5">
            {visits.map((visit, i) => (
                <Fragment key={visit.id}>
                    {isToday && i === nextIndex && <NowDivider />}
                    <li>
                        <PlanCard
                            visit={visit}
                            chip={colorOf(visit.room?.id).chip}
                            isPast={isPast}
                            onEdit={onEdit}
                            onCancel={onCancel}
                        />
                    </li>
                </Fragment>
            ))}
            {isToday && nextIndex === -1 && <NowDivider />}
        </ul>
    );
}

function NowDivider() {
    return (
        <li aria-hidden className="flex items-center gap-2 text-[11px] font-semibold text-destructive">
            Şu an {visitTime(new Date().toISOString())}
            <span className="h-px flex-1 bg-destructive" />
        </li>
    );
}

function PlanCard({
    visit,
    chip,
    isPast,
    onEdit,
    onCancel,
}: {
    visit: Visit;
    chip: string;
    isPast: boolean;
    onEdit?: (visit: Visit) => void;
    onCancel?: (visit: Visit) => void;
}) {
    const start = visitAt(visit);
    const end = visit.checkedOutAt;

    return (
        <div className={cn("flex items-start gap-1.5 rounded-md border px-2 py-1.5", chip)}>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-center gap-1.5 text-xs">
                    <span className="font-semibold tabular-nums">
                        {start ? visitTime(start) : "—"}
                        {end ? `–${visitTime(end)}` : visit.expectedEndAt && `–${visitTime(visit.expectedEndAt)}`}
                    </span>
                    <span
                        className={cn(
                            "rounded-full px-1.5 text-[10px] font-medium leading-4",
                            VISIT_STATUS_STYLES[visit.status],
                        )}
                    >
                        {statusLabelOf(visit, isPast)}
                    </span>
                </span>
                <span className="truncate text-sm font-medium">
                    {visit.visitorName}
                    {visit.guestCount > 1 && <span className="font-normal opacity-75"> +{visit.guestCount - 1}</span>}
                </span>
                <span className="truncate text-xs opacity-80">
                    {[visit.room?.name ?? "Yer belirtilmemiş", personName(visit.host), visit.company]
                        .filter(Boolean)
                        .join(" · ")}
                </span>
            </div>
            {onCancel && visit.status === "EXPECTED" && !isPast && (
                <Button
                    variant="ghost"
                    size="default"
                    className="text-destructive"
                    onClick={() => onCancel(visit)}
                >
                    İptal
                </Button>
            )}
            {onEdit && isEditable(visit) && (
                <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => onEdit(visit)}
                    aria-label={`${visit.visitorName} kaydını düzenle`}
                >
                    <Pencil aria-hidden />
                </Button>
            )}
        </div>
    );
}

/** Toplantı yerlerinin gün içindeki doluluğu: her yer bir şerit, ziyaretler blok */
function DayTimeline({
    day,
    visits,
    rooms,
    isPast,
    isToday,
    colorOf,
    onEdit,
}: {
    day: string;
    visits: Visit[];
    rooms: RoomRef[];
    isPast: boolean;
    isToday: boolean;
    colorOf: ColorOf;
    onEdit?: (visit: Visit) => void;
}) {
    const groups = groupByRoom(rooms, visits);
    if (groups.length === 0) {
        return <p className="py-6 text-center text-sm text-muted-foreground">Bu gün için ziyaret yok.</p>;
    }

    const spans = new Map(visits.map((v) => [v.id, visitSpan(v, day, isToday)]));
    let from = TIMELINE_START;
    let to = TIMELINE_END;
    for (const span of spans.values()) {
        if (!span) continue;
        from = Math.min(from, Math.floor(span.start / 60) * 60);
        to = Math.max(to, Math.ceil(span.end / 60) * 60);
    }
    to = Math.min(to, 24 * 60);
    const pct = (minute: number) => ((Math.min(Math.max(minute, from), to) - from) / (to - from)) * 100;

    const hours: number[] = [];
    for (let m = from; m <= to; m += 60) hours.push(m);
    const nowMinute = isToday ? minuteOfDay(new Date()) : null;
    const hasAssumed = [...spans.values()].some((s) => s?.assumed);

    return (
        <div className="flex flex-col gap-2">
            {/* Saat cetveli: iki saatte bir etiket */}
            <div className="relative h-3.5 text-[10px] text-muted-foreground tabular-nums">
                {hours
                    .filter((m) => (m / 60) % 2 === 0)
                    .map((m) => (
                        <span key={m} className="absolute -translate-x-1/2" style={{ left: `${pct(m)}%` }}>
                            {String(m / 60).padStart(2, "0")}
                        </span>
                    ))}
            </div>

            {groups.map((group) => {
                const color = colorOf(group.roomId);
                return (
                    <div key={group.key} className="flex flex-col gap-0.5">
                        <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium">
                            <span className={cn("size-2 shrink-0 rounded-full", color.dot)} aria-hidden />
                            <span className="truncate">{group.label}</span>
                            {group.visits.length === 0 && <span className="font-normal text-subtle">· Boş</span>}
                        </span>
                        <div className="relative h-6 overflow-hidden rounded bg-secondary/50">
                            {hours.map((m) => (
                                <span
                                    key={m}
                                    className="absolute inset-y-0 w-px bg-border"
                                    style={{ left: `${pct(m)}%` }}
                                    aria-hidden
                                />
                            ))}
                            {group.visits.map((visit) => {
                                const span = spans.get(visit.id);
                                if (!span) return null;
                                const left = pct(span.start);
                                const width = Math.max(pct(span.end) - left, 1.5);
                                const time = `${String(Math.floor(span.start / 60)).padStart(2, "0")}:${String(span.start % 60).padStart(2, "0")}`;
                                const info = [
                                    `${time} ${visit.visitorName}`,
                                    personName(visit.host),
                                    statusLabelOf(visit, isPast),
                                    span.assumed ? "bitiş saati yok" : null,
                                ]
                                    .filter(Boolean)
                                    .join(" · ");
                                const editable = onEdit !== undefined && isEditable(visit);
                                return (
                                    <button
                                        key={visit.id}
                                        type="button"
                                        title={info}
                                        aria-label={editable ? `${info}. Düzenle` : info}
                                        onClick={editable ? () => onEdit?.(visit) : undefined}
                                        className={cn(
                                            "absolute inset-y-0.5 rounded-sm border",
                                            color.chip,
                                            span.assumed && "border-dashed",
                                            editable ? "cursor-pointer hover:brightness-95" : "cursor-default",
                                        )}
                                        style={{ left: `${left}%`, width: `${width}%` }}
                                    />
                                );
                            })}
                            {nowMinute !== null && nowMinute >= from && nowMinute <= to && (
                                <span
                                    className="absolute inset-y-0 w-0.5 bg-destructive"
                                    style={{ left: `${pct(nowMinute)}%` }}
                                    aria-hidden
                                />
                            )}
                        </div>
                    </div>
                );
            })}

            {hasAssumed && (
                <p className="text-[11px] text-muted-foreground">
                    Kesikli çerçeve: bitiş saati belli değil, {DEFAULT_DURATION} dakika varsayıldı.
                </p>
            )}
        </div>
    );
}