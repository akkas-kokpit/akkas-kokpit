"use client";

import {
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Search, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { personName, type PersonItem } from "@/lib/work-reports";

const MAX_MATCHES = 8;

interface RecipientPickerProps {
  options: PersonItem[];
  value: PersonItem[];
  onChange: (next: PersonItem[]) => void;
  invalid?: boolean;
  disabled?: boolean;
}

export function RecipientPicker({
  options,
  value,
  onChange,
  invalid = false,
  disabled = false,
}: RecipientPickerProps) {
  const id = useId();
  const inputId = `${id}-input`;
  const listId = `${id}-list`;
  const [query, setQuery] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedIds = useMemo(
    () => new Set(value.map((person) => person.id)),
    [value],
  );

  const matches = useMemo(() => {
    const search = query.trim().toLocaleLowerCase("tr-TR");

    return options
      .filter((person) => !selectedIds.has(person.id))
      .filter(
        (person) =>
          !search ||
          personName(person).toLocaleLowerCase("tr-TR").includes(search),
      )
      .slice(0, MAX_MATCHES);
  }, [options, selectedIds, query]);

  const active = Math.min(activeIndex, Math.max(matches.length - 1, 0));
  const showList = isOpen && !disabled;

  function add(person: PersonItem) {
    onChange([...value, person]);
    setQuery("");
    setActiveIndex(0);
    inputRef.current?.focus();
  }

  function remove(personId: number) {
    onChange(value.filter((person) => person.id !== personId));
    inputRef.current?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setIsOpen(true);
        setActiveIndex(Math.min(active + 1, matches.length - 1));
        break;
      case "ArrowUp":
        event.preventDefault();
        setActiveIndex(Math.max(active - 1, 0));
        break;
      case "Enter":
        // Enter bu kutuda formu göndermez, yalnızca kişi seçer.
        event.preventDefault();
        if (showList && matches[active]) add(matches[active]);
        break;
      case "Escape":
        setIsOpen(false);
        break;
      case "Backspace":
        if (query === "" && value.length > 0) {
          remove(value[value.length - 1].id);
        }
        break;
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={inputId} className="text-sm font-medium">
        Raporum kime gidecek?
      </label>

      <div
        className={cn(
          "relative rounded-xl border border-input bg-background px-2 py-1.5 transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40",
          invalid && "border-warning",
        )}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {value.map((person) => (
            <span
              key={person.id}
              className="inline-flex items-center gap-1 rounded-lg bg-secondary py-1 pr-1 pl-2.5 text-sm"
            >
              {personName(person)}
              {!disabled && (
                <button
                  type="button"
                  onClick={() => remove(person.id)}
                  aria-label={`${personName(person)} kişisini çıkar`}
                  className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:size-6"
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              )}
            </span>
          ))}

          {!disabled && (
            <div className="flex min-w-[160px] flex-1 items-center gap-2 px-1">
              <Search className="size-4 shrink-0 text-subtle" aria-hidden />
              <input
                id={inputId}
                ref={inputRef}
                role="combobox"
                aria-expanded={showList}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={
                  showList && matches[active]
                    ? `${listId}-${matches[active].id}`
                    : undefined
                }
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setIsOpen(true);
                  setActiveIndex(0);
                }}
                onFocus={() => setIsOpen(true)}
                onBlur={() => setIsOpen(false)}
                onKeyDown={handleKeyDown}
                placeholder={
                  value.length === 0 ? "İsim yazarak kişi ara" : "Kişi ekle"
                }
                className="h-9 w-full bg-transparent text-base outline-none placeholder:text-subtle sm:text-sm"
              />
            </div>
          )}
        </div>

        {showList && (
          <ul
            id={listId}
            role="listbox"
            aria-label="Kişiler"
            className="absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-xl border border-border bg-popover p-1 shadow-lg"
          >
            {matches.length === 0 ? (
              <li className="px-3 py-2.5 text-sm text-muted-foreground">
                {options.length === 0
                  ? "Seçilebilecek kişi yok."
                  : "Eşleşen kişi yok."}
              </li>
            ) : (
              matches.map((person, index) => (
                <li
                  key={person.id}
                  id={`${listId}-${person.id}`}
                  role="option"
                  aria-selected={index === active}
                  // Tıklarken kutudan odak gitmesin ki liste kapanmadan seçim yapılsın.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => add(person)}
                  onMouseEnter={() => setActiveIndex(index)}
                  className={cn(
                    "cursor-pointer rounded-lg px-3 py-2.5 text-sm",
                    index === active && "bg-accent text-accent-foreground",
                  )}
                >
                  {personName(person)}
                </li>
              ))
            )}
          </ul>
        )}
      </div>

      <p className="text-xs text-subtle">
        Erkan Bey tüm raporları zaten görür, ayrıca seçmene gerek yok.
      </p>
    </div>
  );
}