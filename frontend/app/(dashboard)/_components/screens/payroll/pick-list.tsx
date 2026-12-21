"use client";

import { useMemo, useRef, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { Check, ChevronDown } from "lucide-react";

import { cn } from "@/lib/utils";

export type PickOption = { value: string; label: string };

/**
 * Açılır seçim listesi (DİA'daki gibi "Ara..." kutulu). Tarayıcının kendi
 * listesi telefonda ekrandan taşıyordu; bu liste kutu genişliğinde açılır,
 * ekrana sığar ve uzun adlar alt satıra geçer.
 */
export function PickList({
  value,
  options,
  onChange,
  disabled,
  ariaLabel,
  className,
}: {
  value: string;
  options: PickOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  ariaLabel: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const searchable = options.length > 8;

  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr");
    return q ? options.filter((o) => o.label.toLocaleLowerCase("tr").includes(q)) : options;
  }, [options, query]);

  const selected = options.find((o) => o.value === value);

  function pick(option: PickOption | undefined) {
    if (!option) return;
    onChange(option.value);
    setOpen(false);
  }

  function move(step: number) {
    setActive((i) => {
      const next = Math.min(shown.length - 1, Math.max(0, i + step));
      listRef.current?.children[next]?.scrollIntoView({ block: "nearest" });
      return next;
    });
  }

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setQuery("");
          setActive(Math.max(0, options.findIndex((o) => o.value === value)));
        }
      }}
    >
      <Popover.Trigger
        disabled={disabled}
        aria-label={ariaLabel}
        className={cn(
          "flex h-8 w-full min-w-0 items-center gap-1 rounded-lg border border-input bg-transparent px-2 text-left text-xs outline-none sm:text-sm dark:bg-input/30",
          "focus-visible:ring-2 focus-visible:ring-ring/50",
          // Kilitli kutu soluk değil, gri zeminle okunur kalır
          "disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground dark:disabled:bg-muted/50",
          className,
        )}
      >
        <span className="min-w-0 flex-1 truncate">{selected?.label ?? "…"}</span>
        <ChevronDown aria-hidden className={cn("size-4 shrink-0 opacity-60", disabled && "opacity-30")} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={4} collisionPadding={8} className="z-50">
          <Popover.Popup
            initialFocus={searchable ? undefined : listRef}
            className="flex max-h-[min(22rem,var(--available-height))] w-[var(--anchor-width)] min-w-56 max-w-[calc(100vw-1rem)] flex-col rounded-lg border border-border bg-popover p-1 text-xs text-popover-foreground shadow-lg outline-none sm:text-sm"
            onKeyDown={(e) => {
              const action = { ArrowDown: () => move(1), ArrowUp: () => move(-1), Enter: () => pick(shown[active]) }[e.key];
              if (!action) return;
              e.preventDefault();
              action();
            }}
          >
            {searchable && (
              <input
                autoFocus
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                placeholder="Ara..."
                aria-label={`${ariaLabel} ara`}
                className="mb-1 h-8 shrink-0 rounded-md border border-input bg-transparent px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              />
            )}
            <ul ref={listRef} role="listbox" aria-label={ariaLabel} tabIndex={-1} className="min-h-0 overflow-y-auto outline-none">
              {shown.length === 0 && <li className="px-2 py-1.5 text-muted-foreground">Sonuç yok</li>}
              {shown.map((option, index) => (
                <li
                  key={option.value}
                  role="option"
                  aria-selected={option.value === value}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => pick(option)}
                  className={cn(
                    "flex cursor-pointer items-start gap-1.5 rounded-md px-2 py-1.5 leading-snug",
                    index === active && "bg-accent text-accent-foreground",
                  )}
                >
                  <Check aria-hidden className={cn("mt-0.5 size-3.5 shrink-0", option.value !== value && "invisible")} />
                  <span className="min-w-0 break-words">{option.label}</span>
                </li>
              ))}
            </ul>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
