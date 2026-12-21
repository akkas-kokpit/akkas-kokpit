"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** DİA form satırı: sağa yaslı etiket + alanlar */
export function FormRow({ label, children, labelClass = "md:w-56" }: { label: string; children: ReactNode; labelClass?: string }) {
  return (
    <div className="flex flex-col gap-1 md:flex-row md:items-center md:gap-1">
      <span className={cn("text-sm md:shrink-0 md:text-right", labelClass)}>{label}</span>
      <div className="flex flex-1 flex-wrap items-center gap-1">{children}</div>
    </div>
  );
}

export type LookupItem = { key: string | number; code: string; name: string; hint?: string };

/** DİA'daki kod + büyüteç + ad kutusu: koda yazıp Enter, ya da büyüteçle listeden seçim */
export function Lookup({
  label,
  code,
  name,
  items,
  onPick,
  footer,
  disabled,
}: {
  label: string;
  code: string;
  name: string;
  items: LookupItem[];
  onPick: (key: string | number) => void;
  footer?: ReactNode;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const q = query.trim().toLocaleLowerCase("tr-TR");
  const shown = items.filter((item) => !q || `${item.code} ${item.name}`.toLocaleLowerCase("tr-TR").includes(q)).slice(0, 200);

  function resolve() {
    if (text === null) return;
    const value = text.trim();
    setText(null);
    if (!value) return;
    const exact = items.find((item) => item.code === value || item.code.replace(/^0+/, "") === value.replace(/^0+/, ""));
    if (exact) onPick(exact.key);
    else {
      setQuery(value);
      setOpen(true);
    }
  }

  return (
    <div ref={box} className="relative flex flex-1 items-center gap-1">
      <div className="relative">
        <Input
          className="h-8 w-36 pr-8"
          aria-label={`${label} kodu`}
          value={text ?? code}
          onChange={(e) => setText(e.target.value)}
          onBlur={resolve}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              resolve();
            }
          }}
          disabled={disabled}
        />
        <button
          type="button"
          className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-sky-700 hover:bg-muted disabled:opacity-50 dark:text-sky-300"
          aria-label={`${label} listesini aç`}
          onClick={() => {
            setQuery("");
            setOpen((v) => !v);
          }}
          disabled={disabled}
        >
          <Search className="size-4" />
        </button>
      </div>
      <Input className="h-8 min-w-0 flex-1 bg-muted/50" value={name} readOnly tabIndex={-1} aria-label={`${label} adı`} />

      {open && (
        <div className="absolute left-0 top-9 z-40 w-full max-w-lg overflow-hidden rounded-xl border border-border bg-card shadow-xl">
          <div className="border-b border-border p-2">
            <Input autoFocus className="h-8" placeholder="Kod ya da ad ile ara" value={query} onChange={(e) => setQuery(e.target.value)} aria-label={`${label} ara`} />
          </div>
          <ul className="max-h-72 overflow-auto text-sm" role="listbox" aria-label={label}>
            {shown.length === 0 ? (
              <li className="px-3 py-2 text-muted-foreground">Kayıt yok.</li>
            ) : (
              shown.map((item) => (
                <li key={item.key}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={item.code === code}
                    className={cn("flex w-full gap-3 px-3 py-1.5 text-left hover:bg-muted", item.code === code && "bg-teal-500/10")}
                    onClick={() => {
                      onPick(item.key);
                      setOpen(false);
                    }}
                  >
                    <span className="w-20 shrink-0 tabular-nums text-muted-foreground">{item.code}</span>
                    <span className="flex-1">{item.name}</span>
                    {item.hint && <span className="text-xs text-muted-foreground">{item.hint}</span>}
                  </button>
                </li>
              ))
            )}
          </ul>
          {footer && <div className="border-t border-border">{footer}</div>}
        </div>
      )}
    </div>
  );
}
