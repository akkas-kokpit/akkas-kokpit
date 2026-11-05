"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Filter } from "lucide-react";

import { cn } from "@/lib/utils";

/** "all": tüm ekipler, "none": ekibi olmayanlar, sayı: ekip id */
export type TeamFilter = "all" | "none" | number;

/**
 * Sütun başlığı + filtre ikonu. Liste, tablonun kaydırma kutusuna
 * takılmasın diye sayfanın üstünde (portal) açılır.
 */
export function TeamFilterHeader({
    label = "Ekip",
    value,
    options,
    onChange,
}: {
    label?: string;
    value: TeamFilter;
    options: { id: number; name: string }[];
    onChange: (value: TeamFilter) => void;
}) {
    const [open, setOpen] = useState(false);
    const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const active = value !== "all";

    const selectedLabel =
        value === "all"
            ? null
            : value === "none"
                ? "Ekibi olmayanlar"
                : (options.find((o) => o.id === value)?.name ?? null);

    useLayoutEffect(() => {
        if (!open || !buttonRef.current) return;
        const rect = buttonRef.current.getBoundingClientRect();
        const width = 200;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setPos({
            top: rect.bottom + 6,
            left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
        });
    }, [open]);

    // Dışarı tıklayınca, Esc'e basınca ya da sayfa kayınca kapanır
    useEffect(() => {
        if (!open) return;
        function onPointer(event: PointerEvent) {
            const target = event.target as Node;
            if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
            setOpen(false);
        }
        function onKey(event: KeyboardEvent) {
            if (event.key === "Escape") {
                setOpen(false);
                buttonRef.current?.focus();
            }
        }
        function onScroll(event: Event) {
            if (menuRef.current?.contains(event.target as Node)) return;
            setOpen(false);
        }
        document.addEventListener("pointerdown", onPointer);
        document.addEventListener("keydown", onKey);
        window.addEventListener("scroll", onScroll, true);
        window.addEventListener("resize", onScroll);
        return () => {
            document.removeEventListener("pointerdown", onPointer);
            document.removeEventListener("keydown", onKey);
            window.removeEventListener("scroll", onScroll, true);
            window.removeEventListener("resize", onScroll);
        };
    }, [open]);

    function choose(next: TeamFilter) {
        onChange(next);
        setOpen(false);
    }

    const items: { value: TeamFilter; label: string }[] = [
        { value: "all", label: "Tüm ekipler" },
        ...options.map((o) => ({ value: o.id as TeamFilter, label: o.name })),
        { value: "none", label: "Ekibi olmayanlar" },
    ];

    return (
        <div className="flex min-w-0 items-center gap-1">
            <span className="shrink-0">{label}</span>
            <button
                ref={buttonRef}
                type="button"
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-label={selectedLabel ? `${label} filtresi: ${selectedLabel}` : `${label} filtresi`}
                title={selectedLabel ? `Filtre: ${selectedLabel}` : "Ekibe göre filtrele"}
                onClick={() => setOpen((o) => !o)}
                className={cn(
                    "flex h-5 shrink-0 items-center rounded px-1 transition-colors",
                    active
                        ? "bg-primary text-primary-foreground"
                        : "text-subtle hover:bg-secondary hover:text-foreground",
                )}
            >
                <Filter className={cn("size-3", active && "fill-current")} aria-hidden />
            </button>
            {selectedLabel && (
                <span className="min-w-0 truncate text-[11px] font-medium text-foreground">
                    {selectedLabel}
                </span>
            )}

            {open &&
                pos &&
                createPortal(
                    <div
                        ref={menuRef}
                        role="listbox"
                        aria-label="Ekip seç"
                        style={{ top: pos.top, left: pos.left }}
                        className="fixed z-50 max-h-[min(320px,calc(100dvh-120px))] w-[200px] overflow-y-auto rounded-lg border border-border bg-popover p-1 text-xs shadow-lg"
                    >
                        {items.map((item, index) => {
                            const selected = item.value === value;
                            // Ayırıcı çizgi: "Tüm ekipler"den sonra ve "Ekibi olmayanlar"dan önce
                            const divider = index === 1 || (item.value === "none" && index > 1);
                            return (
                                <div key={String(item.value)}>
                                    {divider && <div className="mx-1 my-1 h-px bg-border" aria-hidden />}
                                    <button
                                        type="button"
                                        role="option"
                                        aria-selected={selected}
                                        onClick={() => choose(item.value)}
                                        className={cn(
                                            "flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left hover:bg-secondary",
                                            selected && "font-medium",
                                        )}
                                    >
                                        <Check
                                            className={cn("size-3 shrink-0", selected ? "text-ring" : "invisible")}
                                            aria-hidden
                                        />
                                        <span className="truncate">{item.label}</span>
                                    </button>
                                </div>
                            );
                        })}
                    </div>,
                    document.body,
                )}
        </div>
    );
}