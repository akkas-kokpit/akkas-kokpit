"use client";

/**
 * Firma adı kutusu: firma adı yazılan bütün formlarda bu bileşen kullanılır.
 *
 * Yeni bir formda kullanmak için:
 *
 *   <CustomerNameInput
 *     value={firmaAdi}
 *     onChange={(value) => { setFirmaAdi(value); setCustomerId(null); }}
 *     onSelectCustomer={(firma) => {
 *       setCustomerId(registryIdOf(firma));   // kaydederken gönder
 *       if (firma.fullAddress) setAdres(firma.fullAddress);
 *     }}
 *     onFirmDetails={(bilgi) => {
 *       // Adres, çalışan sayısı, görüşülen kişiler: boş alanlara yaz
 *       if (!yetkili) setYetkili(bilgi.persons[0]?.fullName ?? "");
 *     }}
 *   />
 *
 * Yetki kontrolü, arama ve bilgilerin getirilmesi bileşenin ve sunucunun işidir:
 * firma önerisi yetkisi olan firma kaydının tamamını, olmayan sadece kendi önceki
 * kayıtlarını görür. Formun ayrıca yetki kontrolü yapmasına gerek yok.
 * Kaydederken backend customerId'ye bakar; gönderilmezse adla eşleştirir.
 */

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
import {
  getFirmContact,
  searchCustomers,
  type CustomerOption,
  type FirmContact,
} from "@/lib/customers";
import { cn } from "@/lib/utils";

type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "onSelect"
> & {
  value: string;
  /** Her yazışta: alan serbest metin olarak kalır, listede olmayan firma da yazılabilir */
  onChange: (value: string) => void;
  /** Listeden bir firma seçilince (hemen) */
  onSelectCustomer?: (customer: CustomerOption) => void;
  /**
   * Seçilen firmanın bilinen bilgileri gelince (biraz sonra): adres, çalışan sayısı,
   * görüşülen kişiler. Bilgi yoksa çağrılmaz. Sonradan başka firma seçildiyse
   * eski firmanın bilgisi gelmez.
   */
  onFirmDetails?: (details: FirmContact, customer: CustomerOption) => void;
};

const formatDate = (value: string) =>
  new Date(value).toLocaleDateString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

/** Öneride ikinci satır: birim, ekleyen, il/ilçe, VKN, son görüşme */
function describeOption(customer: CustomerOption): string {
  const place = [customer.district, customer.city].filter(Boolean).join(" / ");
  return [
    // Kendi eski kaydı: firma listesinde değil, taslak gibi gösterilir
    customer.source === "OWN" ? "Ekleyen: siz" : null,
    customer.source === "USER" && customer.createdByName
      ? `Ekleyen: ${customer.createdByName}`
      : null,
    customer.units.length ? `${customer.units.join(" · ")} müşterisi` : null,
    place || (customer.source !== "CARI" ? customer.fullAddress || null : null),
    customer.taxNumber ? `VKN ${customer.taxNumber}` : null,
    customer.lastSeenAt ? `Son görüşme ${formatDate(customer.lastSeenAt)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Cari listesinde olmayan firma: bir kullanıcının eklediği (USER) ya da kişinin
 * kendi eski kaydındaki (OWN) firma. Bilgileri muhasebeden doğrulanmadı.
 */
export function DraftBadge() {
  return (
    <span
      title="Cari listesinde yok; bir kullanıcı ekledi"
      className="shrink-0 rounded border border-warning-border bg-warning-muted px-1.5 py-px text-[10px] font-medium text-warning"
    >
      Taslak firma
    </span>
  );
}

export function CustomerNameInput({
  value,
  onChange,
  onSelectCustomer,
  onFirmDetails,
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
  // Yalnızca en son seçilen firmanın bilgileri forma yazılır
  const pickCount = useRef(0);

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
        if (controller.signal.aborted) return;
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

    const current = ++pickCount.current;
    if (!onFirmDetails) return;
    getFirmContact(customer)
      .then((details) => {
        if (details && current === pickCount.current) onFirmDetails(details, customer);
      })
      .catch(() => undefined); // Bilgi getirilemezse form elle doldurulur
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
          // Yazı değişince önceki seçimin bilgileri artık gelmesin
          pickCount.current++;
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
              key={`${customer.source}-${customer.id}`}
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
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-sm font-medium text-foreground">
                    {customer.name}
                  </span>
                  {customer.source !== "CARI" && <DraftBadge />}
                  {customer.lastSeenAt && (
                    <span className="shrink-0 rounded bg-secondary px-1.5 py-px text-[10px] font-medium text-muted-foreground">
                      Görüşüldü
                    </span>
                  )}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {describeOption(customer)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
