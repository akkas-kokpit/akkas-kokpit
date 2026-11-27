"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";

import { PersonAvatar } from "@/components/person-avatar";
import { cn } from "@/lib/utils";
import {
  personName,
  REQUEST_PRIORITY_LABELS,
  REQUEST_STATUS_LABELS,
  REQUEST_STATUS_STYLES,
  type RequestPerson,
  type RequestPriority,
  type RequestStatus,
} from "@/lib/requests";

/** Talep durumu rozeti */
export function StatusBadge({ status, className }: { status: RequestStatus; className?: string }) {
  const style = REQUEST_STATUS_STYLES[status];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold",
        style.badge,
        className,
      )}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", style.dot)} />
      {REQUEST_STATUS_LABELS[status]}
    </span>
  );
}

/** Yüksek aciliyet etiketi (normal ve düşükte bir şey göstermez) */
export function UrgentBadge({ priority }: { priority: RequestPriority }) {
  if (priority !== "HIGH") return null;

  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:text-red-300">
      {REQUEST_PRIORITY_LABELS.HIGH} aciliyet
    </span>
  );
}

/** Kişi avatarı: profil fotoğrafı, yoksa cinsiyet avatarı, o da yoksa baş harfler */
export function Avatar({
  person,
  size = "md",
  tone = "default",
}: {
  person: { id?: number; userId?: number; firstName: string; lastName: string };
  size?: "sm" | "md" | "lg";
  tone?: "default" | "accent";
}) {
  return (
    <PersonAvatar
      person={{
        id: person.userId ?? person.id,
        firstName: person.firstName,
        lastName: person.lastName,
      }}
      className={cn(
        size === "sm" && "size-6 text-[10px]",
        size === "md" && "size-8 text-xs",
        size === "lg" && "size-9 text-xs",
        tone === "accent"
          ? "bg-primary text-primary-foreground"
          : "bg-secondary text-secondary-foreground",
      )}
    />
  );
}

/** Ad ve altında unvan · şirket */
export function PersonCell({ person }: { person: RequestPerson }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <Avatar person={person} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-medium">{personName(person)}</span>
        {person.subtitle && (
          <span className="truncate text-xs text-muted-foreground">{person.subtitle}</span>
        )}
      </span>
    </span>
  );
}

/**
 * Aranabilir kişi seçici. Tek seçim (onSelect) için kullanılır; açılır listede
 * ada, unvana ve şirkete göre arar. Klavye: ↑ ↓ Enter Esc.
 */
export function PersonPicker({
  people,
  excludeIds = [],
  placeholder = "Kişi ara…",
  label,
  onSelect,
  triggerLabel,
  allowNone,
  noneLabel = "Atamayı kaldır",
  disabled,
  className,
}: {
  people: RequestPerson[];
  excludeIds?: number[];
  placeholder?: string;
  /** Ekran okuyucu etiketi */
  label: string;
  onSelect: (person: RequestPerson | null) => void;
  /** Doluysa düğme olarak açılır; boşsa doğrudan arama kutusu görünür */
  triggerLabel?: string;
  allowNone?: boolean;
  noneLabel?: string;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(!triggerLabel);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr-TR");
    return people
      .filter((person) => !excludeIds.includes(person.id))
      .filter((person) =>
        !q
          ? true
          : `${personName(person)} ${person.subtitle ?? ""}`
            .toLocaleLowerCase("tr-TR")
            .includes(q),
      )
      .slice(0, 8);
  }, [people, excludeIds, query]);

  useEffect(() => {
    if (!triggerLabel || !open) return;
    inputRef.current?.focus();

    function onPointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open, triggerLabel]);

  function choose(person: RequestPerson | null) {
    onSelect(person);
    setQuery("");
    setActive(0);
    if (triggerLabel) setOpen(false);
  }

  const showList = open && (triggerLabel ? true : query.trim().length > 0);

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      {triggerLabel && (
        <button
          type="button"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[13px] font-semibold text-primary hover:bg-secondary disabled:opacity-50"
        >
          {triggerLabel}
          <ChevronDown className="size-3.5" aria-hidden />
        </button>
      )}

      {open && (
        <div
          className={cn(
            triggerLabel &&
            "absolute right-0 top-full z-30 mt-1 w-72 rounded-xl border border-border bg-popover p-2 shadow-lg",
          )}
        >
          <label className="flex h-10 items-center gap-2 rounded-lg border border-input bg-background px-2.5 focus-within:ring-2 focus-within:ring-ring">
            <Search className="size-4 text-muted-foreground" aria-hidden />
            <span className="sr-only">{label}</span>
            <input
              ref={inputRef}
              role="combobox"
              aria-expanded={showList}
              aria-controls={listId}
              aria-autocomplete="list"
              value={query}
              disabled={disabled}
              placeholder={placeholder}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setActive((index) => Math.min(index + 1, results.length - 1));
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setActive((index) => Math.max(index - 1, 0));
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  if (results[active]) choose(results[active]);
                } else if (event.key === "Escape") {
                  if (triggerLabel) setOpen(false);
                  setQuery("");
                }
              }}
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </label>

          {showList && (
            <ul
              id={listId}
              role="listbox"
              aria-label={label}
              className={cn(
                "mt-1 max-h-72 overflow-y-auto",
                !triggerLabel &&
                "absolute inset-x-0 top-full z-30 rounded-xl border border-border bg-popover p-1 shadow-lg",
              )}
            >
              {allowNone && (
                <li role="option" aria-selected={false}>
                  <button
                    type="button"
                    onClick={() => choose(null)}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-muted-foreground hover:bg-secondary"
                  >
                    <X className="size-4" aria-hidden />
                    {noneLabel}
                  </button>
                </li>
              )}
              {results.length === 0 ? (
                <li className="px-2.5 py-3 text-sm text-muted-foreground">Kişi bulunamadı.</li>
              ) : (
                results.map((person, index) => (
                  <li key={person.id} role="option" aria-selected={index === active}>
                    <button
                      type="button"
                      onMouseEnter={() => setActive(index)}
                      onClick={() => choose(person)}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm",
                        index === active ? "bg-secondary" : "hover:bg-secondary",
                      )}
                    >
                      <Avatar person={person} size="sm" />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate font-medium">{personName(person)}</span>
                        {person.subtitle && (
                          <span className="truncate text-xs text-muted-foreground">
                            {person.subtitle}
                          </span>
                        )}
                      </span>
                      {index === active && (
                        <Check className="ml-auto size-4 text-muted-foreground" aria-hidden />
                      )}
                    </button>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}