"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { createPortal } from "react-dom";

/* ------------------------------------------------------------------ */
/* Tarih alanı                                                         */
/*  - Değer "yyyy-aa-gg" ya da "" (eski type="date" ile aynı)          */
/*  - Elle yazılabilir: 15061990 -> 15.06.1990                         */
/*  - Takvimde ay/yıl açılır listeden seçilir                          */
/* ------------------------------------------------------------------ */

const MONTHS = [
    "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
    "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];
const WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

type Ymd = { y: number; m: number; d: number }; // m: 0-11

const pad2 = (n: number) => String(n).padStart(2, "0");
const daysIn = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
export const ymdToIso = (v: Ymd) => `${v.y}-${pad2(v.m + 1)}-${pad2(v.d)}`;
const ymdToText = (v: Ymd) => `${pad2(v.d)}.${pad2(v.m + 1)}.${v.y}`;
const cmpYmd = (a: Ymd, b: Ymd) => a.y - b.y || a.m - b.m || a.d - b.d;

function makeYmd(y: number, m: number, d: number): Ymd | null {
    if (y < 1900 || y > 2100 || m < 0 || m > 11 || d < 1 || d > daysIn(y, m)) return null;
    return { y, m, d };
}

function isoToYmd(s?: string | null): Ymd | null {
    const r = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? "");
    return r ? makeYmd(+r[1]!, +r[2]! - 1, +r[3]!) : null;
}

function textToYmd(s: string): Ymd | null {
    const r = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s.trim());
    return r ? makeYmd(+r[3]!, +r[2]! - 1, +r[1]!) : null;
}

export function todayYmd(): Ymd {
    const t = new Date();
    return { y: t.getFullYear(), m: t.getMonth(), d: t.getDate() };
}

/** Yerel saate göre bugün (toISOString UTC verdiği için gece yarısı kayar) */
export function todayIso() {
    return ymdToIso(todayYmd());
}

export function addDays(v: Ymd, days: number): Ymd {
    const t = new Date(v.y, v.m, v.d + days);
    return { y: t.getFullYear(), m: t.getMonth(), d: t.getDate() };
}

function addMonths(v: Ymd, months: number): Ymd {
    const t = new Date(v.y, v.m + months, 1);
    const y = t.getFullYear();
    const m = t.getMonth();
    return { y, m, d: Math.min(v.d, daysIn(y, m)) };
}

/** Yazarken rakamları gg.aa.yyyy kalıbına sokar */
function maskDate(raw: string): string {
    const n = raw.replace(/\D/g, "").slice(0, 8);
    if (n.length <= 2) return n;
    if (n.length <= 4) return `${n.slice(0, 2)}.${n.slice(2)}`;
    return `${n.slice(0, 2)}.${n.slice(2, 4)}.${n.slice(4)}`;
}

export function DateField({
    id,
    value,
    onChange,
    min,
    max,
    disabled,
    invalid,
}: {
    id?: string;
    value: string;
    onChange: (value: string) => void;
    min?: string;
    max?: string;
    disabled?: boolean;
    invalid?: boolean;
}) {
    const selected = isoToYmd(value);
    const minD = isoToYmd(min);
    const maxD = isoToYmd(max);

    const [text, setText] = useState(selected ? ymdToText(selected) : "");
    const [typoError, setTypoError] = useState(false);
    const [open, setOpen] = useState(false);

    const rootRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const popupRef = useRef<HTMLDivElement>(null);
    const popupId = useId();
    const [position, setPosition] = useState<{ top: number; left: number; maxHeight: number } | null>(null);

    // Portal, kartların overflow/stacking sınırlarından bağımsızdır.
    // Ekrandaki alana göre takvim yukarı veya aşağı konumlanır.
    useLayoutEffect(() => {
        if (!open) return;

        function updatePosition() {
            const trigger = rootRef.current;
            const popup = popupRef.current;
            if (!trigger || !popup) return;

            const rect = trigger.getBoundingClientRect();
            const popupWidth = popup.offsetWidth || 230;
            const popupHeight = popup.scrollHeight || 300;
            const margin = 8;
            const gap = 5;
            const below = window.innerHeight - rect.bottom - margin - gap;
            const above = rect.top - margin - gap;
            const openAbove = below < popupHeight && above > below;
            const space = Math.max(0, openAbove ? above : below);
            const maxHeight = Math.max(0, Math.min(popupHeight, space));
            const top = openAbove
                ? Math.max(margin, rect.top - gap - maxHeight)
                : Math.min(window.innerHeight - margin, rect.bottom + gap);
            const left = Math.max(
                margin,
                Math.min(rect.left, window.innerWidth - popupWidth - margin),
            );
            setPosition({ top, left, maxHeight });
        }

        updatePosition();
        window.addEventListener("resize", updatePosition);
        // İçerik scroll olduğunda konum da güncellenir (scrollable kartlar dahil).
        window.addEventListener("scroll", updatePosition, true);
        return () => {
            window.removeEventListener("resize", updatePosition);
            window.removeEventListener("scroll", updatePosition, true);
        };
    }, [open]);

    // Dışarıdan değer değişince kutudaki yazıyı güncelle
    useEffect(() => {
        const typed = textToYmd(text);
        if (typed && value && ymdToIso(typed) === value) return;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setText(selected ? ymdToText(selected) : "");
        setTypoError(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value]);

    // Dışarı tıklayınca kapan
    useEffect(() => {
        if (!open) return;
        function onDown(e: MouseEvent) {
            if (
                !rootRef.current?.contains(e.target as Node) &&
                !popupRef.current?.contains(e.target as Node)
            ) setOpen(false);
        }
        document.addEventListener("mousedown", onDown);
        return () => document.removeEventListener("mousedown", onDown);
    }, [open]);

    const outOfRange = (v: Ymd) =>
        (minD !== null && cmpYmd(v, minD) < 0) || (maxD !== null && cmpYmd(v, maxD) > 0);

    function commit(v: Ymd | null) {
        onChange(v ? ymdToIso(v) : "");
        setText(v ? ymdToText(v) : "");
        setTypoError(false);
    }

    function onType(raw: string) {
        const next = maskDate(raw);
        setText(next);
        if (next === "") {
            setTypoError(false);
            onChange("");
            return;
        }
        if (next.length === 10) {
            const parsed = textToYmd(next);
            if (parsed && !outOfRange(parsed)) {
                setTypoError(false);
                onChange(ymdToIso(parsed));
            } else {
                setTypoError(true);
            }
        } else {
            setTypoError(false);
        }
    }

    function onBlur() {
        if (text === "") return;
        const parsed = textToYmd(text);
        if (!parsed || outOfRange(parsed)) {
            // Yarım ya da geçersizse son geçerli değere dön
            setText(selected ? ymdToText(selected) : "");
            setTypoError(false);
        }
    }

    const showError = invalid || typoError;

    return (
        <div ref={rootRef} className="relative">
            <div
                className={cn(
                    "flex h-8 w-full items-center rounded-md border bg-background text-sm transition-colors focus-within:ring-2 focus-within:ring-ring",
                    showError ? "border-red-500 dark:border-red-400" : "border-border",
                    disabled && "cursor-not-allowed opacity-60",
                )}
            >
                <input
                    ref={inputRef}
                    id={id}
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="gg.aa.yyyy"
                    value={text}
                    disabled={disabled}
                    aria-invalid={showError || undefined}
                    onChange={(e) => onType(e.target.value)}
                    onBlur={onBlur}
                    onKeyDown={(e) => {
                        if (e.key === "ArrowDown" && e.altKey) {
                            e.preventDefault();
                            setOpen(true);
                        }
                    }}
                    className="h-full min-w-0 flex-1 bg-transparent pl-3 tabular-nums tracking-wide outline-none placeholder:text-subtle disabled:cursor-not-allowed"
                />

                {selected && !disabled && (
                    <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => {
                            commit(null);
                            inputRef.current?.focus();
                        }}
                        aria-label="Tarihi temizle"
                        className="rounded p-1 text-subtle transition-colors hover:text-foreground"
                    >
                        <X className="size-3.5" aria-hidden />
                    </button>
                )}

                <button
                    type="button"
                    disabled={disabled}
                    onClick={() => setOpen((o) => !o)}
                    aria-label="Takvimi aç"
                    aria-haspopup="dialog"
                    aria-expanded={open}
                    aria-controls={open ? popupId : undefined}
                    className={cn(
                        "mr-1 flex size-7 items-center justify-center rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        open
                            ? "bg-secondary text-foreground"
                            : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                    )}
                >
                    <CalendarDays className="size-4" aria-hidden />
                </button>
            </div>

            {typoError && (
                <p className="mt-1 text-[12px] text-red-600 dark:text-red-400">
                    {minD || maxD ? "Geçersiz ya da izin verilen aralığın dışında" : "Geçersiz tarih"}
                </p>
            )}

            {open && createPortal(
                <div
                    ref={popupRef}
                    style={{
                        position: "fixed",
                        top: position?.top ?? -9999,
                        left: position?.left ?? 0,
                        maxHeight: position?.maxHeight ?? undefined,
                        overflowY: "auto",
                        visibility: position ? "visible" : "hidden",
                    }}
                    className="z-[9999]"
                >
                    <CalendarPopup
                        id={popupId}
                        selected={selected}
                        min={minD}
                        max={maxD}
                        onSelect={(v) => {
                            commit(v);
                            setOpen(false);
                            inputRef.current?.focus();
                        }}
                        onClose={() => {
                            setOpen(false);
                            inputRef.current?.focus();
                        }}
                    />
                </div>,
                document.body,
            )}
        </div>
    );
}

function CalendarPopup({
    id,
    selected,
    min,
    max,
    onSelect,
    onClose,
}: {
    id: string;
    selected: Ymd | null;
    min: Ymd | null;
    max: Ymd | null;
    onSelect: (v: Ymd | null) => void;
    onClose: () => void;
}) {
    const now = todayYmd();

    const clamp = (v: Ymd) =>
        min && cmpYmd(v, min) < 0 ? min : max && cmpYmd(v, max) > 0 ? max : v;

    const [focus, setFocus] = useState<Ymd>(() => clamp(selected ?? now));
    // Başlığa tıklayınca: gün → yıl → ay
    const [view, setView] = useState<"days" | "months" | "years">("days");
    const [yearPage, setYearPage] = useState(() => Math.floor(focus.y / 12) * 12);
    const gridRef = useRef<HTMLDivElement>(null);

    const isOff = (v: Ymd) =>
        (min !== null && cmpYmd(v, min) < 0) || (max !== null && cmpYmd(v, max) > 0);
    const yearOff = (y: number) => (min !== null && y < min.y) || (max !== null && y > max.y);
    const monthOff = (y: number, m: number) =>
        (min !== null && (y < min.y || (y === min.y && m < min.m))) ||
        (max !== null && (y > max.y || (y === max.y && m > max.m)));

    // Odaktaki günü klavye odağına al
    useEffect(() => {
        if (view !== "days") return;
        gridRef.current
            ?.querySelector<HTMLButtonElement>(`[data-date="${ymdToIso(focus)}"]`)
            ?.focus({ preventScroll: true });
    }, [focus, view]);

    // 6 haftalık ızgara, Pazartesi başlangıçlı
    const offset = (new Date(focus.y, focus.m, 1).getDay() + 6) % 7;
    const start = addDays({ y: focus.y, m: focus.m, d: 1 }, -offset);
    const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));

    const weekday = (v: Ymd) => (new Date(v.y, v.m, v.d).getDay() + 6) % 7;

    function onGridKey(e: ReactKeyboardEvent<HTMLDivElement>) {
        let next: Ymd | null = null;
        switch (e.key) {
            case "ArrowLeft": next = addDays(focus, -1); break;
            case "ArrowRight": next = addDays(focus, 1); break;
            case "ArrowUp": next = addDays(focus, -7); break;
            case "ArrowDown": next = addDays(focus, 7); break;
            case "PageUp": next = addMonths(focus, e.shiftKey ? -12 : -1); break;
            case "PageDown": next = addMonths(focus, e.shiftKey ? 12 : 1); break;
            case "Home": next = addDays(focus, -weekday(focus)); break;
            case "End": next = addDays(focus, 6 - weekday(focus)); break;
            case "Enter":
            case " ":
                e.preventDefault();
                if (!isOff(focus)) onSelect(focus);
                return;
        }
        if (next) {
            e.preventDefault();
            setFocus(clamp(next));
        }
    }

    function goTo(y: number, m: number) {
        setFocus(clamp({ y, m, d: Math.min(focus.d, daysIn(y, m)) }));
    }

    // Oklar: görünüme göre ay / yıl / 12 yıl ilerler
    function step(dir: -1 | 1) {
        if (view === "days") setFocus(clamp(addMonths(focus, dir)));
        else if (view === "months") goTo(focus.y + dir, focus.m);
        else setYearPage((p) => p + dir * 12);
    }

    function canStep(dir: -1 | 1) {
        if (view === "years") return !yearOff(dir < 0 ? yearPage - 1 : yearPage + 12);
        if (view === "months") return !yearOff(focus.y + dir);
        const t = addMonths({ ...focus, d: 1 }, dir);
        return !monthOff(t.y, t.m);
    }

    const captionBtn =
        "rounded px-[6px] py-[2px] text-[13px] font-semibold hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

    const navClass =
        "flex h-[24px] w-[24px] items-center justify-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground disabled:pointer-events-none disabled:opacity-30";
    const pickClass = (active: boolean, off: boolean, current: boolean) =>
        cn(
            "flex h-[30px] items-center justify-center rounded text-[12px] tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            active
                ? "bg-foreground font-medium text-background"
                : current
                    ? "font-semibold ring-1 ring-inset ring-border hover:bg-secondary"
                    : "hover:bg-secondary",
            off && "pointer-events-none opacity-30",
        );

    return (
        <div
            id={id}
            role="dialog"
            aria-label="Tarih seç"
            onKeyDown={(e) => {
                if (e.key === "Escape") {
                    e.stopPropagation();
                    if (view !== "days") setView("days");
                    else onClose();
                }
            }}
            className="w-[230px] rounded-md border border-border bg-popover p-[8px] text-popover-foreground shadow-md"
        >
            {/* Başlık: Ekim 2026  ‹ › */}
            <div className="mb-[4px] flex items-center justify-between">
                <div className="flex items-center">
                    <button
                        type="button"
                        onClick={() => setView(view === "months" ? "days" : "months")}
                        aria-label="Ay seç"
                        aria-pressed={view === "months"}
                        className={cn(captionBtn, view === "months" && "bg-secondary")}
                    >
                        {MONTHS[focus.m]}
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            if (view === "years") {
                                setView("days");
                            } else {
                                setYearPage(Math.floor(focus.y / 12) * 12);
                                setView("years");
                            }
                        }}
                        aria-label="Yıl seç"
                        aria-pressed={view === "years"}
                        className={cn(captionBtn, "tabular-nums", view === "years" && "bg-secondary")}
                    >
                        {view === "years" ? `${yearPage} – ${yearPage + 11}` : focus.y}
                    </button>
                </div>
                <div className="flex items-center">
                    <button type="button" onClick={() => step(-1)} disabled={!canStep(-1)} aria-label="Önceki" className={navClass}>
                        <ChevronLeft className="h-[14px] w-[14px]" aria-hidden />
                    </button>
                    <button type="button" onClick={() => step(1)} disabled={!canStep(1)} aria-label="Sonraki" className={navClass}>
                        <ChevronRight className="h-[14px] w-[14px]" aria-hidden />
                    </button>
                </div>
            </div>

            {view === "years" && (
                <div className="grid grid-cols-3 gap-[2px]">
                    {Array.from({ length: 12 }, (_, i) => yearPage + i).map((y) => (
                        <button
                            key={y}
                            type="button"
                            disabled={yearOff(y)}
                            onClick={() => {
                                const next = clamp({ y, m: focus.m, d: Math.min(focus.d, daysIn(y, focus.m)) });
                                if (selected) {
                                    // Yalnızca yılı değiştirmek isteyen kullanıcıya yeniden ay ve gün seçtirme.
                                    onSelect(next);
                                } else {
                                    // Henüz tarih yoksa gün seçimi için takvimi açık tut.
                                    setFocus(next);
                                    setView("days");
                                }
                            }}
                            className={pickClass(y === focus.y, yearOff(y), y === now.y)}
                        >
                            {y}
                        </button>
                    ))}
                </div>
            )}

            {view === "months" && (
                <div className="grid grid-cols-3 gap-[2px]">
                    {MONTHS.map((name, m) => (
                        <button
                            key={name}
                            type="button"
                            disabled={monthOff(focus.y, m)}
                            onClick={() => {
                                goTo(focus.y, m);
                                setView("days");
                            }}
                            className={pickClass(
                                m === focus.m,
                                monthOff(focus.y, m),
                                m === now.m && focus.y === now.y,
                            )}
                        >
                            {name.slice(0, 3)}
                        </button>
                    ))}
                </div>
            )}

            {view === "days" && (
                <>
                    <div className="grid grid-cols-[repeat(7,30px)]">
                        {WEEKDAYS.map((w) => (
                            <span key={w} className="py-[2px] text-center text-[10px] font-medium text-subtle">
                                {w.slice(0, 2)}
                            </span>
                        ))}
                    </div>
                    <div
                        ref={gridRef}
                        role="grid"
                        aria-label={`${MONTHS[focus.m]} ${focus.y}`}
                        onKeyDown={onGridKey}
                        className="grid grid-cols-[repeat(7,30px)]"
                    >
                        {cells.map((c) => {
                            const iso = ymdToIso(c);
                            if (c.m !== focus.m) return <span key={iso} aria-hidden className="h-[26px]" />;
                            const isSelected = selected !== null && cmpYmd(c, selected) === 0;
                            const isToday = cmpYmd(c, now) === 0;
                            const off = isOff(c);
                            return (
                                <button
                                    key={iso}
                                    type="button"
                                    role="gridcell"
                                    data-date={iso}
                                    tabIndex={cmpYmd(c, focus) === 0 ? 0 : -1}
                                    disabled={off}
                                    aria-selected={isSelected}
                                    aria-current={isToday ? "date" : undefined}
                                    aria-label={`${c.d} ${MONTHS[c.m]} ${c.y}`}
                                    onClick={() => onSelect(c)}
                                    className={cn(
                                        "flex h-[26px] w-[30px] items-center justify-center rounded text-[12px] tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                        isSelected
                                            ? "bg-foreground font-medium text-background"
                                            : isToday
                                                ? "font-semibold ring-1 ring-inset ring-border hover:bg-secondary"
                                                : "hover:bg-secondary",
                                        off && "pointer-events-none opacity-30",
                                    )}
                                >
                                    {c.d}
                                </button>
                            );
                        })}
                    </div>
                </>
            )}

            {/* Alt */}
            <div className="mt-[4px] flex items-center justify-between border-t border-border pt-[4px]">
                <button
                    type="button"
                    onClick={() => onSelect(null)}
                    className="rounded px-[6px] py-[2px] text-[12px] text-muted-foreground hover:bg-secondary hover:text-foreground"
                >
                    Temizle
                </button>
                <button
                    type="button"
                    disabled={isOff(now)}
                    onClick={() => onSelect(now)}
                    className="rounded px-[6px] py-[2px] text-[12px] font-medium hover:bg-secondary disabled:pointer-events-none disabled:opacity-30"
                >
                    Bugün
                </button>
            </div>
        </div>
    );
}