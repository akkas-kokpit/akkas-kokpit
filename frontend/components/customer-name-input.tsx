"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
} from "react";
import { Building2, Loader2 } from "lucide-react";

import { Input } from "@/components/ui/input";
import { searchCustomers, type CustomerOption } from "@/lib/customers";
import { cn } from "@/lib/utils";

type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "onSelect"
> & {
  value: string;
  /** Her yazışta: alan serbest metin olarak kalır, listede olmayan firma da yazılabilir */
  onChange: (value: string) => void;
  /** Listeden bir firma seçilince (adres vb. doldurmak için) */
  onSelectCustomer?: (customer: CustomerOption) => void;
};

/**
 * Firma adı kutusu. Yazdıkça cari listesinden öneri getirir.
 * Seçilince kutuya firma adı yazılır ve onSelectCustomer çağrılır.
 */
export function CustomerNameInput({
  value,
  onChange,
  onSelectCustomer,
  className,
  onBlur,
  onKeyDown,
  ...inputProps
}: Props) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [options, setOptions] = useState<CustomerOption[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [active, setActive] = useState(-1);
  // Seçimden sonra aynı metin için tekrar arama yapma
  const skipSearch = useRef(false);

  useEffect(() => {
    if (skipSearch.current) {
      skipSearch.current = false;
      return;
    }
    const query = value.trim();
    if (query.length < 2) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOptions([]);
      setIsLoading(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsLoading(true);
      try {
        const list = await searchCustomers(query, { signal: controller.signal });
        setOptions(list);
        setActive(-1);
      } catch {
        if (!controller.signal.aborted) setOptions([]);
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [value]);

  useEffect(() => {
    if (!isOpen) return;
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [isOpen]);

  const pick = (customer: CustomerOption) => {
    skipSearch.current = true;
    onChange(customer.name);
    onSelectCustomer?.(customer);
    setIsOpen(false);
    setOptions([]);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(event);
    if (!isOpen || options.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((i) => (i + 1) % options.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => (i <= 0 ? options.length - 1 : i - 1));
    } else if (event.key === "Enter" && active >= 0) {
      event.preventDefault();
      pick(options[active]);
    } else if (event.key === "Escape") {
      // Yalnızca öneri listesi kapansın, içinde bulunulan panel değil
      event.preventDefault();
      event.stopPropagation();
      setIsOpen(false);
    }
  };

  const showList = isOpen && value.trim().length >= 2 && (isLoading || options.length > 0);

  return (
    <div ref={rootRef} className="relative">
      <Input
        {...inputProps}
        type="text"
        autoComplete="off"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setIsOpen(true);
        }}
        onFocus={() => setIsOpen(true)}
        onBlur={onBlur}
        onKeyDown={handleKeyDown}
        className={cn(className, isLoading && "pr-8")}
      />
      {isLoading && (
        <Loader2
          className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground"
          aria-hidden
        />
      )}

      {showList && (
        <ul
          id={listId}
          role="listbox"
          className="absolute top-full right-0 left-0 z-50 mt-1 max-h-72 overflow-y-auto rounded-lg border border-border bg-popover py-1 shadow-lg"
        >
          {options.length === 0 && isLoading && (
            <li className="px-3 py-2 text-sm text-muted-foreground">Aranıyor…</li>
          )}
          {options.map((customer, index) => (
            <li
              key={customer.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              // mousedown: input blur olmadan seçimi yakala
              onMouseDown={(event) => {
                event.preventDefault();
                pick(customer);
              }}
              onMouseEnter={() => setActive(index)}
              className={cn(
                "flex cursor-pointer items-start gap-2.5 px-3 py-2",
                index === active && "bg-secondary",
              )}
            >
              <Building2 className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-foreground">
                  {customer.name}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {[
                    customer.title !== customer.name ? customer.title : null,
                    [customer.district, customer.city].filter(Boolean).join(" / "),
                    customer.taxNumber ? `VKN ${customer.taxNumber}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
